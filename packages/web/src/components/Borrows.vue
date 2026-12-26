<template>
  <el-card shadow="never">
    <template #header><strong>借用记录</strong></template>
    <el-form inline class="filters">
      <el-form-item label="订单状态">
        <el-select v-model="status" clearable placeholder="全部" style="width: 140px" @change="search">
          <el-option v-for="(label, value) in ORDER_STATUS" :key="value" :label="label" :value="Number(value)" />
        </el-select>
      </el-form-item>
      <el-form-item><el-button type="primary" @click="search">查询</el-button></el-form-item>
    </el-form>
    <el-alert v-if="error" :title="error" type="error" show-icon class="message" />
    <el-table v-loading="loading" :data="records" stripe empty-text="暂无借用记录">
      <el-table-column prop="id" label="明细编号" width="100" />
      <el-table-column prop="order_id" label="订单编号" width="100" />
      <el-table-column prop="item.name" label="器材名称" min-width="150" />
      <el-table-column prop="borrow_qty" label="借用数量" width="90" />
      <el-table-column prop="returned_qty" label="已还数量" width="90" />
      <el-table-column label="明细状态" width="110">
        <template #default="{ row }"><el-tag>{{ lineStatusText(row.status) }}</el-tag></template>
      </el-table-column>
      <el-table-column label="订单状态" width="110">
        <template #default="{ row }"><el-tag :type="row.order.status === 3 ? 'success' : row.order.status === 4 ? 'info' : 'warning'">
          {{ orderStatusText(row.order.status) }}</el-tag></template>
      </el-table-column>
      <el-table-column label="应还时间" width="190">
        <template #default="{ row }">
          {{ formatDate(row.order.due_date) }}
          <el-tag v-if="isOverdue(row.order.due_date, row.order.status)" type="danger" size="small" class="overdue-tag">已逾期</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="创建时间" width="170">
        <template #default="{ row }">{{ formatDate(row.created_at) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="90" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="openOrder(row.order_id)">{{ isAdmin ? '管理' : '详情' }}</el-button>
        </template>
      </el-table-column>
    </el-table>
    <el-pagination v-model:current-page="page" v-model:page-size="pageSize" :total="total" :page-sizes="[10, 20, 50]"
      layout="total, sizes, prev, pager, next" @current-change="loadRecords" @size-change="search" />
  </el-card>

  <el-dialog v-model="detailVisible" :title="`订单 #${detail?.id ?? ''} 详情`" width="min(960px, 96vw)">
    <div v-loading="detailLoading">
      <el-alert v-if="detailError" :title="detailError" type="error" show-icon class="message" />
      <template v-if="detail">
        <el-descriptions :column="narrow ? 1 : 2" border size="small">
          <el-descriptions-item label="借用人">{{ detail.user_info?.name || detail.user_info?.username || '-' }}</el-descriptions-item>
          <el-descriptions-item label="订单状态">{{ orderStatusText(detail.status) }}</el-descriptions-item>
          <el-descriptions-item label="提交时间">{{ formatDate(detail.submit_at) }}</el-descriptions-item>
          <el-descriptions-item label="应还时间">
            {{ formatDate(detail.due_date) }}
            <el-tag v-if="isOverdue(detail.due_date, detail.status)" type="danger" size="small" class="overdue-tag">已逾期</el-tag>
          </el-descriptions-item>
          <el-descriptions-item label="审批管理员">{{ detail.admin_info?.name || detail.admin_info?.username || '-' }}</el-descriptions-item>
          <el-descriptions-item label="备注">{{ detail.remark || '-' }}</el-descriptions-item>
        </el-descriptions>

        <h4 class="section-title">器材明细</h4>
        <el-table :data="detail.items" size="small" border>
          <el-table-column prop="item_name" label="器材" min-width="140" />
          <el-table-column prop="borrow_qty" label="借出" width="70" align="center" />
          <el-table-column prop="returned_qty" label="已还" width="70" align="center" />
          <el-table-column label="明细状态" width="110" align="center">
            <template #default="{ row }">{{ row.status_text }}</template>
          </el-table-column>
        </el-table>

        <h4 class="section-title">归还流水</h4>
        <el-table :data="detail.return_records" size="small" border empty-text="暂无归还流水">
          <el-table-column prop="id" label="流水号" width="80" />
          <el-table-column label="器材" min-width="120">
            <template #default="{ row }">{{ itemName(row.item_id) }}</template>
          </el-table-column>
          <el-table-column prop="return_qty" label="数量" width="70" align="center" />
          <el-table-column label="状况" width="80" align="center">
            <template #default="{ row }">{{ conditionText(row.item_condition) }}</template>
          </el-table-column>
          <el-table-column prop="remark" label="备注" min-width="120" show-overflow-tooltip />
          <el-table-column label="登记时间" width="160">
            <template #default="{ row }">{{ formatDate(row.return_at) }}</template>
          </el-table-column>
          <el-table-column label="状态" width="90" align="center">
            <template #default="{ row }"><el-tag :type="row.is_void ? 'info' : 'success'">
              {{ row.is_void ? '已作废' : '有效' }}</el-tag></template>
          </el-table-column>
          <el-table-column v-if="isAdmin" label="操作" width="80" align="center">
            <template #default="{ row }">
              <el-button v-if="!row.is_void" link type="danger" @click="voidRecord(row)">作废</el-button>
            </template>
          </el-table-column>
        </el-table>
        <p v-if="voidReasons.length" class="void-hint">作废原因：{{ voidReasons.join('；') }}</p>

        <template v-if="detail.status === 0">
          <h4 class="section-title">审批 / 取消</h4>
          <div class="action-row">
            <template v-if="isAdmin">
              <el-date-picker v-model="dueDate" type="datetime" value-format="YYYY-MM-DD HH:mm:ss"
                :disabled-date="disablePastDate" placeholder="选择应还时间" style="width: 230px" />
              <el-button type="primary" :loading="acting" @click="approveOrder">审批通过</el-button>
            </template>
            <el-button type="danger" plain :loading="acting" @click="cancelOrder">取消订单</el-button>
          </div>
        </template>

        <template v-if="isAdmin && (detail.status === 1 || detail.status === 2)">
          <h4 class="section-title">登记归还</h4>
          <el-table :data="returnRows" size="small" border>
            <el-table-column prop="item_name" label="器材" min-width="140" />
            <el-table-column label="未还" width="70" align="center">
              <template #default="{ row }">{{ row.remaining }}</template>
            </el-table-column>
            <el-table-column label="本次归还" width="130" align="center">
              <template #default="{ row }">
                <el-input-number v-model="row.return_qty" :min="0" :max="row.remaining" :precision="0" size="small" />
              </template>
            </el-table-column>
            <el-table-column label="状况" width="120" align="center">
              <template #default="{ row }">
                <el-select v-model="row.item_condition" size="small" style="width: 100px">
                  <el-option label="完好" :value="1" />
                  <el-option label="磨损" :value="2" />
                  <el-option label="损坏" :value="3" />
                </el-select>
              </template>
            </el-table-column>
            <el-table-column label="备注" min-width="140">
              <template #default="{ row }"><el-input v-model="row.remark" size="small" maxlength="255" placeholder="选填" /></template>
            </el-table-column>
          </el-table>
          <div class="action-row">
            <el-button type="primary" :loading="acting" @click="submitReturn">确认归还</el-button>
            <span class="void-hint">损坏器材会核减总库存，需线下处理赔偿</span>
          </div>
        </template>
      </template>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api, errorMessage, type ApiResponse, type PageData } from '../api'
import { currentUser } from '../session'

const ORDER_STATUS: Record<number, string> = {
  0: '待审批', 1: '借用中', 2: '部分归还', 3: '已结清', 4: '已取消',
}
const LINE_STATUS: Record<number, string> = {
  1: '未还完', 2: '已还清', 3: '损坏/遗失',
}
const CONDITION: Record<number, string> = { 1: '完好', 2: '磨损', 3: '损坏' }

interface BorrowRecord {
  id: number
  order_id: number
  item_id: number
  borrow_qty: number
  returned_qty: number
  status: number
  created_at: string
  order: { id: number; status: number; due_date: string | null }
  item: { id: number; name: string }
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

const isAdmin = computed(() => currentUser.value?.role === 'admin')
const voidReasons = computed(() =>
  (detail.value?.return_records ?? [])
    .filter(record => record.is_void && record.void_reason)
    .map(record => `#${record.id} ${record.void_reason}`),
)
const records = ref<BorrowRecord[]>([])
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const status = ref<number | undefined>()
const loading = ref(false)
const error = ref('')

const detailVisible = ref(false)
const detailLoading = ref(false)
const detailError = ref('')
const detail = ref<OrderDetail | null>(null)
const dueDate = ref('')
const returnRows = ref<ReturnRow[]>([])
const acting = ref(false)

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleString('zh-CN') : '-'
}
function defaultDueDate() {
  const date = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}
function disablePastDate(date: Date) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return date.getTime() < today.getTime()
}
function isOverdue(dueDate: string | null, status: number) {
  return (status === 1 || status === 2) && !!dueDate && new Date(dueDate).getTime() < Date.now()
}
function orderStatusText(value: number) {
  return ORDER_STATUS[value] || `状态 ${value}`
}
function lineStatusText(value: number) {
  return LINE_STATUS[value] || `状态 ${value}`
}
function conditionText(value: number) {
  return CONDITION[value] || `状态 ${value}`
}
function itemName(itemId: number) {
  return detail.value?.items.find(item => item.item_id === itemId)?.item_name || `#${itemId}`
}

async function loadRecords() {
  loading.value = true
  error.value = ''
  try {
    const { data } = await api.get<ApiResponse<PageData<BorrowRecord>>>('/borrows', {
      params: { page: page.value, pageSize: pageSize.value, status: status.value },
    })
    records.value = data.data.list
    total.value = data.data.total
  } catch (reason) {
    error.value = errorMessage(reason)
    records.value = []
    total.value = 0
  } finally {
    loading.value = false
  }
}

async function loadOrder(orderId: number) {
  detailLoading.value = true
  detailError.value = ''
  try {
    const { data } = await api.get<ApiResponse<OrderDetail>>(`/borrows/${orderId}`)
    detail.value = data.data
    dueDate.value = data.data.status === 0 ? defaultDueDate() : ''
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
    detailError.value = errorMessage(reason)
  } finally {
    detailLoading.value = false
  }
}

async function openOrder(orderId: number) {
  detail.value = null
  detailVisible.value = true
  await loadOrder(orderId)
}

async function refresh() {
  if (detail.value) await loadOrder(detail.value.id)
  await loadRecords()
}

async function approveOrder() {
  if (!detail.value || acting.value) return
  if (!dueDate.value) {
    ElMessage.warning('请选择应还时间')
    return
  }
  acting.value = true
  try {
    await api.patch(`/borrows/${detail.value.id}/approve`, { due_date: dueDate.value })
    ElMessage.success('审批通过，库存已扣减')
    await refresh()
  } catch (reason) {
    ElMessage.error(errorMessage(reason))
  } finally {
    acting.value = false
  }
}

async function cancelOrder() {
  if (!detail.value || acting.value) return
  acting.value = true
  try {
    await api.patch(`/borrows/${detail.value.id}/cancel`)
    ElMessage.success('订单已取消')
    await refresh()
  } catch (reason) {
    ElMessage.error(errorMessage(reason))
  } finally {
    acting.value = false
  }
}

async function submitReturn() {
  if (!detail.value || acting.value) return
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
  acting.value = true
  try {
    await api.post(`/borrows/${detail.value.id}/return`, { returns })
    ElMessage.success('归还登记成功')
    await refresh()
  } catch (reason) {
    ElMessage.error(errorMessage(reason))
  } finally {
    acting.value = false
  }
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
    await refresh()
  } catch (reason) {
    if (reason !== 'cancel' && reason !== 'close') ElMessage.error(errorMessage(reason))
  }
}

function search() {
  page.value = 1
  loadRecords()
}

const narrow = ref(false)
const media = window.matchMedia('(max-width: 640px)')
const syncNarrow = () => { narrow.value = media.matches }
onMounted(() => {
  syncNarrow()
  media.addEventListener('change', syncNarrow)
  loadRecords()
})
onUnmounted(() => media.removeEventListener('change', syncNarrow))
</script>

<style scoped>
.section-title {
  margin: 16px 0 8px;
}
.action-row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 12px;
  flex-wrap: wrap;
}
.void-hint {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.overdue-tag {
  margin-left: 6px;
}
</style>
