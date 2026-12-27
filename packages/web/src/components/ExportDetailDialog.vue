<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { api, errorMessage, type ApiResponse } from '../api'
import { dateStamp, downloadCsv } from '../csv'
import { BORROW_DETAIL_HEADERS, buildBorrowDetailRows, inDateRange } from '../export'
import { SCOPES, type OrderListData, type OrderSummary, type Scope } from '../order'

const props = defineProps<{ modelValue: boolean; scope: Scope; scopeChosen: boolean }>()
const emit = defineEmits<{ (e: 'update:modelValue', value: boolean): void }>()

const open = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function formatDate(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function startOfToday() {
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  return date
}

function rangeOf(key: string): [string, string] | null {
  if (key === 'all') return null
  const end = startOfToday()
  if (key === '7' || key === '30') {
    const start = new Date(end)
    start.setDate(end.getDate() - (key === '7' ? 6 : 29))
    return [formatDate(start), formatDate(end)]
  }
  if (key === 'month') {
    const start = new Date(end.getFullYear(), end.getMonth(), 1)
    return [formatDate(start), formatDate(end)]
  }
  return null
}

const quickRanges = [
  { key: 'all', label: '全部' },
  { key: '7', label: '近 7 天' },
  { key: '30', label: '近 30 天' },
  { key: 'month', label: '本月' },
]

const range = ref<[string, string] | null>(null)
const activeQuick = ref('all')
const exporting = ref(false)
const dialogError = ref('')

const scopeLabel = computed(() => {
  if (!props.scopeChosen) return '全部订单'
  return SCOPES.find(item => item.key === props.scope)?.label || '全部订单'
})

function sameRange(a: [string, string] | null, b: [string, string] | null) {
  return (a?.[0] || '') === (b?.[0] || '') && (a?.[1] || '') === (b?.[1] || '')
}

function pickQuick(key: string) {
  activeQuick.value = key
  range.value = rangeOf(key)
}

watch(range, (value) => {
  const selected: [string, string] | null = value && value.length === 2 && value[0] && value[1]
    ? [value[0], value[1]]
    : null
  if (!selected) {
    activeQuick.value = 'all'
    return
  }
  const matched = quickRanges.find(item => item.key !== 'all' && sameRange(rangeOf(item.key), selected))
  activeQuick.value = matched ? matched.key : 'custom'
}, { deep: true })

watch(() => props.modelValue, (isOpen) => {
  if (isOpen) {
    range.value = null
    activeQuick.value = 'all'
    dialogError.value = ''
  }
})

async function exportDetail() {
  if (exporting.value) return
  exporting.value = true
  dialogError.value = ''
  try {
    const scope = props.scopeChosen ? props.scope : 'all'
    const orders: OrderSummary[] = []
    let page = 1
    const pageSize = 50
    while (true) {
      const { data } = await api.get<ApiResponse<OrderListData>>('/borrows/orders', {
        params: { page, pageSize, scope },
      })
      const result = data.data
      orders.push(...result.list)
      if (orders.length >= result.total || result.list.length === 0 || page >= 200) break
      page += 1
    }
    const selected = range.value && range.value.length === 2 ? range.value : null
    const filtered = selected
      ? orders.filter(order => inDateRange(order.submit_at, { start: selected[0], end: selected[1] }))
      : orders
    const rows = buildBorrowDetailRows(filtered)
    if (!rows.length) {
      dialogError.value = selected ? '所选时间范围内没有可导出的借用明细' : '当前筛选下没有可导出的借用明细'
      return
    }
    const suffix = selected ? `${selected[0]}-${selected[1]}` : dateStamp()
    downloadCsv(`借用明细-${suffix}.csv`, BORROW_DETAIL_HEADERS, rows)
    ElMessage.success(`已导出 ${rows.length} 条器材明细（${filtered.length} 个订单）`)
    open.value = false
  } catch (reason) {
    dialogError.value = errorMessage(reason)
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <el-dialog v-model="open" title="导出借用明细" width="min(460px, 92vw)"
    :close-on-click-modal="!exporting" :close-on-press-escape="!exporting" :show-close="!exporting">
    <div class="export-body">
      <p class="export-note">每行导出一件器材，包含订单、借用人、借用与归还数量；时间按订单提交时间筛选。</p>
      <div class="export-field">
        <span class="export-label">提交时间</span>
        <div class="quick-ranges">
          <button v-for="item in quickRanges" :key="item.key" type="button" class="quick-range"
            :class="{ active: activeQuick === item.key }" @click="pickQuick(item.key)">{{ item.label }}</button>
        </div>
        <el-date-picker v-model="range" type="daterange" value-format="YYYY-MM-DD" unlink-panels
          range-separator="至" start-placeholder="开始日期" end-placeholder="结束日期" style="width: 100%" />
      </div>
      <p class="export-scope">导出范围：{{ scopeLabel }}</p>
      <el-alert v-if="dialogError" :title="dialogError" type="error" show-icon :closable="false" />
    </div>
    <template #footer>
      <div class="export-footer">
        <el-button :disabled="exporting" @click="open = false">取消</el-button>
        <el-button type="primary" :loading="exporting" @click="exportDetail">导出</el-button>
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

.export-note {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--app-muted);
}

.export-field {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.export-label {
  font-size: 13px;
  font-weight: 600;
  color: #344054;
}

.quick-ranges {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.quick-range {
  height: 26px;
  padding: 0 10px;
  border: 1px solid #dfe5ee;
  border-radius: 999px;
  background: #ffffff;
  color: #475467;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.quick-range:hover {
  border-color: #b4c0d8;
  color: #142b5d;
}

.quick-range.active {
  border-color: #142b5d;
  background: #142b5d;
  color: #ffffff;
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
