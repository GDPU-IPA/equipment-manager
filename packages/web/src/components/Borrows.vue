<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Refresh, Tickets } from '@element-plus/icons-vue'
import { api, errorMessage, type ApiResponse } from '../api'
import { currentUser } from '../session'

interface OrderSummary {
  id: number
  user_id: number
  status: number
  submit_at: string
  confirm_at: string | null
  due_date: string | null
  remark: string | null
  username: string
  user_name: string
  items: Array<{ item_id: number; item_name: string; borrow_qty: number; returned_qty: number }>
}

interface OrderCounts {
  all: number
  pending: number
  borrowed: number
  returned: number
  cancelled: number
}

interface OrderListData {
  list: OrderSummary[]
  page: number
  pageSize: number
  total: number
  scope: Scope
  counts: OrderCounts
}

interface OrderDetail {
  id: number
  status: number
  submit_at: string
  confirm_at: string | null
  due_date: string | null
  remark: string | null
  user_info: { username: string; name?: string | null }
  admin_info: { username: string; name?: string | null } | null
  items: Array<{
    id: number
    item_id: number
    item_name: string
    borrow_qty: number
    returned_qty: number
    status: number
    status_text: string
  }>
  return_records: Array<{
    id: number
    item_id: number
    return_qty: number
    item_condition: number
    remark: string | null
    is_void: number
    void_reason: string | null
    return_at: string
  }>
}

interface ReturnRow {
  item_id: number
  item_name: string
  remaining: number
  return_qty: number
  item_condition: number
  remark: string
}

type Scope = 'all' | 'pending' | 'borrowed' | 'returned' | 'cancelled'

const ORDER_STATUS: Record<number, string> = {
  0: '待审批', 1: '借用中', 2: '部分归还', 3: '已结清', 4: '已取消',
}
const CONDITION: Record<number, string> = { 1: '完好', 2: '磨损', 3: '损坏' }
const SCOPES: Array<{ key: Scope; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'pending', label: '待审批' },
  { key: 'borrowed', label: '借出中' },
  { key: 'returned', label: '已结清' },
  { key: 'cancelled', label: '已取消' },
]
const QUICK_DUES = [1, 3, 7, 14]

const route = useRoute()
const router = useRouter()
const isAdmin = computed(() => currentUser.value?.role === 'admin')
const mineMode = computed(() => isAdmin.value && route.query.mine === '1')
const canManage = computed(() => isAdmin.value && !mineMode.value)
const scope = ref<Scope>('all')
const scopeChosen = ref(false)
const counts = ref<OrderCounts>({ all: 0, pending: 0, borrowed: 0, returned: 0, cancelled: 0 })
const orders = ref<OrderSummary[]>([])
const page = ref(1)
const pageSize = ref(10)
const total = ref(0)
const loading = ref(false)
const error = ref('')

const emptyText = computed(() => {
  if (scope.value === 'pending') return '没有等待审批的申请'
  if (scope.value === 'borrowed') return '当前没有借出中的订单'
  if (scope.value === 'returned') return '还没有已结清的订单'
  if (scope.value === 'cancelled') return '没有已取消的订单'
  return isAdmin.value ? '还没有借用记录' : '你还没有借用记录，去借用器材吧'
})

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function formatShort(value: string | null) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function relativeTime(value: string) {
  const diff = Date.now() - new Date(value).getTime()
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`
  return formatShort(value)
}

function isOrderOverdue(order: { due_date: string | null; status: number }) {
  return (order.status === 1 || order.status === 2)
    && !!order.due_date && new Date(order.due_date).getTime() < Date.now()
}

function overdueText(dueDate: string | null) {
  if (!dueDate) return '已逾期'
  const days = Math.floor((Date.now() - new Date(dueDate).getTime()) / 86_400_000)
  return days >= 1 ? `已逾期 ${days} 天` : '已逾期'
}

function orderStatusText(value: number) {
  return ORDER_STATUS[value] || `状态 ${value}`
}

function statusTagType(value: number): 'warning' | 'primary' | 'success' | 'info' | 'danger' {
  if (value === 0) return 'warning'
  if (value === 1 || value === 2) return 'primary'
  if (value === 3) return 'success'
  return 'info'
}

function conditionText(value: number) {
  return CONDITION[value] || `状态 ${value}`
}

function conditionTagType(value: number): 'success' | 'warning' | 'danger' {
  if (value === 1) return 'success'
  if (value === 2) return 'warning'
  return 'danger'
}

function dueAfterDays(days: number) {
  const date = new Date(Date.now() + days * 86_400_000)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function disablePastDate(date: Date) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return date.getTime() < today.getTime()
}

let ordersReq = 0
async function loadOrders(silent = false) {
  const req = ++ordersReq
  if (!silent) loading.value = true
  if (!silent) error.value = ''
  try {
    const { data } = await api.get<ApiResponse<OrderListData>>('/borrows/orders', {
      params: {
        page: page.value,
        pageSize: pageSize.value,
        scope: scopeChosen.value ? scope.value : undefined,
        mine: mineMode.value ? '1' : undefined,
      },
    })
    if (req !== ordersReq) return
    const result = data.data
    if (!result.list.length && result.total > 0 && page.value > 1) {
      page.value = Math.ceil(result.total / pageSize.value)
      return loadOrders(silent)
    }
    orders.value = result.list
    total.value = result.total
    counts.value = result.counts
    scope.value = result.scope
  } catch (reason) {
    if (req !== ordersReq) return
    if (!silent) {
      error.value = errorMessage(reason)
      orders.value = []
      total.value = 0
    }
  } finally {
    if (req === ordersReq && !silent) loading.value = false
  }
}

function selectScope(next: Scope) {
  scopeChosen.value = true
  scope.value = next
  page.value = 1
  approveId.value = null
  loadOrders()
}

function lockScope() {
  scopeChosen.value = true
}

function handleSizeChange() {
  page.value = 1
  loadOrders()
}

// 审批通过（行内展开）
const approveId = ref<number | null>(null)
const approveDue = ref('')
const quickDueDays = ref<number | null>(7)
const approving = ref(false)

function toggleApprove(order: OrderSummary) {
  if (approveId.value === order.id) {
    approveId.value = null
    return
  }
  approveId.value = order.id
  quickDueDays.value = 7
  approveDue.value = dueAfterDays(7)
}

function pickQuickDue(days: number) {
  quickDueDays.value = days
  approveDue.value = dueAfterDays(days)
}

function closeApprove() {
  if (approving.value) return
  approveId.value = null
}

async function confirmApprove(order: OrderSummary) {
  if (approving.value) return
  if (!approveDue.value) {
    ElMessage.warning('请选择应还时间')
    return
  }
  approving.value = true
  try {
    await api.patch(`/borrows/${order.id}/approve`, { due_date: approveDue.value })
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

const cancellingId = ref<number | null>(null)
async function cancelOrder(order: OrderSummary) {
  if (cancellingId.value) return
  const asAdmin = canManage.value
  const adminText = `确定取消订单 #${order.id}（${order.user_name}）吗？`
  const userText = `确定撤回订单 #${order.id} 的借用申请吗？`
  try {
    await ElMessageBox.confirm(asAdmin ? adminText : userText, asAdmin ? '取消订单' : '撤回申请', {
      confirmButtonText: asAdmin ? '取消订单' : '撤回申请',
      cancelButtonText: '再想想',
      type: 'warning',
    })
  } catch {
    return
  }
  cancellingId.value = order.id
  try {
    await api.patch(`/borrows/${order.id}/cancel`)
    ElMessage.success(asAdmin ? '订单已取消' : '申请已撤回')
    if (approveId.value === order.id) approveId.value = null
    lockScope()
    await loadOrders(true)
  } catch (reason) {
    ElMessage.error(errorMessage(reason))
  } finally {
    cancellingId.value = null
  }
}

// 详情抽屉
const detailVisible = ref(false)
const detailLoading = ref(false)
const detailError = ref('')
const detail = ref<OrderDetail | null>(null)

function itemName(itemId: number) {
  return detail.value?.items.find(item => item.item_id === itemId)?.item_name || `#${itemId}`
}

async function loadDetail(orderId: number) {
  detailLoading.value = true
  detailError.value = ''
  try {
    const { data } = await api.get<ApiResponse<OrderDetail>>(`/borrows/${orderId}`)
    detail.value = data.data
  } catch (reason) {
    detailError.value = errorMessage(reason)
  } finally {
    detailLoading.value = false
  }
}

async function openDetail(order: OrderSummary) {
  detail.value = null
  detailVisible.value = true
  await loadDetail(order.id)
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
    lockScope()
    await Promise.all([loadDetail(detail.value.id), loadOrders(true)])
  } catch (reason) {
    if (reason !== 'cancel' && reason !== 'close') ElMessage.error(errorMessage(reason))
  }
}

// 登记归还抽屉
const returnVisible = ref(false)
const returnTarget = ref<OrderSummary | null>(null)
const returnDetail = ref<OrderDetail | null>(null)
const returnRows = ref<ReturnRow[]>([])
const returnLoading = ref(false)
const returnError = ref('')
const returnSubmitting = ref(false)

async function openReturn(order: OrderSummary) {
  returnTarget.value = order
  returnDetail.value = null
  returnRows.value = []
  returnError.value = ''
  returnVisible.value = true
  returnLoading.value = true
  try {
    const { data } = await api.get<ApiResponse<OrderDetail>>(`/borrows/${order.id}`)
    returnDetail.value = data.data
    returnRows.value = data.data.items
      .filter(item => item.borrow_qty > item.returned_qty)
      .map(item => ({
        item_id: item.item_id,
        item_name: item.item_name,
        remaining: item.borrow_qty - item.returned_qty,
        return_qty: item.borrow_qty - item.returned_qty,
        item_condition: 1,
        remark: '',
      }))
  } catch (reason) {
    returnError.value = errorMessage(reason)
  } finally {
    returnLoading.value = false
  }
}

async function submitReturn() {
  if (!returnTarget.value || returnSubmitting.value) return
  const returns = returnRows.value
    .filter(row => row.return_qty > 0)
    .map(row => ({
      item_id: row.item_id,
      return_qty: row.return_qty,
      item_condition: row.item_condition,
      remark: row.remark.trim() || undefined,
    }))
  if (returns.length === 0) {
    ElMessage.warning('请至少填写一项归还数量')
    return
  }
  returnSubmitting.value = true
  returnError.value = ''
  try {
    await api.post(`/borrows/${returnTarget.value.id}/return`, { returns })
    ElMessage.success('归还登记成功')
    returnVisible.value = false
    lockScope()
    await loadOrders(true)
  } catch (reason) {
    returnError.value = errorMessage(reason)
  } finally {
    returnSubmitting.value = false
  }
}

watch(() => route.query.mine, (value, oldValue) => {
  if ((value === '1') === (oldValue === '1')) return
  scopeChosen.value = false
  page.value = 1
  approveId.value = null
  loadOrders()
})

onMounted(() => loadOrders())
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>{{ mineMode ? '我的借用申请' : '借用记录' }}</h1>
        <p v-if="mineMode">查看自己提交的借用申请、审批进度和归还情况</p>
        <p v-else-if="isAdmin">审批待处理申请，登记归还，查看历史订单</p>
        <p v-else>查看你的借用申请和归还进度</p>
      </div>
      <div class="head-actions">
        <el-button v-if="mineMode" @click="router.push('/borrows')">返回审批队列</el-button>
        <el-button :loading="loading" @click="loadOrders()">
          <el-icon><Refresh /></el-icon>
          <span>刷新</span>
        </el-button>
      </div>
    </div>

    <el-card shadow="never">
      <div class="scope-tabs" role="tablist">
        <button v-for="item in SCOPES" :key="item.key" type="button" role="tab" class="scope-tab"
          :class="{ active: scope === item.key }" :aria-selected="scope === item.key" @click="selectScope(item.key)">
          {{ item.label }} <span class="tab-count">{{ counts[item.key] }}</span>
        </button>
      </div>

      <el-alert v-if="error" :title="error" type="error" show-icon class="message" />

      <div v-if="loading && !orders.length" class="skeleton-wrap">
        <el-skeleton :rows="5" animated />
      </div>
      <div v-else-if="!orders.length" class="empty-state">
        <el-icon :size="34"><Tickets /></el-icon>
        <p>{{ emptyText }}</p>
        <el-button v-if="scope === 'pending' && counts.borrowed > 0" size="small" @click="selectScope('borrowed')">
          查看借出中的 {{ counts.borrowed }} 条
        </el-button>
        <el-button v-else-if="scope === 'borrowed' && counts.pending > 0" size="small" @click="selectScope('pending')">
          查看待审批的 {{ counts.pending }} 条
        </el-button>
      </div>
      <div v-else v-loading="loading" class="order-list">
        <article v-for="order in orders" :key="order.id" class="order-card">
          <header class="order-head">
            <div class="order-who">
              <span class="avatar">{{ order.user_name.slice(0, 1).toUpperCase() }}</span>
              <div class="who-text">
                <strong>
                  {{ order.user_name }}
                  <el-tag v-if="isAdmin && !mineMode && order.user_id === currentUser?.id" size="small" round effect="plain" class="mine-tag">我的申请</el-tag>
                </strong>
                <span :title="formatShort(order.submit_at)">#{{ order.id }} · {{ relativeTime(order.submit_at) }}提交</span>
              </div>
            </div>
            <div class="order-status">
              <el-tag v-if="isOrderOverdue(order)" type="danger" effect="dark" round size="small">{{ overdueText(order.due_date) }}</el-tag>
              <el-tag :type="statusTagType(order.status)" effect="light" round size="small">{{ orderStatusText(order.status) }}</el-tag>
            </div>
          </header>

          <div class="order-items">
            <span v-for="line in order.items" :key="line.item_id" class="item-pill">
              {{ line.item_name }} <em>×{{ line.borrow_qty }}</em>
              <small v-if="line.returned_qty > 0 && order.status !== 3">已还 {{ line.returned_qty }}</small>
            </span>
          </div>
          <p v-if="order.remark" class="order-remark">备注：{{ order.remark }}</p>

          <footer class="order-foot">
            <div class="order-due">
              <template v-if="order.due_date"><span class="muted">应还</span> {{ formatShort(order.due_date) }}</template>
              <template v-else><span class="muted">{{ order.status === 0 ? '等待管理员审批' : '未设置应还时间' }}</span></template>
            </div>
            <div class="order-actions">
              <template v-if="order.status === 0">
                <template v-if="canManage">
                  <el-button size="small" :loading="cancellingId === order.id" @click="cancelOrder(order)">取消订单</el-button>
                  <el-button size="small" type="primary" @click="toggleApprove(order)">{{ approveId === order.id ? '收起' : '通过' }}</el-button>
                </template>
                <el-button v-else size="small" :loading="cancellingId === order.id" @click="cancelOrder(order)">撤回申请</el-button>
              </template>
              <el-button v-else-if="canManage && (order.status === 1 || order.status === 2)" size="small" type="primary"
                @click="openReturn(order)">登记归还</el-button>
              <el-button size="small" link type="primary" @click="openDetail(order)">详情</el-button>
            </div>
          </footer>

          <div v-if="approveId === order.id" class="approve-panel">
            <div class="approve-row">
              <span class="approve-label">应还时间</span>
              <div class="quick-dues">
                <button v-for="days in QUICK_DUES" :key="days" type="button" class="quick-chip"
                  :class="{ active: quickDueDays === days }" @click="pickQuickDue(days)">{{ days }} 天后</button>
              </div>
            </div>
            <div class="approve-row">
              <el-date-picker v-model="approveDue" type="datetime" value-format="YYYY-MM-DD HH:mm:ss"
                :disabled-date="disablePastDate" placeholder="选择应还时间" size="small" style="width: 210px"
                @change="quickDueDays = null" />
              <span class="approve-hint">通过后立即扣减库存</span>
              <div class="approve-buttons">
                <el-button size="small" :disabled="approving" @click="closeApprove">取消</el-button>
                <el-button size="small" type="primary" :loading="approving" @click="confirmApprove(order)">确认通过</el-button>
              </div>
            </div>
          </div>
        </article>
      </div>

      <div class="table-footer">
        <el-pagination v-model:current-page="page" v-model:page-size="pageSize" :total="total"
          :page-sizes="[10, 20, 50]" layout="total, sizes, prev, pager, next" background size="small"
          @current-change="() => loadOrders()" @size-change="handleSizeChange" />
      </div>
    </el-card>

    <el-drawer v-model="detailVisible" :title="`订单 #${detail?.id ?? ''}`" size="min(480px, 100vw)">
      <div v-loading="detailLoading" class="drawer-body">
        <el-alert v-if="detailError" :title="detailError" type="error" show-icon class="message" />
        <template v-if="detail">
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
                <span class="muted">借 {{ line.borrow_qty }} · 已还 {{ line.returned_qty }}</span>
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

    <el-drawer v-model="returnVisible" :title="`登记归还 · 订单 #${returnTarget?.id ?? ''}`" size="min(500px, 100vw)"
      :close-on-click-modal="!returnSubmitting" :show-close="!returnSubmitting">
      <div v-if="returnLoading" class="skeleton-wrap">
        <el-skeleton :rows="4" animated />
      </div>
      <div v-else class="drawer-body">
        <el-alert v-if="returnError" :title="returnError" type="error" show-icon class="message" />
        <template v-if="returnDetail">
          <div class="return-info">
            <span>借用人 <strong>{{ returnDetail.user_info?.name || returnDetail.user_info?.username }}</strong></span>
            <span>应还 <strong>{{ returnDetail.due_date ? formatShort(returnDetail.due_date) : '-' }}</strong></span>
          </div>
          <div v-if="returnRows.length" class="return-lines">
            <div v-for="row in returnRows" :key="row.item_id" class="return-line">
              <div class="return-line-head">
                <strong>{{ row.item_name }}</strong>
                <span class="muted">未还 {{ row.remaining }}</span>
              </div>
              <div class="return-line-fields">
                <label class="field">
                  <span>本次归还</span>
                  <el-input-number v-model="row.return_qty" :min="0" :max="row.remaining" :step="1" step-strictly style="width: 100%" />
                </label>
                <label class="field">
                  <span>器材状况</span>
                  <el-select v-model="row.item_condition" style="width: 100%">
                    <el-option label="完好" :value="1" />
                    <el-option label="磨损" :value="2" />
                    <el-option label="损坏" :value="3" />
                  </el-select>
                </label>
              </div>
              <label class="field">
                <span>备注（选填）</span>
                <el-input v-model="row.remark" maxlength="255" placeholder="如：配件齐全 / 外壳轻微划痕" />
              </label>
              <p v-if="row.item_condition === 3" class="damage-hint">选择「损坏」会核减该器材总库存，需线下处理赔偿</p>
            </div>
          </div>
          <div v-else class="empty-state"><p>该订单没有需要归还的器材</p></div>
          <p v-if="returnRows.length" class="return-hint">损坏器材会核减总库存，需线下处理赔偿</p>
        </template>
      </div>
      <template #footer>
        <div class="drawer-footer">
          <el-button :disabled="returnSubmitting" @click="returnVisible = false">取消</el-button>
          <el-button type="primary" :loading="returnSubmitting" :disabled="!returnRows.length || returnLoading" @click="submitReturn">确认归还</el-button>
        </div>
      </template>
    </el-drawer>
  </div>
</template>

<style scoped>
.head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.mine-tag {
  margin-left: 4px;
  vertical-align: 1px;
}

.scope-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 14px;
}

.scope-tab {
  height: 32px;
  padding: 0 12px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: #667085;
  font: inherit;
  font-size: 13px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.scope-tab:hover {
  background: #f4f6fa;
  color: #344054;
}

.scope-tab.active {
  background: #eaf0fb;
  color: #142b5d;
  font-weight: 600;
}

.tab-count {
  font-size: 12px;
  font-weight: 500;
  color: #98a2b3;
}

.scope-tab.active .tab-count {
  color: #40598c;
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

.empty-state .el-icon {
  color: #c0c8d6;
}

.empty-state p {
  margin: 6px 0 10px;
  font-size: 13px;
}

.order-list {
  min-height: 80px;
}

.order-card {
  padding: 16px;
  border: 1px solid var(--app-border);
  border-radius: 14px;
  background: #ffffff;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.order-card + .order-card {
  margin-top: 12px;
}

.order-card:hover {
  border-color: #d5ddeb;
  box-shadow: 0 2px 10px rgba(20, 43, 93, 0.05);
}

.order-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.order-who {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.avatar {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: #eaf0fb;
  color: #142b5d;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  font-weight: 600;
  flex-shrink: 0;
}

.who-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.35;
}

.who-text strong {
  font-size: 14px;
  color: #1f2937;
}

.who-text span {
  font-size: 12px;
  color: var(--app-muted);
}

.order-status {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 6px;
}

.order-items {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 12px;
}

.item-pill {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 999px;
  background: #f4f6fa;
  color: #344054;
  font-size: 13px;
  line-height: 1.5;
}

.item-pill em {
  font-style: normal;
  font-weight: 600;
  color: #142b5d;
}

.item-pill small {
  font-size: 11px;
  color: var(--app-muted);
}

.order-remark {
  margin: 8px 0 0;
  font-size: 12px;
  color: #667085;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.order-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
}

.order-due {
  font-size: 13px;
  color: #344054;
}

.muted {
  font-size: 12px;
  color: var(--app-muted);
}

.order-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.approve-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 12px;
  padding: 12px;
  border: 1px solid #e3ecfb;
  border-radius: 10px;
  background: #f6f9fe;
}

.approve-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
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
  border: 1px solid #dfe5ee;
  border-radius: 999px;
  background: #ffffff;
  color: #475467;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.quick-chip:hover {
  border-color: #b4c0d8;
  color: #142b5d;
}

.quick-chip.active {
  border-color: #142b5d;
  background: #142b5d;
  color: #ffffff;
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

.drawer-body {
  min-height: 120px;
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
  background: #f7f9fc;
}

.detail-grid span {
  font-size: 12px;
  color: var(--app-muted);
}

.detail-grid strong {
  font-size: 13px;
  font-weight: 600;
  color: #1f2937;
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
  color: #344054;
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
  border-bottom: 1px solid #f0f3f8;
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
  color: #1f2937;
}

.record-list li {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 0;
  border-bottom: 1px solid #f0f3f8;
}

.record-list li:last-child {
  border-bottom: 0;
}

.record-list li.voided .record-top strong,
.record-list li.voided .record-meta {
  color: #98a2b3;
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
  color: #1f2937;
}

.record-meta {
  font-size: 12px;
  color: var(--app-muted);
  overflow-wrap: anywhere;
}

.record-void {
  font-size: 12px;
  color: #b42318;
}

.return-info {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  margin-bottom: 12px;
  font-size: 13px;
  color: var(--app-muted);
}

.return-info strong {
  color: #1f2937;
  font-weight: 600;
}

.return-lines {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.return-line {
  padding: 12px;
  border: 1px solid var(--app-border);
  border-radius: 12px;
}

.return-line-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}

.return-line-head strong {
  font-size: 14px;
  color: #1f2937;
}

.return-line-fields {
  display: flex;
  gap: 10px;
  margin-bottom: 10px;
}

.field {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.field > span {
  font-size: 12px;
  color: var(--app-muted);
}

.damage-hint {
  margin: 8px 0 0;
  font-size: 12px;
  color: #b42318;
}

.return-hint {
  margin: 14px 0 0;
  font-size: 12px;
  color: var(--app-muted);
}

.drawer-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

@media (max-width: 768px) {
  .scope-tabs {
    flex-wrap: nowrap;
    overflow-x: auto;
    padding-bottom: 2px;
    scrollbar-width: none;
  }

  .scope-tabs::-webkit-scrollbar {
    display: none;
  }

  .scope-tab {
    flex-shrink: 0;
  }

  .order-card {
    padding: 12px;
  }

  .order-foot {
    align-items: flex-start;
  }

  .order-actions {
    width: 100%;
    justify-content: flex-end;
  }

  .approve-buttons {
    margin-left: 0;
    width: 100%;
    justify-content: flex-end;
  }

  .detail-grid {
    grid-template-columns: 1fr;
  }

  .return-line-fields {
    flex-direction: column;
  }
}
</style>
