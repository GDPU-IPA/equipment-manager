<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Refresh, Tickets } from '@element-plus/icons-vue'
import { api, errorMessage, type ApiResponse } from '../api'
import {
  dueAfterDays,
  disablePastDate,
  QUICK_DUES,
  type OrderCounts,
  type OrderListData,
  type OrderSummary,
  type Scope,
} from '../order'
import OrderCard from './OrderCard.vue'
import OrderDetailDrawer from './OrderDetailDrawer.vue'
import OrderTabs from './OrderTabs.vue'
import ReturnDrawer from './ReturnDrawer.vue'

const router = useRouter()
const scope = ref<Scope>('all')
const scopeChosen = ref(false)
const counts = ref<OrderCounts>({ all: 0, pending: 0, borrowed: 0, returned: 0, cancelled: 0 })
const orders = ref<OrderSummary[]>([])
const page = ref(1)
const pageSize = ref(10)
const total = ref(0)
const loading = ref(false)
const error = ref('')

const EMPTY_TEXT: Record<Scope, string> = {
  all: '还没有成员提交借用申请',
  pending: '没有等待审批的申请',
  borrowed: '当前没有借出中的订单',
  returned: '还没有已结清的订单',
  cancelled: '没有已取消的订单',
}

let ordersReq = 0
async function loadOrders(silent = false, allowFallback = true) {
  const req = ++ordersReq
  if (!silent) loading.value = true
  if (!silent) error.value = ''
  try {
    const { data } = await api.get<ApiResponse<OrderListData>>('/borrows/orders', {
      params: {
        page: page.value,
        pageSize: pageSize.value,
        scope: scopeChosen.value ? scope.value : undefined,
      },
    })
    if (req !== ordersReq) return
    const result = data.data
    if (!result.list.length && result.total > 0 && page.value > 1) {
      page.value = Math.ceil(result.total / pageSize.value)
      return loadOrders(silent)
    }
    if (silent && allowFallback && scopeChosen.value && result.total === 0 && result.counts.all > 0) {
      scopeChosen.value = false
      page.value = 1
      return loadOrders(silent, false)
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
  const due = new Date(approveDue.value.replace(' ', 'T'))
  if (Number.isNaN(due.getTime())) {
    ElMessage.warning('请选择有效的应还时间')
    return
  }
  approving.value = true
  try {
    await api.patch(`/borrows/${order.id}/approve`, { due_date: due.toISOString() })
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
  try {
    await ElMessageBox.confirm(`确定取消订单 #${order.id}（${order.user_name}）吗？`, '取消订单', {
      confirmButtonText: '取消订单',
      cancelButtonText: '再想想',
      type: 'warning',
    })
  } catch {
    return
  }
  cancellingId.value = order.id
  try {
    await api.patch(`/borrows/${order.id}/cancel`)
    ElMessage.success('订单已取消')
    if (approveId.value === order.id) approveId.value = null
    lockScope()
    await loadOrders(true)
  } catch (reason) {
    ElMessage.error(errorMessage(reason))
  } finally {
    cancellingId.value = null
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
        <el-button :loading="loading" @click="loadOrders()">
          <el-icon><Refresh /></el-icon>
          <span>刷新</span>
        </el-button>
      </div>
    </div>

    <el-card shadow="never">
      <OrderTabs :scope="scope" :counts="counts" @select="selectScope" />

      <el-alert v-if="error" :title="error" type="error" show-icon class="message" />

      <div v-if="loading && !orders.length" class="skeleton-wrap">
        <el-skeleton :rows="5" animated />
      </div>
      <div v-else-if="!orders.length" class="empty-state">
        <p>{{ EMPTY_TEXT[scope] }}</p>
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
              <el-button size="small" :loading="cancellingId === order.id" @click="cancelOrder(order)">取消订单</el-button>
              <el-button size="small" type="primary" @click="toggleApprove(order)">{{ approveId === order.id ? '收起' : '通过' }}</el-button>
            </template>
            <el-button v-else-if="order.status === 1 || order.status === 2" size="small" type="primary"
              @click="openReturn(order)">登记归还</el-button>
            <el-button size="small" link type="primary" @click="openDetail(order)">详情</el-button>
          </template>
          <template #extra>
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

@media (max-width: 768px) {
  .approve-buttons {
    margin-left: 0;
    width: 100%;
    justify-content: flex-end;
  }
}
</style>
