<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Refresh, ShoppingCart, Tickets } from '@element-plus/icons-vue'
import { api, type ApiResponse } from '../api'
import { saveBorrowDraft } from '../borrow-draft'
import type { OrderSummary, Scope } from '../order'
import { useOrderList } from '../order-list'
import { currentUser } from '../session'
import DateRangeFilter from './DateRangeFilter.vue'
import KeywordFilter from './KeywordFilter.vue'
import OrderCard from './OrderCard.vue'
import OrderDetailDrawer from './OrderDetailDrawer.vue'
import OrderTabs from './OrderTabs.vue'

interface EquipmentDetail {
  id: number
  name: string
  status: number
  available_stock: number
}

const router = useRouter()
const {
  scope, dateRange, keyword, counts, orders, page, pageSize, total, loading, error, cancellingId,
  loadOrders, selectScope, handleSizeChange, cancelOrder,
} = useOrderList({ mine: true, isBusy: () => detailVisible.value })

const EMPTY_TEXT: Record<Scope, string> = {
  all: '还没有提交过借用申请',
  pending: '没有等待审批的申请',
  borrowed: '当前没有借出中的订单',
  overdue: '当前没有逾期未还的借用',
  returned: '还没有已结清的订单',
  cancelled: '没有已取消的申请',
}

function withdrawOrder(order: OrderSummary) {
  void cancelOrder(order, {
    title: '撤回申请',
    message: `确定撤回订单 #${order.id} 的借用申请吗？`,
    confirmText: '撤回申请',
    successText: '申请已撤回',
  })
}

const reborrowingId = ref<number | null>(null)
async function reborrow(order: OrderSummary) {
  if (reborrowingId.value !== null) return
  const userId = currentUser.value?.id
  if (!userId) return
  reborrowingId.value = order.id
  try {
    const results = await Promise.all(order.items.map(async line => {
      try {
        const { data } = await api.get<ApiResponse<EquipmentDetail>>(`/equipments/${line.item_id}`)
        return { line, item: data.data }
      } catch {
        return { line, item: null }
      }
    }))
    const items: Array<{ item_id: number; name: string; available_stock: number; borrow_qty: number }> = []
    let skipped = 0
    for (const { line, item } of results) {
      const qty = Math.min(line.borrow_qty, item?.available_stock ?? 0)
      if (!item || item.status !== 1 || qty <= 0) {
        skipped += 1
        continue
      }
      items.push({ item_id: item.id, name: item.name, available_stock: item.available_stock, borrow_qty: qty })
    }
    if (!items.length) {
      ElMessage.warning('原订单中的器材当前都不可借，无法生成借用清单')
      return
    }
    saveBorrowDraft(userId, { items, remark: order.remark || '' })
    if (skipped > 0) ElMessage.info(`已带入 ${items.length} 种器材，跳过 ${skipped} 种暂不可借的器材`)
    await router.push('/borrows/new')
  } finally {
    reborrowingId.value = null
  }
}

const detailVisible = ref(false)
const detailOrderId = ref<number | null>(null)
function openDetail(order: OrderSummary) {
  detailOrderId.value = order.id
  detailVisible.value = true
}

onMounted(() => loadOrders())
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>我的借用</h1>
        <p>查看自己提交的借用申请、审批进度和归还情况</p>
      </div>
      <div class="head-actions">
        <el-button type="primary" @click="router.push('/borrows/new')">
          <el-icon><ShoppingCart /></el-icon>
          <span>借用器材</span>
        </el-button>
        <el-button :loading="loading" @click="loadOrders()">
          <el-icon><Refresh /></el-icon>
          <span>刷新</span>
        </el-button>
      </div>
    </div>

    <el-card shadow="never">
      <OrderTabs :scope="scope" :counts="counts" @select="selectScope" />
      <DateRangeFilter v-model="dateRange" />
      <KeywordFilter v-model="keyword" />

      <el-alert v-if="error" :title="error" type="error" show-icon class="message" />

      <div v-if="loading && !orders.length" class="skeleton-wrap">
        <el-skeleton :rows="5" animated />
      </div>
      <div v-else-if="!orders.length" class="empty-state">
        <el-icon :size="34"><Tickets /></el-icon>
        <p>{{ keyword.trim() ? '没有符合条件的订单' : EMPTY_TEXT[scope] }}</p>
        <el-button v-if="!keyword.trim() && scope === 'all'" type="primary" size="small" @click="router.push('/borrows/new')">去借用器材</el-button>
        <el-button v-else-if="scope === 'pending' && counts.borrowed > 0" size="small" @click="selectScope('borrowed')">
          查看借出中的 {{ counts.borrowed }} 条
        </el-button>
        <el-button v-else-if="scope === 'borrowed' && counts.pending > 0" size="small" @click="selectScope('pending')">
          查看待审批的 {{ counts.pending }} 条
        </el-button>
      </div>
      <div v-else v-loading="loading" class="order-list">
        <OrderCard v-for="order in orders" :key="order.id" :order="order">
          <template #actions>
            <el-button v-if="order.status === 0" size="small" :loading="cancellingId === order.id"
              @click="withdrawOrder(order)">撤回申请</el-button>
            <el-button v-if="order.status === 3 || order.status === 4" size="small"
              :loading="reborrowingId === order.id" :disabled="reborrowingId !== null && reborrowingId !== order.id"
              @click="reborrow(order)">再借一单</el-button>
            <el-button size="small" link type="primary" @click="openDetail(order)">详情</el-button>
          </template>
        </OrderCard>
      </div>

      <div class="table-footer">
        <el-pagination v-model:current-page="page" v-model:page-size="pageSize" :total="total"
          :page-sizes="[10, 20, 50]" layout="total, sizes, prev, pager, next" background size="small"
          @current-change="() => loadOrders()" @size-change="handleSizeChange" />
      </div>
    </el-card>

    <OrderDetailDrawer v-model="detailVisible" :order-id="detailOrderId" />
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

.empty-state .el-icon {
  color: var(--app-text-disabled);
}

.empty-state p {
  margin: 6px 0 10px;
  font-size: 13px;
}

.order-list {
  min-height: 80px;
}
</style>
