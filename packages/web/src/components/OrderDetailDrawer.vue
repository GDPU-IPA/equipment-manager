<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api, errorMessage, type ApiResponse } from '../api'
import { dateStamp, downloadCsv } from '../csv'
import { buildSingleOrderRows, SINGLE_ORDER_HEADERS } from '../export'
import {
  conditionTagType,
  conditionText,
  formatShort,
  isOrderOverdue,
  orderStatusText,
  overdueText,
  type OrderDetail,
} from '../order'

const props = withDefaults(defineProps<{ modelValue: boolean; orderId: number | null; canManage?: boolean }>(), {
  canManage: false,
})
const emit = defineEmits<{ (e: 'update:modelValue', value: boolean): void; (e: 'changed'): void }>()

const open = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const detail = ref<OrderDetail | null>(null)
const loading = ref(false)
const error = ref('')
let detailReq = 0

async function loadDetail(orderId: number) {
  const req = ++detailReq
  loading.value = true
  error.value = ''
  try {
    const { data } = await api.get<ApiResponse<OrderDetail>>(`/borrows/${orderId}`)
    if (req === detailReq) detail.value = data.data
  } catch (reason) {
    if (req === detailReq) error.value = errorMessage(reason)
  } finally {
    if (req === detailReq) loading.value = false
  }
}

watch(() => [props.modelValue, props.orderId] as const, ([isOpen, id]) => {
  if (isOpen && id) {
    detail.value = null
    void loadDetail(id)
  } else if (!isOpen) {
    detailReq++
    loading.value = false
  }
}, { immediate: true })

function itemName(itemId: number) {
  return detail.value?.items.find(item => item.item_id === itemId)?.item_name || `#${itemId}`
}

const exporting = ref(false)
async function exportOrderDetail() {
  if (!detail.value || exporting.value) return
  exporting.value = true
  try {
    const { data } = await api.get<ApiResponse<OrderDetail>>(`/borrows/${detail.value.id}`)
    detail.value = data.data
    const rows = buildSingleOrderRows(data.data)
    if (!rows.length) {
      ElMessage.warning('该订单没有可导出的器材明细')
      return
    }
    downloadCsv(`借用明细-订单${data.data.id}-${dateStamp()}.csv`, SINGLE_ORDER_HEADERS, rows)
    ElMessage.success('已导出该订单的借用明细')
  } catch (reason) {
    ElMessage.error(errorMessage(reason))
  } finally {
    exporting.value = false
  }
}

async function voidRecord(record: OrderDetail['return_records'][number]) {
  if (!detail.value) return
  try {
    const { value } = await ElMessageBox.prompt('请输入作废原因（用于审计，不可为空）', `作废流水 #${record.id}`, {
      confirmButtonText: '确认作废',
      cancelButtonText: '取消',
      inputValidator: (input: string) => !input.trim() ? '作废原因不能为空' : input.trim().length > 255 ? '作废原因不能超过 255 个字符' : true,
    })
    await api.post(`/return-records/${record.id}/void`, { void_reason: String(value).trim() })
    ElMessage.success('归还流水已作废，库存与订单状态已冲正')
    await loadDetail(detail.value.id)
    emit('changed')
  } catch (reason) {
    if (reason !== 'cancel' && reason !== 'close') ElMessage.error(errorMessage(reason))
  }
}
</script>

<template>
  <el-drawer v-model="open" :title="`订单 #${detail?.id ?? orderId ?? ''}`" size="min(480px, 100vw)">
    <div v-loading="loading" class="drawer-body">
      <el-alert v-if="error" :title="error" type="error" show-icon class="message" />
      <template v-if="detail">
        <div class="drawer-toolbar">
          <el-button size="small" :loading="exporting" @click="exportOrderDetail">导出明细 CSV</el-button>
        </div>
        <div class="detail-grid">
          <div><span>借用人</span><strong>{{ detail.user_info?.name || detail.user_info?.username || '-' }}</strong></div>
          <div><span>订单状态</span><strong>{{ orderStatusText(detail.status) }}</strong></div>
          <div><span>提交时间</span><strong>{{ formatShort(detail.submit_at) }}</strong></div>
          <div>
            <span>应还时间</span>
            <strong>{{ detail.due_date ? formatShort(detail.due_date) : '未设置' }}</strong>
            <el-tag v-if="isOrderOverdue(detail)" type="danger" size="small" round class="inline-tag">{{ overdueText(detail.due_date) }}</el-tag>
          </div>
          <div><span>审批管理员</span><strong>{{ detail.admin_info?.name || detail.admin_info?.username || '-' }}</strong></div>
          <div v-if="detail.remark" class="span-2"><span>备注</span><strong>{{ detail.remark }}</strong></div>
        </div>

        <h4 class="section-title">器材明细</h4>
        <ul class="line-list">
          <li v-for="line in detail.items" :key="line.item_id">
            <div class="line-main">
              <strong>{{ line.item_name }}</strong>
              <span class="muted">借 {{ line.borrow_qty }} · 已还 {{ line.returned_qty }} · 当前可借 {{ line.available_stock }}/{{ line.total_stock }}</span>
            </div>
            <el-tag :type="line.status === 2 ? 'success' : line.status === 3 ? 'danger' : 'warning'"
              size="small" round effect="light">{{ line.status_text }}</el-tag>
          </li>
        </ul>

        <h4 class="section-title">归还流水</h4>
        <p v-if="!detail.return_records.length" class="muted">暂无归还记录</p>
        <ul v-else class="record-list">
          <li v-for="record in detail.return_records" :key="record.id" :class="{ voided: record.is_void }">
            <div class="record-main">
              <div class="record-top">
                <strong>{{ itemName(record.item_id) }} × {{ record.return_qty }}</strong>
                <el-tag :type="conditionTagType(record.item_condition)" size="small" round effect="plain">{{ conditionText(record.item_condition) }}</el-tag>
                <el-tag v-if="record.is_void" type="info" size="small" round>已作废</el-tag>
              </div>
              <span class="record-meta">流水 #{{ record.id }} · {{ formatShort(record.return_at) }}<template v-if="record.remark"> · {{ record.remark }}</template></span>
              <span v-if="record.is_void && record.void_reason" class="record-void">作废原因：{{ record.void_reason }}</span>
            </div>
            <el-button v-if="canManage && !record.is_void" link type="danger" size="small" @click="voidRecord(record)">作废</el-button>
          </li>
        </ul>
      </template>
    </div>
  </el-drawer>
</template>

<style scoped>
.drawer-body {
  min-height: 120px;
}

.drawer-toolbar {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 8px;
}

.detail-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.detail-grid > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--app-surface-soft);
}

.detail-grid span {
  font-size: 12px;
  color: var(--app-muted);
}

.detail-grid strong {
  font-size: 13px;
  font-weight: 600;
  color: var(--app-text);
  overflow-wrap: anywhere;
}

.detail-grid .span-2 {
  grid-column: 1 / -1;
}

.inline-tag {
  align-self: flex-start;
  margin-top: 2px;
}

.section-title {
  margin: 18px 0 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--app-text-secondary);
}

.muted {
  font-size: 12px;
  color: var(--app-muted);
}

.line-list,
.record-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.line-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 0;
  border-bottom: 1px solid var(--app-divider);
}

.line-list li:last-child {
  border-bottom: 0;
}

.line-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.line-main strong {
  font-size: 14px;
  font-weight: 600;
  color: var(--app-text);
}

.record-list li {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 0;
  border-bottom: 1px solid var(--app-divider);
}

.record-list li:last-child {
  border-bottom: 0;
}

.record-list li.voided .record-top strong,
.record-list li.voided .record-meta {
  color: var(--app-text-faint);
  text-decoration: line-through;
}

.record-main {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.record-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.record-top strong {
  font-size: 13px;
  font-weight: 600;
  color: var(--app-text);
}

.record-meta {
  font-size: 12px;
  color: var(--app-muted);
  overflow-wrap: anywhere;
}

.record-void {
  font-size: 12px;
  color: var(--app-danger-text);
}

@media (max-width: 768px) {
  .detail-grid {
    grid-template-columns: 1fr;
  }
}
</style>
