<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import {
  Collection,
  Monitor,
  Refresh,
  Setting,
  ShoppingCart,
  Tickets,
  User,
} from '@element-plus/icons-vue'
import { api, errorMessage, type ApiResponse, type PageData } from '../api'
import { currentUser } from '../session'

interface OrderCounts {
  all: number
  pending: number
  borrowed: number
  returned: number
  cancelled: number
}

const router = useRouter()
const equipmentTotal = ref(0)
const userTotal = ref(0)
const categoryTotal = ref(0)
const orderCounts = ref<OrderCounts>({ all: 0, pending: 0, borrowed: 0, returned: 0, cancelled: 0 })
const loading = ref(false)
const error = ref('')

const isAdmin = computed(() => currentUser.value?.role === 'admin')

const stats = computed(() => {
  const twoLine = orderCounts.value.pending > 0
    ? `待审批 ${orderCounts.value.pending}`
    : orderCounts.value.borrowed > 0 ? `借出中 ${orderCounts.value.borrowed}` : ''
  const list = [
    { key: 'equipment', label: '器材数量', value: equipmentTotal.value, icon: Monitor, hint: '' },
    { key: 'orders', label: '借用订单', value: orderCounts.value.all, icon: Tickets, hint: twoLine },
  ]
  if (isAdmin.value) list.push({ key: 'users', label: '用户数量', value: userTotal.value, icon: User, hint: '' })
  list.push({ key: 'category', label: '启用分类', value: categoryTotal.value, icon: Collection, hint: '' })
  return list
})

const quickLinks = computed(() => {
  const links = [
    { path: '/borrows/new', label: '借用器材', desc: '挑选器材加入清单后提交申请', icon: ShoppingCart },
    {
      path: '/borrows',
      label: '借用记录',
      desc: isAdmin.value ? '审批申请、登记归还与查看历史' : '查看申请进度与应还时间',
      icon: Tickets,
      badge: orderCounts.value.pending > 0 ? `待审批 ${orderCounts.value.pending}` : '',
    },
    ...(isAdmin.value ? [
      { path: '/item', label: '器材管理', desc: '调整库存、启用或停用器材', icon: Monitor, badge: '' },
      { path: '/categories', label: '器材分类', desc: '维护分类层级与启停', icon: Collection, badge: '' },
      { path: '/users', label: '人员管理', desc: '成员资料、启停与角色调整', icon: User, badge: '' },
    ] : []),
    { path: '/account', label: '账号信息', desc: '修改个人资料与登录密码', icon: Setting, badge: '' },
  ]
  return links
})

async function loadSummary(silent = false) {
  if (!silent) loading.value = true
  error.value = ''
  try {
    const users = isAdmin.value
      ? api.get<ApiResponse<PageData<unknown>>>('/user', { params: { pageSize: 1 } })
      : null
    const [equipments, orders, categories, userResult] = await Promise.all([
      api.get<ApiResponse<PageData<unknown>>>('/equipments', { params: { pageSize: 1 } }),
      api.get<ApiResponse<{ counts: OrderCounts }>>('/borrows/orders', { params: { scope: 'pending', page: 1, pageSize: 1 } }),
      api.get<ApiResponse<unknown[]>>('/categories'),
      users,
    ])
    equipmentTotal.value = equipments.data.data.total
    orderCounts.value = orders.data.data.counts
    categoryTotal.value = categories.data.data.length
    userTotal.value = userResult ? userResult.data.data.total : 0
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

    <div v-if="orderCounts.pending > 0" class="todo-banner">
      <div class="todo-text">
        <strong>{{ isAdmin ? `有 ${orderCounts.pending} 条借用申请等待审批` : `你有 ${orderCounts.pending} 条借用申请等待审批` }}</strong>
        <span>{{ isAdmin ? '审批通过后立即扣减可用库存' : '管理员通过后即可领取器材' }}</span>
      </div>
      <el-button type="primary" @click="router.push('/borrows')">{{ isAdmin ? '去处理' : '查看进度' }}</el-button>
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
  border: 1px solid #dbe6fb;
  border-radius: 14px;
  background: #f2f7ff;
}

.todo-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.todo-text strong {
  font-size: 14px;
  color: #142b5d;
}

.todo-text span {
  font-size: 12px;
  color: #667085;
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
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04);
}

.stat-icon {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  background: #eaf0fb;
  color: #142b5d;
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
  color: #101828;
}

.stat-info em {
  font-style: normal;
  font-size: 11px;
  color: #b54708;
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
  background: #ffffff;
  text-align: left;
  font: inherit;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.quick-tile:hover {
  border-color: #b9c7e4;
  background: #f8faff;
}

.quick-icon {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: #f2f5fa;
  color: #142b5d;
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
  color: #1f2937;
}

.quick-text strong em {
  font-style: normal;
  font-size: 11px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: 999px;
  background: #fff4e5;
  color: #b54708;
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
}
</style>
