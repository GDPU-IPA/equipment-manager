<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ArrowDown, Refresh, Tickets } from '@element-plus/icons-vue'
import { api, errorMessage } from '../api'
import {
  dueAfterDays,
  formatShort,
  isLateReturn,
  isOrderOverdue,
  overdueText,
  orderStatusText,
  returnInfoText,
  returnTimingText,
  SCOPES,
  type OrderSummary,
  type Scope,
} from '../order'
import { useOrderList } from '../order-list'
import { currentUser } from '../session'
import ApproveDrawer from './ApproveDrawer.vue'
import DateRangeFilter from './DateRangeFilter.vue'
import ExportDetailDialog from './ExportDetailDialog.vue'
import KeywordFilter from './KeywordFilter.vue'
import OrderCard from './OrderCard.vue'
import OrderDetailDrawer from './OrderDetailDrawer.vue'
import OrderTabs from './OrderTabs.vue'
import ReturnDrawer from './ReturnDrawer.vue'
import TablePagination from './TablePagination.vue'

const route = useRoute()
const router = useRouter()
const {
  scope, scopeChosen, dateRange, dateField, keyword, counts, orders, page, pageSize, total, loading, error, cancellingId,
  loadOrders, selectScope, lockScope, cancelOrder,
} = useOrderList({
  isBusy: () => Boolean(actionVisible.value || quickApproving.value !== null || restoringId.value !== null
    || returnVisible.value || detailVisible.value || exportVisible.value),
})

const EMPTY_TEXT: Record<Scope, string> = {
  all: '还没有成员提交借用申请',
  pending: '没有等待审批的申请',
  borrowed: '当前没有借出中的订单',
  overdue: '当前没有逾期未还的订单',
  returned: '还没有已结清的订单',
  cancelled: '没有已取消的订单',
}

// 审批通过 / 修改应还时间
const actionVisible = ref(false)
const actionMode = ref<'approve' | 'due'>('approve')
const actionOrder = ref<OrderSummary | null>(null)

function openAction(order: OrderSummary, mode: 'approve' | 'due') {
  actionOrder.value = order
  actionMode.value = mode
  actionVisible.value = true
}

function onActionSuccess() {
  lockScope()
  void loadOrders(true)
}

const quickApproving = ref<number | null>(null)

function changeScope(next: Scope) {
  selectScope(next)
  if (route.query.scope) {
    void router.replace({ query: { ...route.query, scope: next } })
  }
}

function isOwn(order: OrderSummary) {
  return currentUser.value?.id === order.user_id
}

function itemsSummary(order: OrderSummary) {
  return order.items
    .map(line => `${line.item_name} ×${line.borrow_qty}${line.returned_qty > 0 && order.status !== 3 ? `（已还 ${line.returned_qty}）` : ''}`)
    .join('、')
}

function itemsTitle(order: OrderSummary) {
  const base = order.items.map(line => `${line.item_name} ×${line.borrow_qty}`).join('、')
  return order.remark ? `${base}；备注：${order.remark}` : base
}

// 只有多件器材或带备注时才需要第二行说明，避免每行重复“共 1 种 · 1 件”
function itemsMeta(order: OrderSummary) {
  const parts: string[] = []
  if (order.items.length > 1) parts.push(`共 ${order.items.length} 种 · ${totalQty(order)} 件`)
  if (order.remark) parts.push(`备注：${order.remark}`)
  return parts.join(' · ')
}

function statusTone(status: number) {
  if (status === 0) return 'pending'
  if (status === 1 || status === 2) return 'active'
  if (status === 3) return 'done'
  return 'cancelled'
}

function totalQty(order: OrderSummary) {
  return order.items.reduce((sum, line) => sum + line.borrow_qty, 0)
}

function returnedQty(order: OrderSummary) {
  return order.items.reduce((sum, line) => sum + line.returned_qty, 0)
}

// 表格里压成单行保持行高，完整文案放到 title
function tableReturnInfo(order: OrderSummary) {
  if (!order.last_return_at) return ''
  const time = formatShort(order.last_return_at).slice(5)
  if (order.status === 2) return `最近归还 ${time}`
  if (order.status !== 3) return ''
  const timing = returnTimingText(order.due_date, order.last_return_at)
  if (!timing || timing === '按时归还') return `${time} 归还 · 按时`
  return `${time} 归还 · ${timing.replace(/归还$/, '')}`
}

function handleCommand(order: OrderSummary, command: string) {
  if (command === 'quick-approve') void quickApprove(order)
  else if (command === 'detail') openDetail(order)
  else if (command === 'cancel') cancelBorrow(order)
  else if (command === 'due') openAction(order, 'due')
  else if (command === 'remind') void copyRemind(order)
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
  if (quickApproving.value !== null) return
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
    lockScope()
    await loadOrders(true)
  } catch (reason) {
    ElMessage.error(errorMessage(reason))
  } finally {
    quickApproving.value = null
  }
}

function cancelBorrow(order: OrderSummary) {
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
  returnOrderId.value = order.id
  returnVisible.value = true
}

async function onReturnSuccess() {
  lockScope()
  await loadOrders(true)
}

const exportVisible = ref(false)

onMounted(() => {
  // 支持从工作台等位置通过 /borrows?scope=overdue 直接定位到指定队列
  const fromQuery = typeof route.query.scope === 'string' ? route.query.scope : ''
  if (fromQuery && SCOPES.some(item => item.key === fromQuery)) {
    lockScope()
    scope.value = fromQuery as Scope
  }
  void loadOrders()
})
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>借用审批</h1>
        <p>待审批申请优先展示，通过后即时扣减库存；借出中的订单在这里登记归还，历史记录可按状态、时间与关键字检索</p>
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
      <div class="borrow-filters">
        <OrderTabs :scope="scope" :counts="counts" @select="changeScope" />
        <div class="filter-row">
          <KeywordFilter v-model="keyword" />
          <DateRangeFilter v-model="dateRange" v-model:field="dateField" />
        </div>
      </div>

      <el-alert v-if="error" :title="error" type="error" show-icon class="message" />

      <div v-if="loading && !orders.length" class="skeleton-wrap">
        <el-skeleton :rows="5" animated />
      </div>
      <div v-else-if="!orders.length" class="empty-state">
        <p>{{ keyword.trim() ? '没有符合条件的订单' : EMPTY_TEXT[scope] }}</p>
        <el-button v-if="scope === 'pending' && counts.borrowed > 0" size="small" @click="changeScope('borrowed')">
          查看借出中的 {{ counts.borrowed }} 条
        </el-button>
        <el-button v-else-if="scope === 'borrowed' && counts.pending > 0" size="small" @click="changeScope('pending')">
          查看待审批的 {{ counts.pending }} 条
        </el-button>
      </div>
      <template v-else>
        <el-table v-loading="loading" :data="orders" row-key="id" class="desktop-only borrow-table">
          <el-table-column label="借用人" min-width="168">
            <template #default="{ row }">
              <div class="who-cell">
                <span class="who-line">
                  <strong class="who-name">{{ row.user_name }}</strong>
                  <span v-if="isOwn(row)" class="self-mark">我的申请</span>
                </span>
                <span class="who-sub">{{ row.username }} · #{{ row.id }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="器材" min-width="230">
            <template #default="{ row }">
              <div class="items-cell" :title="itemsTitle(row)">
                <span class="items-text">{{ itemsSummary(row) }}</span>
                <span v-if="itemsMeta(row)" class="items-sub">{{ itemsMeta(row) }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="状态" width="128">
            <template #default="{ row }">
              <div class="status-cell">
                <span class="status-text" :class="`tone-${statusTone(row.status)}`">
                  <i class="status-dot" aria-hidden="true"></i>{{ orderStatusText(row.status) }}
                </span>
                <span v-if="isOrderOverdue(row)" class="overdue-badge">{{ overdueText(row.due_date) }}</span>
                <span v-if="row.status === 2" class="status-sub">已还 {{ returnedQty(row) }}/{{ totalQty(row) }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="提交时间" width="140">
            <template #default="{ row }">
              <span class="time-muted">{{ formatShort(row.submit_at) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="应还时间" width="184">
            <template #default="{ row }">
              <div class="due-cell">
                <span v-if="row.due_date" class="due-main">{{ formatShort(row.due_date) }}</span>
                <span v-else class="due-note">{{ row.status === 0 ? '通过时设置' : '—' }}</span>
                <span v-if="tableReturnInfo(row)" class="return-line" :title="returnInfoText(row)"
                  :class="{ late: isLateReturn(row.due_date, row.last_return_at) }">{{ tableReturnInfo(row) }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="210" align="right">
            <template #default="{ row }">
              <div class="row-actions">
                <template v-if="row.status === 0">
                  <el-button type="primary" :aria-label="`通过订单 ${row.id}`"
                    @click="openAction(row, 'approve')">通过</el-button>
                  <el-dropdown trigger="click" @command="(command: string | number | object) => handleCommand(row, String(command))">
                    <el-button :loading="quickApproving === row.id || cancellingId === row.id"
                      :aria-label="`订单 ${row.id} 更多操作`">
                      <span>更多</span>
                      <el-icon class="el-icon--right"><ArrowDown /></el-icon>
                    </el-button>
                    <template #dropdown>
                      <el-dropdown-menu>
                        <el-dropdown-item command="quick-approve" :disabled="quickApproving !== null">快速通过（7 天）</el-dropdown-item>
                        <el-dropdown-item command="detail">订单详情</el-dropdown-item>
                        <el-dropdown-item command="cancel" divided :disabled="cancellingId !== null">取消订单</el-dropdown-item>
                      </el-dropdown-menu>
                    </template>
                  </el-dropdown>
                </template>
                <template v-else-if="row.status === 1 || row.status === 2">
                  <el-button type="primary" :aria-label="`登记归还订单 ${row.id}`"
                    @click="openReturn(row)">登记归还</el-button>
                  <el-dropdown trigger="click" @command="(command: string | number | object) => handleCommand(row, String(command))">
                    <el-button :aria-label="`订单 ${row.id} 更多操作`">
                      <span>更多</span>
                      <el-icon class="el-icon--right"><ArrowDown /></el-icon>
                    </el-button>
                    <template #dropdown>
                      <el-dropdown-menu>
                        <el-dropdown-item command="due">修改应还时间</el-dropdown-item>
                        <el-dropdown-item v-if="row.due_date" command="remind">复制催还文案</el-dropdown-item>
                        <el-dropdown-item command="detail" divided>订单详情</el-dropdown-item>
                      </el-dropdown-menu>
                    </template>
                  </el-dropdown>
                </template>
                <template v-else-if="row.status === 4">
                  <el-button :loading="restoringId === row.id"
                    :disabled="restoringId !== null && restoringId !== row.id"
                    :aria-label="`恢复订单 ${row.id} 为待审批`" title="恢复为待审批"
                    @click="restoreOrder(row)">恢复</el-button>
                  <el-button link type="primary" @click="openDetail(row)">详情</el-button>
                </template>
                <el-button v-else link type="primary" @click="openDetail(row)">详情</el-button>
              </div>
            </template>
          </el-table-column>
        </el-table>

        <div v-loading="loading" class="order-list mobile-only">
          <OrderCard v-for="order in orders" :key="order.id" :order="order" show-user>
            <template #actions>
              <template v-if="order.status === 0">
                <el-button size="small" :loading="cancellingId === order.id" @click="cancelBorrow(order)">取消订单</el-button>
                <el-button size="small" type="success" plain :loading="quickApproving === order.id"
                  :disabled="quickApproving !== null && quickApproving !== order.id"
                  @click="quickApprove(order)">快速通过（7 天）</el-button>
                <el-button size="small" type="primary" @click="openAction(order, 'approve')">通过</el-button>
              </template>
              <template v-else-if="order.status === 1 || order.status === 2">
                <el-button size="small" type="primary" @click="openReturn(order)">登记归还</el-button>
                <el-button size="small" @click="openAction(order, 'due')">改应还</el-button>
                <el-button v-if="order.due_date" size="small" @click="copyRemind(order)">复制催还文案</el-button>
              </template>
              <template v-else-if="order.status === 4">
                <el-button size="small" :loading="restoringId === order.id"
                  :disabled="restoringId !== null && restoringId !== order.id" @click="restoreOrder(order)">恢复为待审批</el-button>
              </template>
              <el-button size="small" link type="primary" @click="openDetail(order)">详情</el-button>
            </template>
          </OrderCard>
        </div>
      </template>

      <TablePagination v-model:page="page" v-model:page-size="pageSize" :total="total" @change="loadOrders()" />
    </el-card>

    <ApproveDrawer v-model="actionVisible" :mode="actionMode" :order="actionOrder" @success="onActionSuccess" />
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

.borrow-filters :deep(.order-scope-tabs) {
  margin-bottom: 10px;
}

.filter-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 18px;
  margin-bottom: 14px;
}

.filter-row :deep(.keyword-filter),
.filter-row :deep(.time-filter) {
  margin-bottom: 0;
}

.filter-row :deep(.keyword-input) {
  width: 240px;
}

.filter-row :deep(.time-picker) {
  width: 220px;
}

/* 表格：浅底表头 + 中等对比分隔，保持 60px 左右行高 */
.borrow-table {
  --el-table-border-color: var(--app-divider);
  --el-table-header-bg-color: var(--app-surface-muted);
  --el-table-row-hover-bg-color: var(--app-surface-soft);
  --el-table-bg-color: transparent;
  --el-table-tr-bg-color: transparent;
}

.borrow-table :deep(th.el-table__cell) {
  padding: 10px 0;
  background: var(--app-surface-muted);
  border-bottom: 1px solid var(--app-border);
  font-size: 12px;
  font-weight: 500;
  color: var(--app-text-muted);
}

.borrow-table :deep(th.el-table__cell:first-child .cell) {
  padding-left: 14px;
}

.borrow-table :deep(td.el-table__cell) {
  padding: 10px 0;
  vertical-align: middle;
}

.borrow-table :deep(td.el-table__cell:first-child .cell) {
  padding-left: 14px;
}

.borrow-table :deep(td.el-table__cell:last-child .cell) {
  padding-right: 14px;
}

.who-cell,
.items-cell,
.due-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  line-height: 1.4;
}

.who-line {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.who-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--app-text-strong);
}

.self-mark {
  padding: 0 6px;
  border-radius: 4px;
  background: var(--app-primary-soft);
  color: var(--app-primary-muted);
  font-size: 11px;
  font-weight: 500;
  line-height: 18px;
  white-space: nowrap;
}

.who-sub {
  font-size: 12px;
  color: var(--app-text-muted);
}

.items-text {
  font-size: 13px;
  color: var(--app-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.items-sub {
  font-size: 12px;
  color: var(--app-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.status-cell {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}

.status-text {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.4;
  white-space: nowrap;
}

.status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  flex-shrink: 0;
}

.tone-pending {
  color: var(--app-warning-text);
}

.tone-active {
  color: var(--app-primary);
}

.tone-done {
  color: var(--app-success-text);
}

.tone-cancelled {
  color: var(--app-muted);
}

.overdue-badge {
  display: inline-block;
  padding: 0 7px;
  border-radius: 999px;
  background: var(--app-danger-soft);
  color: var(--app-danger-text);
  font-size: 11px;
  font-weight: 600;
  line-height: 18px;
  white-space: nowrap;
}

.status-sub {
  font-size: 12px;
  color: var(--app-text-muted);
}

.time-muted {
  font-size: 13px;
  color: var(--app-text-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.due-main {
  font-size: 13px;
  font-weight: 500;
  color: var(--app-text);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.due-note {
  font-size: 12px;
  color: var(--app-text-faint);
}

.return-line {
  font-size: 12px;
  color: var(--app-text-muted);
  white-space: nowrap;
}

.return-line.late {
  color: var(--app-danger-text);
}

.row-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  white-space: nowrap;
}

.row-actions .el-dropdown {
  vertical-align: middle;
}

@media (max-width: 768px) {
  .filter-row :deep(.keyword-input),
  .filter-row :deep(.time-picker) {
    width: 100%;
  }
}
</style>
