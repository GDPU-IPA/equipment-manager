<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import {
  Collection,
  DocumentChecked,
  Monitor,
  Refresh,
  Setting,
  ShoppingCart,
  Tickets,
  User,
} from '@element-plus/icons-vue'
import { api, errorMessage, type ApiResponse, type PageData } from '../api'
import { formatDateValue } from '../date-range'
import { currentUser } from '../session'
import type { OrderCounts, OrderListData, OrderSummary } from '../order'

const EMPTY_COUNTS: OrderCounts = { all: 0, pending: 0, borrowed: 0, returned: 0, cancelled: 0, overdue: 0 }

const router = useRouter()
const equipmentTotal = ref(0)
const userTotal = ref(0)
const categoryTotal = ref(0)
const ownCounts = ref<OrderCounts>({ ...EMPTY_COUNTS })
const approvalCounts = ref<OrderCounts>({ ...EMPTY_COUNTS })
const loading = ref(false)
const error = ref('')
const monthlyLoading = ref(false)
const monthlyLoaded = ref(false)
const monthlyError = ref('')
const monthly = ref({
  submissions: 0,
  borrowQty: 0,
  topItems: [] as Array<{ item_id: number; name: string; qty: number }>,
})
const monthRange = ref({ start: '', end: '' })
const monthRangeLabel = computed(() =>
  monthRange.value.start ? `${monthRange.value.start} 至 ${monthRange.value.end}` : '')
const dueSoonCount = ref(0)
let dueSoonReq = 0

const isAdmin = computed(() => currentUser.value?.role === 'admin')
const visibleCounts = computed(() => isAdmin.value ? approvalCounts.value : ownCounts.value)
const pendingApprovals = computed(() => visibleCounts.value.pending)
const ownPending = computed(() => ownCounts.value.pending)

const stats = computed(() => {
  const hint = pendingApprovals.value > 0
    ? `待审批 ${pendingApprovals.value}`
    : visibleCounts.value.overdue > 0
      ? `已逾期 ${visibleCounts.value.overdue}`
      : dueSoonCount.value > 0
        ? `24 小时内到期 ${dueSoonCount.value}`
        : visibleCounts.value.borrowed > 0 ? `借出中 ${visibleCounts.value.borrowed}` : ''
  const list = [
    { key: 'equipment', label: '启用器材', value: equipmentTotal.value, icon: Monitor, hint: '' },
    { key: 'orders', label: '借用订单', value: visibleCounts.value.all, icon: Tickets, hint },
  ]
  if (isAdmin.value) list.push({ key: 'users', label: '用户数量', value: userTotal.value, icon: User, hint: '' })
  list.push({ key: 'category', label: '启用分类', value: categoryTotal.value, icon: Collection, hint: '' })
  return list
})

const banner = computed(() => {
  if (pendingApprovals.value > 0) {
    return isAdmin.value
      ? {
        title: `有 ${pendingApprovals.value} 条借用申请等待审批`,
        sub: '审批通过后立即扣减可用库存',
        action: '去处理',
        to: '/borrows',
      }
      : {
        title: `你有 ${pendingApprovals.value} 条借用申请等待审批`,
        sub: '管理员通过后即可领取器材',
        action: '查看进度',
        to: '/my-borrows',
      }
  }
  if (visibleCounts.value.overdue > 0) {
    return isAdmin.value
      ? {
        title: `有 ${visibleCounts.value.overdue} 条借用已逾期未还`,
        sub: '可在借用审批页「已逾期」中查看并跟进归还',
        action: '去查看',
        to: '/borrows',
      }
      : {
        title: `你有 ${visibleCounts.value.overdue} 条借用已逾期`,
        sub: '请尽快归还器材，或联系管理员处理',
        action: '去查看',
        to: '/my-borrows',
      }
  }
  if (dueSoonCount.value > 0) {
    return isAdmin.value
      ? {
        title: `有 ${dueSoonCount.value} 条借用将在 24 小时内到期`,
        sub: '请提醒成员按时归还',
        action: '去查看',
        to: '/borrows',
      }
      : {
        title: `你有 ${dueSoonCount.value} 条借用将在 24 小时内到期`,
        sub: '请按时归还器材',
        action: '去查看',
        to: '/my-borrows',
      }
  }
  return null
})

const quickLinks = computed(() => {
  const links = [
    { path: '/borrows/new', label: '借用器材', desc: '挑选器材加入清单后提交申请', icon: ShoppingCart, badge: '' },
    {
      path: '/my-borrows',
      label: '我的借用',
      desc: '查看自己提交的申请进度与应还时间',
      icon: Tickets,
      badge: ownPending.value > 0 ? `待审批 ${ownPending.value}` : '',
    },
    ...(isAdmin.value ? [
      {
        path: '/borrows',
        label: '借用审批',
        desc: '审批借用申请、登记归还并查看历史',
        icon: DocumentChecked,
        badge: pendingApprovals.value > 0 ? `待审批 ${pendingApprovals.value}` : '',
      },
      { path: '/item', label: '器材管理', desc: '调整库存、启用或停用器材', icon: Monitor, badge: '' },
      { path: '/categories', label: '器材分类', desc: '维护分类层级与启停', icon: Collection, badge: '' },
      { path: '/users', label: '人员管理', desc: '成员资料、启停与角色调整', icon: User, badge: '' },
    ] : []),
    { path: '/account', label: '账号信息', desc: '修改个人资料与登录密码', icon: Setting, badge: '' },
  ]
  return links
})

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
      .slice(0, 5)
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

function topPercent(qty: number) {
  const max = monthly.value.topItems[0]?.qty || 1
  return Math.max(8, Math.round((qty / max) * 100))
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
    const users = isAdmin.value
      ? api.get<ApiResponse<PageData<unknown>>>('/user', { params: { pageSize: 1 } })
      : null
    const approvals = isAdmin.value
      ? api.get<ApiResponse<{ counts: OrderCounts }>>('/borrows/orders', { params: { page: 1, pageSize: 1 } })
      : null
    const [equipmentSummary, ownOrders, categories, approvalResult, userResult] = await Promise.all([
      api.get<ApiResponse<{ total: number; disabled: number }>>('/equipments/summary'),
      api.get<ApiResponse<{ counts: OrderCounts }>>('/borrows/orders', { params: { mine: 1, page: 1, pageSize: 1 } }),
      api.get<ApiResponse<unknown[]>>('/categories'),
      approvals,
      users,
    ])
    equipmentTotal.value = Math.max(equipmentSummary.data.data.total - equipmentSummary.data.data.disabled, 0)
    ownCounts.value = ownOrders.data.data.counts
    approvalCounts.value = approvalResult ? approvalResult.data.data.counts : { ...EMPTY_COUNTS }
    categoryTotal.value = categories.data.data.length
    userTotal.value = userResult ? userResult.data.data.total : 0
    void loadMonthly()
    void loadDueSoon()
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
        <p>{{ isAdmin ? '查看器材与借用概况，快速进入常用管理功能' : '查看可借器材与你的借用进度' }}</p>
      </div>
      <el-button :loading="loading" @click="loadSummary()">
        <el-icon><Refresh /></el-icon>
        <span>刷新数据</span>
      </el-button>
    </div>

    <el-alert v-if="error" :title="error" type="error" show-icon class="message" />

    <div v-if="banner" class="todo-banner">
      <div class="todo-text">
        <strong>{{ banner.title }}</strong>
        <span>{{ banner.sub }}</span>
      </div>
      <el-button type="primary" @click="router.push(banner.to)">{{ banner.action }}</el-button>
    </div>

    <div class="stat-grid" :class="{ 'cols-3': stats.length === 3 }">
      <div v-for="stat in stats" :key="stat.key" class="stat-card">
        <div class="stat-icon"><el-icon :size="20"><component :is="stat.icon" /></el-icon></div>
        <div class="stat-info">
          <span>{{ stat.label }}</span>
          <strong>{{ stat.value }}</strong>
          <em v-if="stat.hint">{{ stat.hint }}</em>
        </div>
      </div>
    </div>

    <el-card shadow="never" class="monthly-card">
      <template #header>
        <div class="monthly-head">
          <strong>本月概览</strong>
          <span>{{ monthRangeLabel }} · {{ isAdmin ? '全部成员' : '仅统计我的订单' }}</span>
        </div>
      </template>
      <div v-if="monthlyError && !monthlyLoaded" class="monthly-empty">{{ monthlyError }}</div>
      <div v-else-if="monthlyLoading && !monthlyLoaded" class="monthly-empty">正在加载本月数据…</div>
      <template v-else>
        <div class="monthly-numbers">
          <div class="monthly-num">
            <span>本月申请</span>
            <strong>{{ monthly.submissions }}</strong><em>单</em>
          </div>
          <div class="monthly-num">
            <span>本月借用</span>
            <strong>{{ monthly.borrowQty }}</strong><em>件</em>
          </div>
        </div>
        <div v-if="monthly.topItems.length" class="top-list">
          <p class="top-title">热门器材 Top {{ monthly.topItems.length }}</p>
          <div v-for="(row, index) in monthly.topItems" :key="row.item_id" class="top-row">
            <span class="top-rank">{{ index + 1 }}</span>
            <span class="top-name" :title="row.name">{{ row.name }}</span>
            <div class="top-bar"><span :style="{ width: `${topPercent(row.qty)}%` }"></span></div>
            <span class="top-qty">{{ row.qty }} 件</span>
          </div>
        </div>
        <div v-else class="monthly-empty">本月还没有已通过的借用记录</div>
        <p v-if="monthlyLoaded && monthlyError" class="monthly-empty">{{ monthlyError }}</p>
      </template>
    </el-card>

    <el-card shadow="never">
      <template #header><strong>快捷入口</strong></template>
      <div class="quick-grid">
        <button v-for="link in quickLinks" :key="link.path" type="button" class="quick-tile" @click="router.push(link.path)">
          <span class="quick-icon"><el-icon :size="19"><component :is="link.icon" /></el-icon></span>
          <span class="quick-text">
            <strong>{{ link.label }}<em v-if="link.badge">{{ link.badge }}</em></strong>
            <span>{{ link.desc }}</span>
          </span>
        </button>
      </div>
    </el-card>
  </div>
</template>

<style scoped>
.todo-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 16px;
  padding: 14px 16px;
  border: 1px solid var(--app-primary-border-soft);
  border-radius: 14px;
  background: var(--app-surface-tint);
}

.todo-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.todo-text strong {
  font-size: 14px;
  color: var(--app-primary);
}

.todo-text span {
  font-size: 12px;
  color: var(--app-text-muted);
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 16px;
}

.stat-grid.cols-3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.stat-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--app-border);
  border-radius: 14px;
  background: var(--app-surface);
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04);
}

.stat-icon {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  background: var(--app-primary-soft);
  color: var(--app-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.stat-info {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.stat-info span {
  font-size: 12px;
  color: var(--app-muted);
}

.stat-info strong {
  font-size: 24px;
  font-weight: 600;
  line-height: 1.25;
  color: var(--app-text-strong);
}

.stat-info em {
  font-style: normal;
  font-size: 11px;
  color: var(--app-warning-text);
}

.monthly-card {
  margin-bottom: 16px;
}

.monthly-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.monthly-head span {
  font-size: 12px;
  color: var(--app-muted);
}

.monthly-numbers {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 14px;
}

.monthly-num {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  padding: 10px 14px;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: var(--app-surface-soft);
}

.monthly-num span {
  margin-right: 6px;
  font-size: 12px;
  color: var(--app-muted);
}

.monthly-num strong {
  font-size: 22px;
  font-weight: 600;
  color: var(--app-text-strong);
}

.monthly-num em {
  font-style: normal;
  font-size: 12px;
  color: var(--app-muted);
}

.top-title {
  margin: 0 0 8px;
  font-size: 13px;
  color: var(--app-text-secondary);
}

.top-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 5px 0;
  font-size: 13px;
}

.top-rank {
  width: 18px;
  text-align: center;
  font-size: 12px;
  font-weight: 600;
  color: var(--app-text-muted);
  flex-shrink: 0;
}

.top-name {
  width: 180px;
  flex-shrink: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--app-text);
}

.top-bar {
  flex: 1;
  height: 8px;
  border-radius: 999px;
  background: var(--app-surface-muted);
  overflow: hidden;
}

.top-bar span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--app-primary-fill);
}

.top-qty {
  width: 52px;
  flex-shrink: 0;
  text-align: right;
  font-size: 12px;
  color: var(--app-text-tertiary);
}

.monthly-empty {
  font-size: 13px;
  color: var(--app-muted);
  padding: 6px 0;
}

.quick-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 10px;
}

.quick-tile {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: var(--app-surface);
  text-align: left;
  font: inherit;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.quick-tile:hover {
  border-color: var(--app-primary-border);
  background: var(--app-surface-soft);
}

.quick-icon {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: var(--app-surface-muted);
  color: var(--app-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.quick-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.quick-text strong {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  color: var(--app-text);
}

.quick-text strong em {
  font-style: normal;
  font-size: 11px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--app-warning-soft);
  color: var(--app-warning-text);
}

.quick-text span {
  font-size: 12px;
  color: var(--app-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 1100px) {
  .stat-grid,
  .stat-grid.cols-3 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 768px) {
  .stat-grid {
    gap: 10px;
    margin-bottom: 12px;
  }

  .stat-card {
    padding: 12px;
    gap: 9px;
  }

  .stat-icon {
    width: 36px;
    height: 36px;
    border-radius: 10px;
  }

  .stat-info strong {
    font-size: 21px;
  }

  .quick-grid {
    grid-template-columns: 1fr;
  }

  .top-name {
    width: 110px;
  }
}
</style>
