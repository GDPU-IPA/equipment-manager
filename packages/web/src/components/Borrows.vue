<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ArrowDown, Download, Filter, MoreFilled, Refresh, Tickets } from '@element-plus/icons-vue'
import { api, errorMessage } from '../api'
import {
  dueAfterDays,
  formatShort,
  isLateReturn,
  isOrderOverdue,
  overdueText,
  orderStatusText,
  remainingHint,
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
    || returnVisible.value || detailVisible.value || exportVisible.value || moreOpenId.value !== null),
})

const EMPTY_TEXT: Record<Scope, string> = {
  all: '还没有成员提交借用申请',
  pending: '没有等待审批的申请',
  borrowed: '当前没有借出中的订单',
  overdue: '当前没有逾期未还的订单',
  returned: '还没有已结清的订单',
  cancelled: '没有已取消的订单',
}

// 移动端默认收起时间筛选，避免筛选区占掉半屏
const mobileFilterOpen = ref(false)
const hasTimeFilter = computed(() => dateRange.value !== null)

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
// 记录 ⋯ 菜单当前展开的订单，自动刷新期间跳过刷新避免把菜单关掉
const moreOpenId = ref<number | null>(null)

function onMoreVisible(order: OrderSummary, visible: boolean) {
  if (visible) moreOpenId.value = order.id
  else if (moreOpenId.value === order.id) moreOpenId.value = null
}

function changeScope(next: Scope) {
  selectScope(next)
  if (route.query.scope !== next) {
    void router.replace({ query: { ...route.query, scope: next } })
  }
}

// 手动改地址栏或浏览器前进/后退时同步当前队列；切标签触发的 replace 因值相同会在这里跳过
watch(() => route.query.scope, (raw) => {
  if (typeof raw !== 'string' || raw === scope.value) return
  if (!SCOPES.some(item => item.key === raw)) return
  selectScope(raw as Scope)
})

function isOwn(order: OrderSummary) {
  return currentUser.value?.id === order.user_id
}

function avatarHue(order: OrderSummary) {
  return ((Number(order.user_id) || 0) * 47 + 210) % 360
}

function initial(order: OrderSummary) {
  return order.user_name.slice(0, 1).toUpperCase()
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

function short(value: string | null) {
  return formatShort(value).slice(5)
}

// 行内第二行：按状态展示最有用的那一句，而不是固定堆叠提交/应还/归还三组时间
function stateLine(order: OrderSummary) {
  if (order.status === 3 && order.last_return_at) {
    const timing = returnTimingText(order.due_date, order.last_return_at)
    const label = !timing || timing === '按时归还' ? '按时' : timing.replace(/归还$/, '')
    return `已于 ${short(order.last_return_at)} 归还 · ${label}`
  }
  if (order.status === 2) {
    const parts = [`已还 ${returnedQty(order)}/${totalQty(order)}`]
    if (order.due_date) {
      const hint = remainingHint(order.due_date)
      parts.push(`应还 ${short(order.due_date)}${hint ? ` · ${hint}` : ''}`)
    } else {
      parts.push('未设置应还时间')
    }
    return parts.join(' · ')
  }
  if (order.status === 1) {
    if (!order.due_date) return '未设置应还时间'
    const hint = remainingHint(order.due_date)
    return `应还 ${short(order.due_date)}${hint ? ` · ${hint}` : ''}`
  }
  return `提交于 ${short(order.submit_at)}`
}

function stateLineLate(order: OrderSummary) {
  return order.status === 3 && isLateReturn(order.due_date, order.last_return_at)
}

function stateLineTitle(order: OrderSummary) {
  if (order.status === 3) return returnInfoText(order)
  if (order.due_date) return `应还 ${formatShort(order.due_date)}`
  return `提交于 ${formatShort(order.submit_at)}`
}

function handleCommand(order: OrderSummary, command: string) {
  if (command === 'quick-approve') void quickApprove(order)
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
        <el-button class="hide-sm-text" aria-label="导出明细" title="导出明细" @click="exportVisible = true">
          <el-icon><Download /></el-icon>
          <span class="btn-text">导出明细</span>
        </el-button>
        <el-button class="hide-sm-text" :loading="loading" aria-label="刷新" title="刷新" @click="loadOrders()">
          <el-icon><Refresh /></el-icon>
          <span class="btn-text">刷新</span>
        </el-button>
      </div>
    </div>

    <el-card shadow="never">
      <div class="borrow-filters">
        <OrderTabs :scope="scope" :counts="counts" @select="changeScope" />
        <div class="filter-row">
          <KeywordFilter v-model="keyword" />
          <button type="button" class="filter-toggle" :class="{ active: mobileFilterOpen || hasTimeFilter }"
            :aria-expanded="mobileFilterOpen" aria-controls="borrow-time-filter" @click="mobileFilterOpen = !mobileFilterOpen">
            <el-icon><Filter /></el-icon>
            <span>筛选</span>
            <span v-if="hasTimeFilter" class="filter-count">1</span>
            <el-icon class="filter-caret" :class="{ open: mobileFilterOpen }"><ArrowDown /></el-icon>
          </button>
          <div id="borrow-time-filter" class="filter-time" :class="{ open: mobileFilterOpen }">
            <DateRangeFilter v-model="dateRange" v-model:field="dateField" />
          </div>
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
        <div v-loading="loading" class="order-list desktop-only">
          <article v-for="order in orders" :key="order.id" class="order-row"
            :class="{ 'is-pending': order.status === 0, 'is-overdue': isOrderOverdue(order) }">
            <div class="row-who">
              <span class="avatar" :style="{ '--avatar-hue': avatarHue(order) }">{{ initial(order) }}</span>
              <div class="who-text">
                <div class="who-top">
                  <strong class="who-name">{{ order.user_name }}</strong>
                  <span v-if="isOwn(order)" class="self-mark">我的申请</span>
                </div>
                <span class="who-sub">{{ order.username }} · #{{ order.id }}</span>
              </div>
            </div>

            <div class="row-items" :title="itemsTitle(order)">
              <span class="items-text">{{ itemsSummary(order) }}</span>
              <span v-if="itemsMeta(order)" class="items-sub">{{ itemsMeta(order) }}</span>
            </div>

            <div class="row-state">
              <div class="state-top">
                <span class="status-text" :class="`tone-${statusTone(order.status)}`">
                  <i class="status-dot" aria-hidden="true"></i>{{ orderStatusText(order.status) }}
                </span>
                <span v-if="isOrderOverdue(order)" class="overdue-badge">{{ overdueText(order.due_date) }}</span>
              </div>
              <span class="state-sub" :class="{ late: stateLineLate(order) }" :title="stateLineTitle(order)">{{ stateLine(order) }}</span>
            </div>

            <div class="row-actions">
              <!-- 查看固定在最左槽位：轻量文字按钮，与业务动作按钮区分开 -->
              <el-button class="detail-btn" :aria-label="`查看订单 ${order.id} 详情`" @click="openDetail(order)">详情</el-button>
              <template v-if="order.status === 0">
                <el-button class="row-btn" :aria-label="`通过订单 ${order.id}`" @click="openAction(order, 'approve')">通过</el-button>
                <el-dropdown trigger="click" popper-class="action-more-menu"
                  @visible-change="(visible: boolean) => onMoreVisible(order, visible)"
                  @command="(command: string | number | object) => handleCommand(order, String(command))">
                  <el-button class="more-btn" :loading="quickApproving === order.id || cancellingId === order.id"
                    :aria-label="`订单 ${order.id} 更多操作`" title="更多操作"><el-icon><MoreFilled /></el-icon></el-button>
                  <template #dropdown>
                    <el-dropdown-menu>
                      <el-dropdown-item command="quick-approve" :disabled="quickApproving !== null">快速通过（7 天）</el-dropdown-item>
                      <el-dropdown-item command="cancel" divided class="menu-danger" :disabled="cancellingId !== null">取消订单</el-dropdown-item>
                    </el-dropdown-menu>
                  </template>
                </el-dropdown>
              </template>
              <template v-else-if="order.status === 1 || order.status === 2">
                <el-button class="row-btn" :aria-label="`登记归还订单 ${order.id}`" @click="openReturn(order)">登记归还</el-button>
                <el-dropdown trigger="click" popper-class="action-more-menu"
                  @visible-change="(visible: boolean) => onMoreVisible(order, visible)"
                  @command="(command: string | number | object) => handleCommand(order, String(command))">
                  <el-button class="more-btn" :aria-label="`订单 ${order.id} 更多操作`" title="更多操作">
                    <el-icon><MoreFilled /></el-icon>
                  </el-button>
                  <template #dropdown>
                    <el-dropdown-menu>
                      <el-dropdown-item command="due">修改应还时间</el-dropdown-item>
                      <el-dropdown-item v-if="order.due_date" command="remind">复制催还文案</el-dropdown-item>
                    </el-dropdown-menu>
                  </template>
                </el-dropdown>
              </template>
              <template v-else-if="order.status === 4">
                <el-button class="row-btn" :loading="restoringId === order.id"
                  :disabled="restoringId !== null && restoringId !== order.id"
                  :aria-label="`恢复订单 ${order.id} 为待审批`" @click="restoreOrder(order)">恢复</el-button>
                <span class="action-slot" aria-hidden="true"></span>
              </template>
              <template v-else>
                <span class="action-slot" aria-hidden="true"></span>
                <span class="action-slot" aria-hidden="true"></span>
              </template>
            </div>
          </article>
        </div>

        <div v-loading="loading" class="order-list mobile-only">
          <OrderCard v-for="order in orders" :key="order.id" :order="order" show-user>
            <template #actions>
              <div v-if="order.status === 0" class="m-actions">
                <el-button class="detail-btn" @click="openDetail(order)">详情</el-button>
                <el-button class="row-btn m-primary" @click="openAction(order, 'approve')">通过</el-button>
                <el-dropdown trigger="click" popper-class="action-more-menu"
                  @visible-change="(visible: boolean) => onMoreVisible(order, visible)"
                  @command="(command: string | number | object) => handleCommand(order, String(command))">
                  <el-button class="more-btn" :loading="quickApproving === order.id || cancellingId === order.id"
                    aria-label="更多操作" title="更多操作"><el-icon><MoreFilled /></el-icon></el-button>
                  <template #dropdown>
                    <el-dropdown-menu>
                      <el-dropdown-item command="quick-approve" :disabled="quickApproving !== null">快速通过（7 天）</el-dropdown-item>
                      <el-dropdown-item command="cancel" divided class="menu-danger" :disabled="cancellingId !== null">取消订单</el-dropdown-item>
                    </el-dropdown-menu>
                  </template>
                </el-dropdown>
              </div>
              <div v-else-if="order.status === 1 || order.status === 2" class="m-actions">
                <el-button class="detail-btn" @click="openDetail(order)">详情</el-button>
                <el-button class="row-btn m-primary" @click="openReturn(order)">登记归还</el-button>
                <el-dropdown trigger="click" popper-class="action-more-menu"
                  @visible-change="(visible: boolean) => onMoreVisible(order, visible)"
                  @command="(command: string | number | object) => handleCommand(order, String(command))">
                  <el-button class="more-btn" aria-label="更多操作" title="更多操作"><el-icon><MoreFilled /></el-icon></el-button>
                  <template #dropdown>
                    <el-dropdown-menu>
                      <el-dropdown-item command="due">修改应还时间</el-dropdown-item>
                      <el-dropdown-item v-if="order.due_date" command="remind">复制催还文案</el-dropdown-item>
                    </el-dropdown-menu>
                  </template>
                </el-dropdown>
              </div>
              <div v-else-if="order.status === 4" class="m-actions">
                <el-button class="detail-btn" @click="openDetail(order)">详情</el-button>
                <el-button class="row-btn m-primary" :loading="restoringId === order.id"
                  :disabled="restoringId !== null && restoringId !== order.id" @click="restoreOrder(order)">恢复为待审批</el-button>
              </div>
              <div v-else class="m-actions">
                <el-button class="detail-btn is-only" @click="openDetail(order)">详情</el-button>
              </div>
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

.filter-time {
  display: contents;
}

.filter-toggle {
  display: none;
}

/* 桌面端：紧凑卡片行，保留圆角、留白与主色，不做表头与栅格线 */
.order-row {
  display: grid;
  /* 末列固定宽度（详情 44 + 主操作 92 + 更多 32 + 间距 16），保证所有行四列轨道一致 */
  grid-template-columns: minmax(180px, 1.2fr) minmax(220px, 1.6fr) minmax(200px, 1.4fr) 184px;
  align-items: center;
  gap: 16px;
  padding: 11px 16px 11px 14px;
  border: 1px solid var(--app-border);
  border-left-width: 3px;
  border-left-color: var(--app-border);
  border-radius: 12px;
  background: var(--app-surface);
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.order-row + .order-row {
  margin-top: 8px;
}

.order-row:hover {
  border-top-color: var(--app-border-strong);
  border-right-color: var(--app-border-strong);
  border-bottom-color: var(--app-border-strong);
  box-shadow: var(--app-shadow-md);
}

.order-row.is-pending {
  border-left-color: var(--app-primary);
}

.order-row.is-overdue {
  border-left-color: var(--app-danger);
}

.row-who {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.avatar {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: hsl(var(--avatar-hue, 220) 45% 45% / 0.16);
  color: hsl(var(--avatar-hue, 220) 45% 32%);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 600;
  flex-shrink: 0;
}

:global(:root.dark) .avatar {
  background: hsl(var(--avatar-hue, 220) 50% 62% / 0.2);
  color: hsl(var(--avatar-hue, 220) 60% 78%);
}

.who-text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  line-height: 1.35;
}

.who-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
}

.who-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--app-text-strong);
}

.self-mark {
  padding: 0 5px;
  border-radius: 4px;
  background: var(--app-primary-soft);
  color: var(--app-primary-muted);
  font-size: 11px;
  font-weight: 500;
  line-height: 17px;
  white-space: nowrap;
}

.who-sub {
  font-size: 12px;
  color: var(--app-text-muted);
}

.row-items,
.row-state {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  line-height: 1.4;
}

.row-state {
  align-items: flex-start;
  gap: 3px;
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

.state-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.status-text {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 500;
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

.state-sub {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--app-text-muted);
  font-variant-numeric: tabular-nums;
}

.state-sub.late {
  color: var(--app-danger-text);
}

/* 操作区固定三槽：查看（轻量文字）｜主操作（浅底按钮）｜更多（图标按钮） */
.row-actions {
  display: grid;
  grid-template-columns: 44px 92px 32px;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
}

.row-actions .el-dropdown {
  display: inline-flex;
  vertical-align: middle;
}

/* 间距由 grid/flex 的 gap 控制，去掉 Element 相邻按钮自带的 margin-left */
.row-actions .el-button + .el-button,
.m-actions .el-button + .el-button {
  margin-left: 0;
}

/* 查看类操作：无底文字按钮，比业务动作轻一层 */
.detail-btn {
  --el-button-bg-color: transparent;
  --el-button-border-color: transparent;
  --el-button-text-color: var(--app-text-secondary);
  --el-button-hover-bg-color: var(--app-primary-soft);
  --el-button-hover-border-color: transparent;
  --el-button-hover-text-color: var(--app-primary);
  --el-button-active-bg-color: var(--app-primary-soft);
  --el-button-active-border-color: transparent;
  --el-button-active-text-color: var(--app-primary);
  width: 44px;
  height: 32px;
  padding: 0;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 500;
}

/* 业务动作：同一套浅底按钮；主操作固定 92px，更多固定 32×32 */
.row-btn,
.more-btn {
  --el-button-bg-color: var(--app-primary-soft);
  --el-button-border-color: transparent;
  --el-button-text-color: var(--app-primary);
  --el-button-hover-bg-color: var(--app-primary-border-soft);
  --el-button-hover-border-color: transparent;
  --el-button-hover-text-color: var(--app-primary);
  --el-button-active-bg-color: var(--app-primary-border-soft);
  --el-button-active-border-color: transparent;
  --el-button-active-text-color: var(--app-primary);
  border-radius: 8px;
  font-weight: 500;
}

.row-btn {
  width: 92px;
  height: 32px;
  padding: 0 10px;
  font-size: 13px;
}

.more-btn {
  width: 32px;
  height: 32px;
  padding: 0;
}

.more-btn .el-icon {
  font-size: 16px;
}

.action-slot {
  display: inline-block;
  width: 100%;
  height: 32px;
}

.m-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}

.m-actions .row-btn {
  flex: 1;
  width: auto;
  height: 36px;
  font-size: 14px;
}

.m-actions .detail-btn {
  flex: 0 0 auto;
  width: auto;
  min-width: 48px;
  height: 36px;
  padding: 0 10px;
  font-size: 14px;
}

.m-actions .detail-btn.is-only {
  flex: 1;
}

.m-actions .more-btn {
  flex: 0 0 36px;
  width: 36px;
  height: 36px;
}

@media (max-width: 768px) {
  .page-head {
    margin-bottom: 14px;
  }

  .page-head p {
    display: none;
  }

  .head-actions {
    gap: 6px;
  }

  .head-actions .hide-sm-text {
    padding-left: 10px;
    padding-right: 10px;
  }

  .head-actions .hide-sm-text .btn-text {
    display: none;
  }

  .filter-row {
    gap: 8px;
    margin-bottom: 12px;
  }

  .filter-row :deep(.keyword-filter) {
    flex: 1 1 0;
    min-width: 0;
    flex-wrap: nowrap;
    gap: 0;
  }

  .filter-row :deep(.keyword-label) {
    display: none;
  }

  .filter-row :deep(.keyword-input) {
    width: 100%;
  }

  .filter-toggle {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 32px;
    flex-shrink: 0;
    padding: 0 10px;
    border: 1px solid var(--app-border-strong);
    border-radius: 8px;
    background: var(--app-surface);
    color: var(--app-text-secondary);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }

  .filter-toggle.active {
    border-color: var(--app-primary-border);
    background: var(--app-primary-soft);
    color: var(--app-primary);
    font-weight: 500;
  }

  .filter-count {
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    border-radius: 999px;
    background: var(--app-primary-fill);
    color: var(--app-on-primary);
    font-size: 11px;
    line-height: 16px;
    text-align: center;
  }

  .filter-caret {
    font-size: 12px;
    transition: transform 0.15s ease;
  }

  .filter-caret.open {
    transform: rotate(180deg);
  }

  .filter-time {
    display: none;
    flex: 1 1 100%;
    width: 100%;
    padding-top: 2px;
  }

  .filter-time.open {
    display: block;
  }

  .filter-time :deep(.time-filter) {
    margin-bottom: 0;
  }

  .filter-row :deep(.time-picker) {
    width: 100%;
  }
}
</style>

<style>
/* 下拉菜单 teleport 到 body，危险动作（取消订单）单独标红需用全局选择器 */
.action-more-menu .el-dropdown-menu__item.menu-danger:not(.is-disabled) {
  color: var(--app-danger-text);
}
</style>
