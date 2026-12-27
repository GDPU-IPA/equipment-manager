<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Refresh, ShoppingCart, Tickets } from '@element-plus/icons-vue'
import { api, errorMessage } from '../api'
import type { OrderSummary, Scope } from '../order'
import { useOrderList } from '../order-list'
import OrderCard from './OrderCard.vue'
import OrderDetailDrawer from './OrderDetailDrawer.vue'
import OrderTabs from './OrderTabs.vue'

const router = useRouter()
const {
  scope, counts, orders, page, pageSize, total, loading, error,
  loadOrders, selectScope, lockScope, handleSizeChange,
} = useOrderList({ mine: true })

const EMPTY_TEXT: Record<Scope, string> = {
  all: '还没有提交过借用申请',
  pending: '没有等待审批的申请',
  borrowed: '当前没有借出中的订单',
  returned: '还没有已结清的订单',
  cancelled: '没有已取消的申请',
}

const cancellingId = ref<number | null>(null)
async function withdrawOrder(order: OrderSummary) {
  if (cancellingId.value) return
  try {
    await ElMessageBox.confirm(`确定撤回订单 #${order.id} 的借用申请吗？`, '撤回申请', {
      confirmButtonText: '撤回申请',
      cancelButtonText: '再想想',
      type: 'warning',
    })
  } catch {
    return
  }
  cancellingId.value = order.id
  try {
    await api.patch(`/borrows/${order.id}/cancel`)
    ElMessage.success('申请已撤回')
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

      <el-alert v-if="error" :title="error" type="error" show-icon class="message" />

      <div v-if="loading && !orders.length" class="skeleton-wrap">
        <el-skeleton :rows="5" animated />
      </div>
      <div v-else-if="!orders.length" class="empty-state">
        <el-icon :size="34"><Tickets /></el-icon>
        <p>{{ EMPTY_TEXT[scope] }}</p>
        <el-button v-if="scope === 'all'" type="primary" size="small" @click="router.push('/borrows/new')">去借用器材</el-button>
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
  color: #c0c8d6;
}

.empty-state p {
  margin: 6px 0 10px;
  font-size: 13px;
}

.order-list {
  min-height: 80px;
}
</style>
