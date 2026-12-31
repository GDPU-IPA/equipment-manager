<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { api, errorMessage, type ApiResponse } from '../api'
import { dateStamp, downloadCsv } from '../csv'
import type { DateRangeValue } from '../date-range'
import {
  BORROW_DETAIL_HEADERS,
  RETURN_RECORD_HEADERS,
  buildBorrowDetailRows,
  buildReturnRecordRows,
  type ReturnRecordItem,
} from '../export'
import { SCOPES, type OrderDateField, type OrderListData, type OrderSummary, type Scope } from '../order'
import DateRangeFilter from './DateRangeFilter.vue'
import KeywordFilter from './KeywordFilter.vue'

type ExportKind = 'detail' | 'returns'

const props = defineProps<{ modelValue: boolean; scope: Scope; scopeChosen: boolean }>()
const emit = defineEmits<{ (e: 'update:modelValue', value: boolean): void }>()

const open = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const content = ref<ExportKind>('detail')
const range = ref<DateRangeValue>(null)
const dateField = ref<OrderDateField>('submit')
const keyword = ref('')
const exporting = ref(false)
const dialogError = ref('')

const scopeLabel = computed(() => {
  if (content.value === 'returns') return '全部订单的归还流水'
  if (!props.scopeChosen) return '全部订单'
  return SCOPES.find(item => item.key === props.scope)?.label || '全部订单'
})

watch(() => props.modelValue, (isOpen) => {
  if (isOpen) {
    content.value = 'detail'
    range.value = null
    dateField.value = 'submit'
    keyword.value = ''
    dialogError.value = ''
  }
})

watch(content, () => {
  dialogError.value = ''
})

watch(range, () => {
  dialogError.value = ''
})

async function exportData() {
  if (exporting.value) return
  exporting.value = true
  dialogError.value = ''
  try {
    const selected = range.value && range.value.length === 2 ? range.value : null
    const rangeParams = selected ? { start: selected[0], end: selected[1] } : {}
    const searchParams = keyword.value.trim() ? { q: keyword.value.trim() } : {}
    const suffix = selected ? `${selected[0]}-${selected[1]}` : dateStamp()
    if (content.value === 'detail') {
      const scope = props.scopeChosen ? props.scope : 'all'
      const orders: OrderSummary[] = []
      let expectedTotal = 0
      let page = 1
      const pageSize = 50
      while (true) {
        const { data } = await api.get<ApiResponse<OrderListData>>('/borrows/orders', {
          params: {
            page, pageSize, scope, ...rangeParams, ...searchParams,
            ...(dateField.value !== 'submit' ? { date_field: dateField.value } : {}),
          },
        })
        const result = data.data
        expectedTotal = result.total
        orders.push(...result.list)
        if (orders.length >= result.total || result.list.length === 0 || page >= 200) break
        page += 1
      }
      if (orders.length < expectedTotal) {
        dialogError.value = '符合条件的订单过多，请缩小时间范围后分批导出'
        return
      }
      const rows = buildBorrowDetailRows(orders)
      if (!rows.length) {
        dialogError.value = selected ? '所选时间范围内没有可导出的借用明细' : '当前筛选下没有可导出的借用明细'
        return
      }
      downloadCsv(`借用明细-${suffix}.csv`, BORROW_DETAIL_HEADERS, rows)
      ElMessage.success(`已导出 ${rows.length} 条器材明细（${orders.length} 个订单）`)
    } else {
      const records: ReturnRecordItem[] = []
      let expectedTotal = 0
      let page = 1
      const pageSize = 100
      while (true) {
        const { data } = await api.get<ApiResponse<{ list: ReturnRecordItem[]; total: number }>>('/return-records', {
          params: { page, pageSize, ...rangeParams, ...searchParams },
        })
        const result = data.data
        expectedTotal = result.total
        records.push(...result.list)
        if (records.length >= result.total || result.list.length === 0 || page >= 200) break
        page += 1
      }
      if (records.length < expectedTotal) {
        dialogError.value = '符合条件的归还流水过多，请缩小时间范围后分批导出'
        return
      }
      const rows = buildReturnRecordRows(records)
      if (!rows.length) {
        dialogError.value = selected ? '所选时间范围内没有可导出的归还流水' : '还没有可导出的归还流水'
        return
      }
      downloadCsv(`归还流水-${suffix}.csv`, RETURN_RECORD_HEADERS, rows)
      ElMessage.success(`已导出 ${rows.length} 条归还流水`)
    }
    open.value = false
  } catch (reason) {
    dialogError.value = errorMessage(reason)
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <el-dialog v-model="open" :title="content === 'detail' ? '导出借用明细' : '导出归还流水'"
    width="min(480px, 92vw)" :close-on-click-modal="!exporting" :close-on-press-escape="!exporting"
    :show-close="!exporting">
    <div class="export-body">
      <div class="export-kinds" role="tablist" aria-label="导出内容">
        <button type="button" role="tab" class="kind-tab" :class="{ active: content === 'detail' }"
          :aria-selected="content === 'detail'" @click="content = 'detail'">借用明细</button>
        <button type="button" role="tab" class="kind-tab" :class="{ active: content === 'returns' }"
          :aria-selected="content === 'returns'" @click="content = 'returns'">归还流水</button>
      </div>
      <p class="export-note">
        {{ content === 'detail'
          ? '每行导出一件器材，包含订单、借用人、借用与归还数量；时间可按提交时间或应还时间筛选。'
          : '每行导出一条归还流水，包含订单、借用人、器材、归还数量、状况与作废信息；时间按归还时间筛选。' }}
      </p>
      <DateRangeFilter v-model="range" :label="content === 'detail' ? '提交时间' : '归还时间'"
        :field="content === 'detail' ? dateField : undefined" @update:field="next => (dateField = next)" />
      <KeywordFilter v-model="keyword" :label="content === 'detail' ? '订单搜索' : '流水搜索'" />
      <p class="export-scope">导出范围：{{ scopeLabel }}</p>
      <el-alert v-if="dialogError" :title="dialogError" type="error" show-icon :closable="false" />
    </div>
    <template #footer>
      <div class="export-footer">
        <el-button :disabled="exporting" @click="open = false">取消</el-button>
        <el-button type="primary" :loading="exporting" @click="exportData">导出</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.export-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.export-body :deep(.time-filter) {
  margin-bottom: 0;
}

.export-kinds {
  display: inline-flex;
  align-self: flex-start;
  padding: 3px;
  border-radius: 10px;
  background: var(--app-surface-muted);
}

.kind-tab {
  height: 28px;
  padding: 0 14px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--app-text-muted);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.kind-tab.active {
  background: var(--app-surface);
  color: var(--app-primary);
  font-weight: 600;
  box-shadow: var(--app-shadow-sm);
}

.export-note {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--app-muted);
}

.export-scope {
  margin: 0;
  font-size: 12px;
  color: var(--app-muted);
}

.export-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
