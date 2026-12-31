<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import {
  ArrowRight,
  CircleCheck,
  Clock,
  DocumentChecked,
  Refresh,
  Tickets,
  Warning,
} from '@element-plus/icons-vue'
import { api, errorMessage, type ApiResponse, type PageData } from '../api'
import { formatDateValue } from '../date-range'
import { formatShort, overdueText, type OrderCounts, type OrderListData, type OrderSummary } from '../order'
import { currentUser } from '../session'

interface TrendDay {
  date: string
  submitted: number
  returned: number
}

const EMPTY_COUNTS: OrderCounts = { all: 0, pending: 0, borrowed: 0, returned: 0, cancelled: 0, overdue: 0 }
const TREND_DAYS = 7

const router = useRouter()
const equipmentTotal = ref(0)
const userTotal = ref(0)
const categoryTotal = ref(0)
const ownCounts = ref<OrderCounts>({ ...EMPTY_COUNTS })
const approvalCounts = ref<OrderCounts>({ ...EMPTY_COUNTS })
const overduePreview = ref<OrderSummary[]>([])
const loaded = ref(false)
const loading = ref(false)
const error = ref('')
const dueSoonCount = ref(0)
const trend = ref<TrendDay[]>([])
const trendLoading = ref(false)
const trendFailed = ref(false)
const monthlyLoading = ref(false)
const monthlyLoaded = ref(false)
const monthlyError = ref('')
const monthly = ref({
  submissions: 0,
  borrowQty: 0,
  topItems: [] as Array<{ item_id: number; name: string; qty: number }>,
})
const monthRange = ref({ start: '', end: '' })
const todayText = ref(formatToday())
let dueSoonReq = 0
let trendReq = 0

function formatToday() {
  return new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date())
}

const isAdmin = computed(() => currentUser.value?.role === 'admin')
const visibleCounts = computed(() => isAdmin.value ? approvalCounts.value : ownCounts.value)
const scopeBase = computed(() => isAdmin.value ? '/borrows' : '/my-borrows')
const overdueTo = computed(() => `${scopeBase.value}?scope=overdue`)
const monthRangeLabel = computed(() => (
  monthRange.value.start ? `${monthRange.value.start} 至 ${monthRange.value.end}` : ''
))
const topItemsText = computed(() => monthly.value.topItems.map(item => `${item.name} ${item.qty} 件`).join('、'))

// 页头下的概况行：日期 + 静态概况，替代原来占一整排的静态统计卡
const overviewLine = computed(() => {
  const parts = [todayText.value]
  if (loaded.value) {
    parts.push(`启用器材 ${equipmentTotal.value}`, `启用分类 ${categoryTotal.value}`)
    if (isAdmin.value) parts.push(`成员 ${userTotal.value}`)
  }
  return parts.join(' · ')
})

// 可行动的待办：整卡可点击，直达对应队列（管理员去借用审批，普通用户去我的借用）
const todos = computed(() => {
  const counts = visibleCounts.value
  const mine = !isAdmin.value
  return [
    {
      key: 'pending',
      label: '待审批',
      value: counts.pending,
      icon: DocumentChecked,
      tone: 'primary',
      note: counts.pending > 0 ? (mine ? '等待管理员审批' : '等待处理的申请') : '没有待审批的申请',
      to: `${scopeBase.value}?scope=pending`,
      action: mine ? '查看进度' : '去审批',
    },
    {
      key: 'overdue',
      label: '已逾期',
      value: counts.overdue,
      icon: Warning,
      tone: 'danger',
      note: counts.overdue > 0 ? '逾期未还，及时跟进' : '没有逾期未还的订单',
      to: `${scopeBase.value}?scope=overdue`,
      action: '去查看',
    },
    {
      key: 'dueSoon',
      label: '24 小时内到期',
      value: dueSoonCount.value,
      icon: Clock,
      tone: 'warning',
      note: dueSoonCount.value > 0 ? '即将到期，可提醒归还' : '近 24 小时无到期',
      to: `${scopeBase.value}?scope=borrowed`,
      action: '去查看',
    },
    {
      key: 'borrowed',
      label: '借出中',
      value: counts.borrowed,
      icon: Tickets,
      tone: 'neutral',
      note: counts.borrowed > 0 ? '借用中或部分归还' : '当前没有借出中的订单',
      to: `${scopeBase.value}?scope=borrowed`,
      action: '去查看',
    },
  ]
})

const trendTotals = computed(() => trend.value.reduce((sum, day) => ({
  submitted: sum.submitted + day.submitted,
  returned: sum.returned + day.returned,
}), { submitted: 0, returned: 0 }))
const trendMax = computed(() => Math.max(1, ...trend.value.map(day => Math.max(day.submitted, day.returned))))
const trendEmpty = computed(() => (
  !trendLoading.value && !trendFailed.value
  && trendTotals.value.submitted === 0 && trendTotals.value.returned === 0
))

function barHeight(value: number) {
  if (value <= 0) return '0%'
  return `${Math.max(10, Math.round((value / trendMax.value) * 100))}%`
}

function dayLabel(date: string, index: number) {
  if (index === trend.value.length - 1) return '今天'
  return date.slice(5).replace('-', '/')
}

function overdueItems(order: OrderSummary) {
  return order.items.map(line => `${line.item_name} ×${line.borrow_qty}`).join('、')
}

function overdueTitle(order: OrderSummary) {
  const parts: string[] = []
  if (isAdmin.value) parts.push(`${order.user_name}（${order.username}）`)
  parts.push(overdueItems(order))
  parts.push(order.due_date ? `应还 ${formatShort(order.due_date)}` : '未设置应还时间')
  if (order.remark) parts.push(`备注：${order.remark}`)
  return parts.join(' · ')
}

async function loadTrend() {
  const req = ++trendReq
  trendLoading.value = true
  trendFailed.value = false
  try {
    const { data } = await api.get<ApiResponse<{ days: number; list: TrendDay[] }>>('/borrows/trend', {
      params: { days: TREND_DAYS },
    })
    if (req !== trendReq) return
    trend.value = data.data.list
  } catch {
    if (req !== trendReq) return
    trendFailed.value = true
    trend.value = []
  } finally {
    if (req === trendReq) trendLoading.value = false
  }
}

async function loadMonthly() {
  monthlyLoading.value = true
  monthlyError.value = ''
  try {
    const today = new Date()
    const start = new Date(today.getFullYear(), today.getMonth(), 1)
    monthRange.value = { start: formatDateValue(start), end: formatDateValue(today) }
    const orders: OrderSummary[] = []
    let expected = 0
    let page = 1
    while (true) {
      const { data } = await api.get<ApiResponse<OrderListData>>('/borrows/orders', {
        params: {
          page,
          pageSize: 50,
          scope: 'all',
          start: monthRange.value.start,
          end: monthRange.value.end,
          ...(isAdmin.value ? {} : { mine: '1' }),
        },
      })
      const result = data.data
      expected = result.total
      orders.push(...result.list)
      if (orders.length >= result.total || result.list.length === 0 || page >= 200) break
      page += 1
    }
    const active = orders.filter(order => order.status !== 4)
    const approved = active.filter(order => order.status === 1 || order.status === 2 || order.status === 3)
    const totals = new Map<number, { item_id: number; name: string; qty: number }>()
    let borrowQty = 0
    for (const order of approved) {
      for (const line of order.items) {
        borrowQty += line.borrow_qty
        const current = totals.get(line.item_id)
        if (current) current.qty += line.borrow_qty
        else totals.set(line.item_id, { item_id: line.item_id, name: line.item_name, qty: line.borrow_qty })
      }
    }
    const topItems = [...totals.values()]
      .sort((a, b) => b.qty - a.qty || a.item_id - b.item_id)
      .slice(0, 3)
    monthly.value = { submissions: active.length, borrowQty, topItems }
    monthlyLoaded.value = true
    if (orders.length < expected) monthlyError.value = '本月订单较多，仅统计了前 10000 条'
  } catch (reason) {
    monthlyError.value = '本月概览暂时无法加载，请稍后刷新重试'
    monthlyLoaded.value = false
    void reason
  } finally {
    monthlyLoading.value = false
  }
}

async function loadDueSoon() {
  const req = ++dueSoonReq
  try {
    const orders: OrderSummary[] = []
    let fetched = 0
    let page = 1
    while (true) {
      const { data } = await api.get<ApiResponse<OrderListData>>('/borrows/orders', {
        params: { scope: 'borrowed', page, pageSize: 50, ...(isAdmin.value ? {} : { mine: '1' }) },
      })
      if (req !== dueSoonReq) return
      const result = data.data
      fetched += result.list.length
      orders.push(...result.list)
      if (fetched >= result.total || result.list.length === 0 || page >= 200) break
      page += 1
    }
    const now = Date.now()
    dueSoonCount.value = orders.filter(order => {
      if (order.status !== 1 && order.status !== 2) return false
      if (!order.due_date) return false
      const due = new Date(order.due_date).getTime()
      return Number.isFinite(due) && due > now && due - now <= 24 * 60 * 60 * 1000
    }).length
  } catch {
    if (req === dueSoonReq) dueSoonCount.value = 0
  }
}

async function loadSummary(silent = false) {
  if (!silent) loading.value = true
  error.value = ''
  try {
    const [equipmentSummary, ordersResult, categories, userResult] = await Promise.all([
      api.get<ApiResponse<{ total: number; disabled: number }>>('/equipments/summary'),
      api.get<ApiResponse<OrderListData>>('/borrows/orders', {
        params: { page: 1, pageSize: 5, scope: 'overdue', ...(isAdmin.value ? {} : { mine: 1 }) },
      }),
      api.get<ApiResponse<unknown[]>>('/categories'),
      isAdmin.value
        ? api.get<ApiResponse<PageData<unknown>>>('/user', { params: { pageSize: 1 } })
        : Promise.resolve(null),
    ])
    equipmentTotal.value = Math.max(equipmentSummary.data.data.total - equipmentSummary.data.data.disabled, 0)
    categoryTotal.value = categories.data.data.length
    userTotal.value = userResult ? userResult.data.data.total : 0
    const orders = ordersResult.data.data
    overduePreview.value = orders.list
    if (isAdmin.value) approvalCounts.value = orders.counts
    else ownCounts.value = orders.counts
    todayText.value = formatToday()
    loaded.value = true
    void loadMonthly()
    void loadDueSoon()
    void loadTrend()
  } catch (reason) {
    if (!silent) error.value = errorMessage(reason)
    else ElMessage.error(errorMessage(reason))
  } finally {
    if (!silent) loading.value = false
  }
}

onMounted(() => loadSummary())
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>工作台</h1>
        <p class="overview-line">{{ overviewLine }}</p>
      </div>
      <el-button :loading="loading" @click="loadSummary()">
        <el-icon><Refresh /></el-icon>
        <span>刷新数据</span>
      </el-button>
    </div>

    <el-alert v-if="error" :title="error" type="error" show-icon class="message" />

    <!-- 待办卡：整卡可点击，直接进入对应队列 -->
    <div class="todo-grid">
      <button v-for="todo in todos" :key="todo.key" type="button" class="todo-card"
        :class="[`tone-${todo.tone}`, { 'has-items': todo.value > 0 }]"
        :aria-label="`${todo.label} ${todo.value}，${todo.action}`" @click="router.push(todo.to)">
        <span class="todo-icon"><el-icon :size="19"><component :is="todo.icon" /></el-icon></span>
        <span class="todo-body">
          <span class="todo-label">{{ todo.label }}</span>
          <strong class="todo-value">{{ todo.value }}</strong>
          <span class="todo-note">{{ todo.note }}</span>
        </span>
        <span class="todo-go" aria-hidden="true"><el-icon><ArrowRight /></el-icon></span>
      </button>
    </div>

    <div class="main-grid">
      <section class="panel">
        <header class="panel-head">
          <div class="panel-title">
            <strong>逾期未还</strong>
            <span v-if="visibleCounts.overdue > 0" class="count-badge">{{ visibleCounts.overdue }}</span>
            <span class="panel-sub">{{ isAdmin ? '全部成员' : '仅我的订单' }}</span>
          </div>
          <button type="button" class="panel-link" @click="router.push(overdueTo)">
            查看全部<el-icon><ArrowRight /></el-icon>
          </button>
        </header>
        <div v-if="!overduePreview.length" class="panel-empty">
          <el-icon v-if="loaded" class="ok"><CircleCheck /></el-icon>
          <span>{{ loaded ? '当前没有逾期未还的订单' : '正在加载…' }}</span>
        </div>
        <ul v-else class="overdue-list">
          <li v-for="order in overduePreview" :key="order.id" class="overdue-row" :title="overdueTitle(order)">
            <span class="overdue-who">
              <strong v-if="isAdmin">{{ order.user_name }}</strong>
              <span class="overdue-items">{{ overdueItems(order) }}</span>
            </span>
            <span class="overdue-late">{{ overdueText(order.due_date) }}</span>
          </li>
        </ul>
      </section>

      <section class="panel">
        <header class="panel-head">
          <div class="panel-title">
            <strong>近 7 天借还趋势</strong>
            <span class="panel-sub">{{ isAdmin ? '全部成员' : '仅我的订单' }}</span>
          </div>
          <span v-if="!trendEmpty && !trendFailed && trend.length" class="trend-total">
            申请 {{ trendTotals.submitted }} · 归还 {{ trendTotals.returned }}
          </span>
        </header>
        <div v-if="trendLoading && !trend.length" class="panel-empty">正在统计…</div>
        <div v-else-if="trendFailed && !trend.length" class="panel-empty">趋势暂时无法加载，请稍后刷新</div>
        <div v-else-if="trendEmpty" class="panel-empty">近 7 天还没有申请或归还记录</div>
        <template v-else>
          <div class="trend-chart" role="img"
            :aria-label="`近 7 天申请 ${trendTotals.submitted} 单，归还 ${trendTotals.returned} 件`">
            <div v-for="(day, index) in trend" :key="day.date" class="trend-col"
              :title="`${day.date}：申请 ${day.submitted} 单 · 归还 ${day.returned} 件`">
              <div class="trend-bars">
                <span class="trend-bar is-submit" :style="{ height: barHeight(day.submitted) }"></span>
                <span class="trend-bar is-return" :style="{ height: barHeight(day.returned) }"></span>
              </div>
              <span class="trend-day" :class="{ today: index === trend.length - 1 }">{{ dayLabel(day.date, index) }}</span>
            </div>
          </div>
          <div class="trend-legend">
            <span><i class="dot is-submit"></i>申请（单）</span>
            <span><i class="dot is-return"></i>归还（件）</span>
          </div>
        </template>
      </section>
    </div>

    <div class="month-line">
      <strong>本月概览</strong>
      <span v-if="monthRangeLabel" class="month-range">{{ monthRangeLabel }}</span>
      <template v-if="monthlyLoaded">
        <span>申请 <b>{{ monthly.submissions }}</b> 单</span>
        <span>借出 <b>{{ monthly.borrowQty }}</b> 件</span>
        <span v-if="monthly.topItems.length" class="month-top">热门：{{ topItemsText }}</span>
        <span v-if="monthlyError" class="month-warn">{{ monthlyError }}</span>
      </template>
      <span v-else-if="monthlyError" class="month-warn">{{ monthlyError }}</span>
      <span v-else-if="monthlyLoading" class="month-loading">正在统计…</span>
    </div>
  </div>
</template>

<style scoped>
.overview-line {
  font-size: 12.5px;
  color: var(--app-muted);
  font-variant-numeric: tabular-nums;
}

.todo-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 14px;
}

.todo-card {
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--app-border);
  border-radius: 14px;
  background: var(--app-surface);
  box-shadow: var(--app-shadow-xs);
  text-align: left;
  font: inherit;
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.todo-card:hover {
  border-color: var(--app-primary-border);
  box-shadow: var(--app-shadow-md);
}

.todo-card:focus-visible {
  outline: 2px solid var(--app-primary-border);
  outline-offset: 2px;
}

.todo-icon {
  width: 40px;
  height: 40px;
  border-radius: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  background: var(--app-surface-muted);
  color: var(--app-text-muted);
}

.todo-body {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.todo-label {
  font-size: 12px;
  color: var(--app-muted);
}

.todo-value {
  font-size: 24px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--app-muted);
  font-variant-numeric: tabular-nums;
}

.todo-note {
  font-size: 11.5px;
  color: var(--app-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.todo-go {
  display: inline-flex;
  color: var(--app-text-faint);
  transition: transform 0.15s ease, color 0.15s ease;
}

.todo-card:hover .todo-go {
  color: var(--app-primary);
  transform: translateX(2px);
}

/* 有数字时按状态着色；为 0 时保持弱化的灰态 */
.todo-card.has-items .todo-value {
  color: var(--app-text-strong);
}

.todo-card.tone-primary.has-items {
  border-color: var(--app-primary-border-soft);
}

.todo-card.tone-primary.has-items .todo-icon {
  background: var(--app-primary-soft);
  color: var(--app-primary);
}

.todo-card.tone-primary.has-items .todo-value {
  color: var(--app-primary);
}

.todo-card.tone-danger.has-items {
  border-color: var(--app-danger-border);
}

.todo-card.tone-danger.has-items .todo-icon {
  background: var(--app-danger-soft);
  color: var(--app-danger-text);
}

.todo-card.tone-danger.has-items .todo-value {
  color: var(--app-danger-text);
}

.todo-card.tone-warning.has-items .todo-icon {
  background: var(--app-warning-soft);
  color: var(--app-warning-text);
}

.todo-card.tone-warning.has-items .todo-value {
  color: var(--app-warning-text);
}

.todo-card.tone-neutral.has-items .todo-icon {
  background: var(--app-primary-soft);
  color: var(--app-primary);
}

.main-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
  gap: 12px;
  margin-bottom: 14px;
  align-items: start;
}

.panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 14px 16px;
  border: 1px solid var(--app-border);
  border-radius: 14px;
  background: var(--app-surface);
  box-shadow: var(--app-shadow-xs);
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 24px;
  margin-bottom: 10px;
}

.panel-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.panel-title strong {
  font-size: 14px;
  color: var(--app-text-strong);
}

.panel-sub {
  font-size: 12px;
  color: var(--app-muted);
}

.count-badge {
  min-width: 18px;
  height: 18px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--app-danger-soft);
  color: var(--app-danger-text);
  font-size: 11px;
  font-weight: 600;
  line-height: 18px;
  text-align: center;
}

.panel-link {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  padding: 4px 6px;
  margin-right: -6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--app-primary);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
}

.panel-link:hover {
  background: var(--app-primary-soft);
}

.panel-link .el-icon {
  font-size: 12px;
}

.panel-empty {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 12px 0 8px;
  font-size: 13px;
  color: var(--app-text-muted);
}

.panel-empty .ok {
  font-size: 16px;
  color: var(--app-success-text);
}

.overdue-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.overdue-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 0;
  border-top: 1px solid var(--app-divider);
  font-size: 13px;
}

.overdue-row:first-child {
  border-top: 0;
  padding-top: 2px;
}

.overdue-who {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.overdue-who strong {
  flex-shrink: 0;
  font-weight: 600;
  color: var(--app-text-strong);
  white-space: nowrap;
}

.overdue-items {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--app-text-secondary);
}

.overdue-late {
  flex-shrink: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--app-danger-text);
  white-space: nowrap;
}

.trend-total {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--app-text-muted);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.trend-chart {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  height: 108px;
  padding-top: 4px;
}

.trend-col {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  height: 100%;
  min-width: 0;
}

.trend-bars {
  flex: 1;
  width: 100%;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: 3px;
  border-bottom: 1px solid var(--app-divider);
}

.trend-bar {
  width: 10px;
  max-width: 30%;
  border-radius: 3px 3px 0 0;
  transition: height 0.2s ease;
}

.trend-bar.is-submit {
  background: var(--app-primary-fill);
}

.trend-bar.is-return {
  background: var(--app-success);
}

.trend-day {
  font-size: 11px;
  color: var(--app-muted);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.trend-day.today {
  color: var(--app-primary);
  font-weight: 600;
}

.trend-legend {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-top: 8px;
  font-size: 12px;
  color: var(--app-text-muted);
}

.trend-legend .dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 4px;
  border-radius: 2px;
}

.dot.is-submit {
  background: var(--app-primary-fill);
}

.dot.is-return {
  background: var(--app-success);
}

.month-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 12px;
  padding: 10px 14px;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: var(--app-surface-soft);
  font-size: 13px;
  color: var(--app-text-secondary);
}

.month-line strong {
  font-size: 13px;
  color: var(--app-text-strong);
}

.month-range {
  font-size: 12px;
  color: var(--app-muted);
  font-variant-numeric: tabular-nums;
}

.month-line b {
  font-weight: 600;
  color: var(--app-text-strong);
  font-variant-numeric: tabular-nums;
}

.month-top {
  flex: 1 1 220px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.month-loading {
  color: var(--app-muted);
}

.month-warn {
  font-size: 12px;
  color: var(--app-warning-text);
}

@media (max-width: 1100px) {
  .todo-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .main-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 768px) {
  .todo-grid {
    gap: 8px;
    margin-bottom: 12px;
  }

  .todo-card {
    grid-template-columns: auto 1fr;
    gap: 8px;
    padding: 10px;
    border-radius: 12px;
  }

  .todo-icon {
    width: 34px;
    height: 34px;
    border-radius: 10px;
  }

  .todo-value {
    font-size: 21px;
  }

  .todo-go {
    display: none;
  }

  .main-grid {
    gap: 10px;
    margin-bottom: 12px;
  }

  .panel {
    padding: 12px;
  }

  .trend-chart {
    height: 92px;
    gap: 2px;
  }

  .month-line {
    padding: 10px 12px;
    font-size: 12.5px;
  }

  .month-top {
    flex-basis: 100%;
  }
}
</style>
