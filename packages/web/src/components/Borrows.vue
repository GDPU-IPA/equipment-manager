<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Refresh, Tickets } from '@element-plus/icons-vue'
import { api, errorMessage } from '../api'
import { disableInvalidDueDate, dueAfterDays, formatShort, overdueText, QUICK_DUES, type OrderSummary, type Scope } from '../order'
import { useDuePicker } from '../due-picker'
import { useOrderList } from '../order-list'
import DateRangeFilter from './DateRangeFilter.vue'
import ExportDetailDialog from './ExportDetailDialog.vue'
import KeywordFilter from './KeywordFilter.vue'
import OrderCard from './OrderCard.vue'
import OrderDetailDrawer from './OrderDetailDrawer.vue'
import OrderTabs from './OrderTabs.vue'
import ReturnDrawer from './ReturnDrawer.vue'

const router = useRouter()
const {
  scope, scopeChosen, dateRange, keyword, counts, orders, page, pageSize, total, loading, error, cancellingId,
  loadOrders, selectScope, lockScope, handleSizeChange, cancelOrder,
} = useOrderList({
  isBusy: () => Boolean(approveId.value || dueEditorId.value || returnVisible.value || detailVisible.value
    || exportVisible.value || approving.value || savingDue.value
    || quickApproving.value !== null || restoringId.value !== null),
})

const EMPTY_TEXT: Record<Scope, string> = {
  all: '还没有成员提交借用申请',
  pending: '没有等待审批的申请',
  borrowed: '当前没有借出中的订单',
  overdue: '当前没有逾期未还的订单',
  returned: '还没有已结清的订单',
  cancelled: '没有已取消的订单',
}

// 审批通过（行内展开）
const approveId = ref<number | null>(null)
const approving = ref(false)
const quickApproving = ref<number | null>(null)
const {
  value: approveDue,
  quick: quickDueDays,
  pickQuick: pickQuickDue,
  pickUnset: pickUnsetDue,
  resetToDays: resetApproveDue,
  resolve: resolveApproveDue,
} = useDuePicker()

// 修改应还时间（行内展开）
const dueEditorId = ref<number | null>(null)
const savingDue = ref(false)
const {
  value: editDue,
  quick: editQuickDue,
  pickQuick: pickEditQuickDue,
  pickUnset: pickEditUnsetDue,
  resetToDate: resetEditDue,
  resolve: resolveEditDue,
} = useDuePicker()

function changeScope(next: Scope) {
  approveId.value = null
  dueEditorId.value = null
  selectScope(next)
}

function toggleApprove(order: OrderSummary) {
  if (approveId.value === order.id) {
    approveId.value = null
    return
  }
  dueEditorId.value = null
  approveId.value = order.id
  resetApproveDue(7)
}

function toggleDueEditor(order: OrderSummary) {
  if (dueEditorId.value === order.id) {
    dueEditorId.value = null
    return
  }
  approveId.value = null
  dueEditorId.value = order.id
  resetEditDue(order.due_date)
}

function closeDueEditor() {
  if (savingDue.value) return
  dueEditorId.value = null
}

function stockHint(line: OrderSummary['items'][number]) {
  if (line.item_status !== 1) return `已停用（可借 ${line.available_stock}/${line.total_stock}）`
  if (line.available_stock < line.borrow_qty) return `库存不足（可借 ${line.available_stock}/${line.total_stock}）`
  return `可借 ${line.available_stock}/${line.total_stock}`
}

function closeApprove() {
  if (approving.value) return
  approveId.value = null
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // 非安全上下文或权限被拒时回退到 execCommand
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  } catch {
    return false
  }
}

function dueReminderState(dueDate: string): string {
  const diff = new Date(dueDate).getTime() - Date.now()
  if (diff <= 0) return overdueText(dueDate)
  const hours = diff / 3_600_000
  if (hours >= 24) return `距到期还有 ${Math.floor(hours / 24)} 天`
  return `距到期还有 ${Math.max(1, Math.ceil(hours))} 小时`
}

function remindMessage(order: OrderSummary): string {
  if (!order.due_date) return ''
  const remaining = order.items.filter(line => line.borrow_qty > line.returned_qty)
  const lines = (remaining.length ? remaining : order.items)
    .map(line => `${line.item_name} ×${Math.max(line.borrow_qty - line.returned_qty, 0) || line.borrow_qty}`)
  const state = dueReminderState(order.due_date)
  const ending = state.startsWith('已逾期') ? '请尽快归还，谢谢！' : '请按时归还，谢谢！'
  return `【器材归还提醒】${order.user_name}（${order.username}）：你借用的「${lines.join('、')}」应于 ${formatShort(order.due_date)} 前归还，${state}，${ending}`
}

async function copyRemind(order: OrderSummary) {
  const text = remindMessage(order)
  if (!text) return
  const copied = await copyText(text)
  if (copied) ElMessage.success('催还文案已复制')
  else ElMessage.warning('复制失败，请手动复制')
}

async function quickApprove(order: OrderSummary) {
  if (approving.value || quickApproving.value !== null) return
  const dueText = dueAfterDays(7)
  const dueIso = new Date(dueText.replace(' ', 'T')).toISOString()
  try {
    await ElMessageBox.confirm(
      `确定通过 ${order.user_name}（${order.username}）的借用申请吗？器材：${order.items.map(line => `${line.item_name} ×${line.borrow_qty}`).join('、')}；应还时间：${dueText.slice(0, 16)}`,
      '快速通过',
      { confirmButtonText: '通过', cancelButtonText: '取消', type: 'info' },
    )
  } catch {
    return
  }
  quickApproving.value = order.id
  try {
    await api.patch(`/borrows/${order.id}/approve`, { due_date: dueIso })
    ElMessage.success('审批通过，库存已扣减')
    if (approveId.value === order.id) approveId.value = null
    lockScope()
    await loadOrders(true)
  } catch (reason) {
    ElMessage.error(errorMessage(reason))
  } finally {
    quickApproving.value = null
  }
}

async function confirmApprove(order: OrderSummary) {
  if (approving.value) return
  const resolved = resolveApproveDue()
  if (!resolved.ok) {
    ElMessage.warning(resolved.message)
    return
  }
  approving.value = true
  try {
    await api.patch(`/borrows/${order.id}/approve`, { due_date: resolved.dueDate })
    ElMessage.success('审批通过，库存已扣减')
    approveId.value = null
    lockScope()
    await loadOrders(true)
  } catch (reason) {
    ElMessage.error(errorMessage(reason))
  } finally {
    approving.value = false
  }
}

async function confirmDueEdit(order: OrderSummary) {
  if (savingDue.value) return
  const resolved = resolveEditDue()
  if (!resolved.ok) {
    ElMessage.warning(resolved.message)
    return
  }
  savingDue.value = true
  try {
    await api.patch(`/borrows/${order.id}/due-date`, { due_date: resolved.dueDate })
    ElMessage.success('应还时间已更新')
    dueEditorId.value = null
    await loadOrders(true)
  } catch (reason) {
    ElMessage.error(errorMessage(reason))
  } finally {
    savingDue.value = false
  }
}

function cancelBorrow(order: OrderSummary) {
  if (approveId.value === order.id) approveId.value = null
  if (dueEditorId.value === order.id) dueEditorId.value = null
  void cancelOrder(order, {
    title: '取消订单',
    message: `确定取消订单 #${order.id}（${order.user_name}）吗？`,
    confirmText: '取消订单',
    successText: '订单已取消',
  })
}

const restoringId = ref<number | null>(null)
async function restoreOrder(order: OrderSummary) {
  if (restoringId.value !== null) return
  try {
    await ElMessageBox.confirm(`确定把订单 #${order.id}（${order.user_name}）恢复为待审批吗？`, '恢复订单', {
      confirmButtonText: '恢复',
      cancelButtonText: '取消',
      type: 'info',
    })
  } catch {
    return
  }
  restoringId.value = order.id
  try {
    await api.patch(`/borrows/${order.id}/restore`)
    ElMessage.success('订单已恢复为待审批')
    lockScope()
    await loadOrders(true)
  } catch (reason) {
    ElMessage.error(errorMessage(reason))
  } finally {
    restoringId.value = null
  }
}

const detailVisible = ref(false)
const detailOrderId = ref<number | null>(null)
function openDetail(order: OrderSummary) {
  detailOrderId.value = order.id
  detailVisible.value = true
}

const returnVisible = ref(false)
const returnOrderId = ref<number | null>(null)
function openReturn(order: OrderSummary) {
  approveId.value = null
  dueEditorId.value = null
  returnOrderId.value = order.id
  returnVisible.value = true
}

async function onReturnSuccess() {
  lockScope()
  await loadOrders(true)
}

const exportVisible = ref(false)

onMounted(() => loadOrders())
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>借用审批</h1>
        <p>审批借用申请、登记归还并查看历史；本人的申请会标注「我的申请」，同样可以在这里直接处理</p>
      </div>
      <div class="head-actions">
        <el-button @click="router.push('/my-borrows')">
          <el-icon><Tickets /></el-icon>
          <span>我的借用</span>
        </el-button>
        <el-button @click="exportVisible = true">导出明细</el-button>
        <el-button :loading="loading" @click="loadOrders()">
          <el-icon><Refresh /></el-icon>
          <span>刷新</span>
        </el-button>
      </div>
    </div>

    <el-card shadow="never">
      <OrderTabs :scope="scope" :counts="counts" @select="changeScope" />
      <DateRangeFilter v-model="dateRange" />
      <KeywordFilter v-model="keyword" />

      <el-alert v-if="error" :title="error" type="error" show-icon class="message" />

      <div v-if="loading && !orders.length" class="skeleton-wrap">
        <el-skeleton :rows="5" animated />
      </div>
      <div v-else-if="!orders.length" class="empty-state">
        <p>{{ keyword.trim() ? '没有符合条件的订单' : EMPTY_TEXT[scope] }}</p>
        <el-button v-if="scope === 'pending' && counts.borrowed > 0" size="small" @click="selectScope('borrowed')">
          查看借出中的 {{ counts.borrowed }} 条
        </el-button>
        <el-button v-else-if="scope === 'borrowed' && counts.pending > 0" size="small" @click="selectScope('pending')">
          查看待审批的 {{ counts.pending }} 条
        </el-button>
      </div>
      <div v-else v-loading="loading" class="order-list">
        <OrderCard v-for="order in orders" :key="order.id" :order="order" show-user>
          <template #actions>
            <template v-if="order.status === 0">
              <el-button size="small" :loading="cancellingId === order.id" @click="cancelBorrow(order)">取消订单</el-button>
              <el-button size="small" type="success" plain :loading="quickApproving === order.id"
                :disabled="approving || (quickApproving !== null && quickApproving !== order.id)"
                @click="quickApprove(order)">快速通过（7 天）</el-button>
              <el-button size="small" type="primary" @click="toggleApprove(order)">{{ approveId === order.id ? '收起' : '通过' }}</el-button>
            </template>
            <template v-else-if="order.status === 1 || order.status === 2">
              <el-button size="small" type="primary" @click="openReturn(order)">登记归还</el-button>
              <el-button size="small" @click="toggleDueEditor(order)">{{ dueEditorId === order.id ? '收起' : '改应还' }}</el-button>
              <el-button v-if="order.due_date" size="small" @click="copyRemind(order)">复制催还文案</el-button>
            </template>
            <template v-else-if="order.status === 4">
              <el-button size="small" :loading="restoringId === order.id"
                :disabled="restoringId !== null && restoringId !== order.id" @click="restoreOrder(order)">恢复为待审批</el-button>
            </template>
            <el-button size="small" link type="primary" @click="openDetail(order)">详情</el-button>
          </template>
          <template #extra>
            <div v-if="approveId === order.id" class="approve-panel">
              <div class="approve-row">
                <span class="approve-label">器材库存</span>
                <div class="approve-stocks">
                  <span v-for="line in order.items" :key="line.item_id" class="stock-chip"
                    :class="{ short: line.item_status !== 1 || line.available_stock < line.borrow_qty }">
                    {{ line.item_name }} ×{{ line.borrow_qty }} · {{ stockHint(line) }}
                  </span>
                </div>
              </div>
              <div class="approve-row">
                <span class="approve-label">应还时间</span>
                <div class="quick-dues">
                  <button v-for="days in QUICK_DUES" :key="days" type="button" class="quick-chip"
                    :class="{ active: quickDueDays === days }" @click="pickQuickDue(days)">{{ days }} 天后</button>
                  <button type="button" class="quick-chip" :class="{ active: quickDueDays === 'unset' }"
                    @click="pickUnsetDue">未指定</button>
                </div>
              </div>
              <div class="approve-row">
                <el-date-picker v-model="approveDue" type="datetime" value-format="YYYY-MM-DD HH:mm:ss"
                  :disabled-date="disableInvalidDueDate" placeholder="选择应还时间" size="small" style="width: 210px" />
                <span class="approve-hint">通过后立即扣减库存</span>
                <div class="approve-buttons">
                  <el-button size="small" :disabled="approving" @click="closeApprove">取消</el-button>
                  <el-button size="small" type="primary" :loading="approving" @click="confirmApprove(order)">确认通过</el-button>
                </div>
              </div>
            </div>
            <div v-else-if="dueEditorId === order.id" class="approve-panel">
              <div class="approve-row">
                <span class="approve-label">应还时间</span>
                <div class="quick-dues">
                  <button v-for="days in QUICK_DUES" :key="days" type="button" class="quick-chip"
                    :class="{ active: editQuickDue === days }" @click="pickEditQuickDue(days)">{{ days }} 天后</button>
                  <button type="button" class="quick-chip" :class="{ active: editQuickDue === 'unset' }"
                    @click="pickEditUnsetDue">未指定</button>
                </div>
              </div>
              <div class="approve-row">
                <el-date-picker v-model="editDue" type="datetime" value-format="YYYY-MM-DD HH:mm:ss"
                  :disabled-date="disableInvalidDueDate" placeholder="选择应还时间" size="small" style="width: 210px" />
                <span class="approve-hint">保存后立即生效并重算逾期</span>
                <div class="approve-buttons">
                  <el-button size="small" :disabled="savingDue" @click="closeDueEditor">取消</el-button>
                  <el-button size="small" type="primary" :loading="savingDue" @click="confirmDueEdit(order)">保存</el-button>
                </div>
              </div>
            </div>
          </template>
        </OrderCard>
      </div>

      <div class="table-footer">
        <el-pagination v-model:current-page="page" v-model:page-size="pageSize" :total="total"
          :page-sizes="[10, 20, 50]" layout="total, sizes, prev, pager, next" background size="small"
          @current-change="() => loadOrders()" @size-change="handleSizeChange" />
      </div>
    </el-card>

    <OrderDetailDrawer v-model="detailVisible" :order-id="detailOrderId" can-manage
      @changed="loadOrders(true)" />
    <ReturnDrawer v-model="returnVisible" :order-id="returnOrderId" @success="onReturnSuccess" />
    <ExportDetailDialog v-model="exportVisible" :scope="scope" :scope-chosen="scopeChosen" />
  </div>
</template>

<style scoped>
.head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.skeleton-wrap {
  padding: 8px 0;
}

.empty-state {
  padding: 36px 0;
  text-align: center;
  color: var(--app-muted);
  line-height: 1.6;
}

.empty-state p {
  margin: 0 0 10px;
  font-size: 13px;
}

.order-list {
  min-height: 80px;
}

.approve-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 12px;
  padding: 12px;
  border: 1px solid var(--app-primary-border-soft);
  border-radius: 10px;
  background: var(--app-surface-tint);
}

.approve-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.approve-stocks {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.stock-chip {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--app-primary-soft);
  color: var(--app-text-secondary);
  font-size: 12px;
  line-height: 1.6;
}

.stock-chip.short {
  background: var(--app-danger-soft);
  color: var(--app-danger-text);
}

.approve-label {
  font-size: 12px;
  color: var(--app-muted);
  min-width: 52px;
}

.quick-dues {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.quick-chip {
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--app-border-strong);
  border-radius: 999px;
  background: var(--app-surface);
  color: var(--app-text-tertiary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.quick-chip:hover {
  border-color: var(--app-primary-border);
  color: var(--app-primary);
}

.quick-chip.active {
  border-color: var(--app-primary-fill);
  background: var(--app-primary-fill);
  color: var(--app-on-primary);
}

.approve-hint {
  font-size: 12px;
  color: var(--app-muted);
}

.approve-buttons {
  display: flex;
  gap: 8px;
  margin-left: auto;
}

@media (max-width: 768px) {
  .approve-buttons {
    margin-left: 0;
    width: 100%;
    justify-content: flex-end;
  }
}
</style>
