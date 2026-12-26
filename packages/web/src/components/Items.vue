<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Box, Plus, Search } from '@element-plus/icons-vue'
import { api, errorMessage, type ApiResponse, type PageData } from '../api'

interface Category { id: number; name: string }
interface Item { id: number; name: string; category_id: number; description: string | null; total_stock: number; available_stock: number; status: number; category?: Category }
interface ItemForm { name: string; category_id?: number; description: string; total_stock: number; status: number }

const items = ref<Item[]>([])
const categories = ref<Category[]>([])
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const name = ref('')
const categoryId = ref<number>()
const status = ref<number>()
const loading = ref(false)
const error = ref('')
const dialogVisible = ref(false)
const editingId = ref<number>()
const saving = ref(false)
const formError = ref('')
const borrowedStock = ref(0)
const form = ref<ItemForm>({ name: '', description: '', total_stock: 0, status: 1 })
const selectedIds = ref<number[]>([])
const batchSaving = ref(false)
const tableRef = ref<{ clearSelection: () => void }>()

const hasFilter = computed(() => Boolean(name.value || categoryId.value !== undefined || status.value !== undefined))
const selectedOnPage = computed(() => items.value.filter(item => selectedIds.value.includes(item.id)))

function stockPercent(item: Item) {
  if (item.total_stock <= 0) return 0
  return Math.round((item.available_stock / item.total_stock) * 100)
}

function toggleSelect(id: number, checked: boolean) {
  selectedIds.value = checked
    ? [...new Set([...selectedIds.value, id])]
    : selectedIds.value.filter(selectedId => selectedId !== id)
}

function handleSelectionChange(rows: Item[]) {
  selectedIds.value = rows.map(row => row.id)
}

function clearSelection() {
  tableRef.value?.clearSelection()
  selectedIds.value = []
}

async function batchUpdateStatus(nextStatus: 0 | 1) {
  if (batchSaving.value || selectedOnPage.value.length === 0) return
  const targets = selectedOnPage.value
  if (nextStatus === 0) {
    try {
      await ElMessageBox.confirm(`确定停用选中的 ${targets.length} 件器材吗？停用后用户将无法借用。`, '批量停用器材', {
        confirmButtonText: '停用',
        cancelButtonText: '取消',
        type: 'warning',
      })
    } catch {
      return
    }
  }
  batchSaving.value = true
  error.value = ''
  try {
    await Promise.all(targets.map(item => api.patch(`/equipments/${item.id}/status`, { status: nextStatus })))
    clearSelection()
    await loadItems()
    ElMessage.success(nextStatus === 1 ? '已批量启用器材' : '已批量停用器材')
  } catch (reason) {
    error.value = errorMessage(reason)
  } finally {
    batchSaving.value = false
  }
}

async function loadCategories() {
  try {
    const { data } = await api.get<ApiResponse<Category[]>>('/categories')
    categories.value = data.data
  } catch (reason) { error.value = errorMessage(reason) }
}

async function loadItems() {
  loading.value = true
  error.value = ''
  try {
    const { data } = await api.get<ApiResponse<PageData<Item>>>('/equipments', {
      params: {
        page: page.value,
        pageSize: pageSize.value,
        name: name.value || undefined,
        category_id: categoryId.value,
        status: status.value,
      },
    })
    items.value = data.data.list
    total.value = data.data.total
  } catch (reason) {
    error.value = errorMessage(reason)
    items.value = []
    total.value = 0
  } finally { loading.value = false }
}

function search() { page.value = 1; loadItems() }

function resetFilters() {
  name.value = ''
  categoryId.value = undefined
  status.value = undefined
  search()
}

function openCreate() {
  borrowedStock.value = 0
  formError.value = ''
  editingId.value = undefined
  form.value = { name: '', description: '', total_stock: 0, status: 1 }
  dialogVisible.value = true
}

function openEdit(item: Item) {
  borrowedStock.value = item.total_stock - item.available_stock
  formError.value = ''
  editingId.value = item.id
  form.value = { name: item.name, category_id: item.category_id, description: item.description || '', total_stock: item.total_stock, status: item.status }
  dialogVisible.value = true
}

async function save() {
  if (saving.value) return
  formError.value = ''
  if (!form.value.name.trim() || !form.value.category_id || !Number.isInteger(form.value.total_stock) || form.value.total_stock < 0) {
    formError.value = '请填写名称、选择分类，并输入非负整数库存'
    return
  }
  if (editingId.value && form.value.total_stock < borrowedStock.value) {
    formError.value = '总库存不能少于已借出数量'
    return
  }
  saving.value = true
  try {
    if (editingId.value) await api.patch(`/equipments/${editingId.value}`, form.value)
    else await api.post('/equipments', form.value)
    dialogVisible.value = false
    await loadItems()
    ElMessage.success('器材已保存')
  } catch (reason) { formError.value = errorMessage(reason) }
  finally { saving.value = false }
}

async function toggleStatus(item: Item) {
  if (item.status === 1) {
    try {
      await ElMessageBox.confirm(`确定停用器材「${item.name}」吗？停用后用户将无法借用。`, '停用器材', {
        confirmButtonText: '停用',
        cancelButtonText: '取消',
        type: 'warning',
      })
    } catch {
      return
    }
  }
  try {
    await api.patch(`/equipments/${item.id}/status`, { status: item.status === 1 ? 0 : 1 })
    await loadItems()
  } catch (reason) { error.value = errorMessage(reason) }
}

onMounted(() => { loadCategories(); loadItems() })

</script>


<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>器材管理</h1>
        <p>维护器材信息、库存与启用状态</p>
      </div>
      <el-button type="primary" @click="openCreate">
        <el-icon><Plus /></el-icon>
        <span>新增器材</span>
      </el-button>
    </div>

    <el-card shadow="never">
      <div class="toolbar">
        <el-input v-model="name" clearable placeholder="搜索器材名称" class="toolbar-search"
          @keyup.enter="search" @clear="search">
          <template #prefix><el-icon><Search /></el-icon></template>
        </el-input>
        <el-select v-model="categoryId" clearable placeholder="全部分类" class="toolbar-select" @change="search">
          <el-option v-for="category in categories" :key="category.id" :label="category.name" :value="category.id" />
        </el-select>
        <el-select v-model="status" clearable placeholder="全部状态" class="toolbar-select" @change="search">
          <el-option label="启用" :value="1" />
          <el-option label="停用" :value="0" />
        </el-select>
        <el-button :disabled="!hasFilter" @click="resetFilters">重置</el-button>
        <span class="toolbar-spacer"></span>
        <span class="toolbar-count">共 {{ total }} 件器材</span>
      </div>

      <el-alert v-if="error" :title="error" type="error" show-icon class="message" />

      <div v-if="selectedIds.length" class="selection-bar">
        <span>已选 {{ selectedIds.length }} 项</span>
        <el-button size="small" type="success" plain :loading="batchSaving" @click="batchUpdateStatus(1)">批量启用</el-button>
        <el-button size="small" type="warning" plain :loading="batchSaving" @click="batchUpdateStatus(0)">批量停用</el-button>
        <el-button size="small" link @click="clearSelection">取消选择</el-button>
      </div>

      <el-table ref="tableRef" v-loading="loading" :data="items" row-key="id" class="desktop-only"
        @selection-change="handleSelectionChange">
        <el-table-column type="selection" width="44" />
        <el-table-column label="器材" min-width="240">
          <template #default="{ row }">
            <div class="item-name">{{ row.name }}</div>
            <div class="item-desc">{{ row.description || '暂无描述' }}</div>
          </template>
        </el-table-column>
        <el-table-column label="分类" width="120">
          <template #default="{ row }">
            <el-tag type="info" effect="plain" round size="small">{{ row.category?.name || '未分类' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="库存（可借 / 总数）" min-width="200">
          <template #default="{ row }">
            <div class="stock-cell">
              <div class="stock-text">
                <strong :class="{ 'is-zero': row.available_stock === 0 }">{{ row.available_stock }}</strong>
                <span>/ {{ row.total_stock }}</span>
              </div>
              <el-progress :percentage="stockPercent(row)" :show-text="false" :stroke-width="6"
                :color="row.available_stock === 0 ? '#e5484d' : '#142b5d'" />
            </div>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag :type="row.status === 1 ? 'success' : 'info'" effect="light" round>{{ row.status === 1 ? '启用' : '停用' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="140" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
            <el-button link :type="row.status === 1 ? 'danger' : 'success'" @click="toggleStatus(row)">
              {{ row.status === 1 ? '停用' : '启用' }}
            </el-button>
          </template>
        </el-table-column>
        <template #empty>
          <div class="empty-state">
            <el-icon :size="32"><Box /></el-icon>
            <p>{{ hasFilter ? '没有符合条件的器材' : '还没有器材，先新增一件吧' }}</p>
          </div>
        </template>
      </el-table>

      <div v-if="selectedIds.length" class="mobile-batch mobile-only">
        <span>已选 {{ selectedIds.length }} 项</span>
        <el-button size="small" type="success" :loading="batchSaving" @click="batchUpdateStatus(1)">启用</el-button>
        <el-button size="small" type="warning" :loading="batchSaving" @click="batchUpdateStatus(0)">停用</el-button>
        <el-button size="small" link @click="clearSelection">取消</el-button>
      </div>
      <div v-loading="loading" class="mobile-list mobile-only">
        <div v-if="!items.length && !loading" class="empty-state">
          <el-icon :size="32"><Box /></el-icon>
          <p>{{ hasFilter ? '没有符合条件的器材' : '还没有器材，先新增一件吧' }}</p>
        </div>
        <div v-for="item in items" :key="item.id" class="m-card">
          <div class="m-card-top">
            <el-checkbox :model-value="selectedIds.includes(item.id)" @change="(checked: string | number | boolean) => toggleSelect(item.id, Boolean(checked))" />
            <div class="m-card-title">
              <strong>{{ item.name }}</strong>
              <span>{{ item.description || '暂无描述' }}</span>
            </div>
            <el-tag :type="item.status === 1 ? 'success' : 'info'" round size="small">{{ item.status === 1 ? '启用' : '停用' }}</el-tag>
          </div>
          <div class="m-card-meta">
            <span>{{ item.category?.name || '未分类' }}</span>
            <span>可借 <strong :class="{ 'is-zero': item.available_stock === 0 }">{{ item.available_stock }}</strong> / {{ item.total_stock }}</span>
          </div>
          <div class="m-card-actions">
            <el-button size="small" @click="openEdit(item)">编辑</el-button>
            <el-button size="small" :type="item.status === 1 ? 'danger' : 'success'" plain @click="toggleStatus(item)">
              {{ item.status === 1 ? '停用' : '启用' }}
            </el-button>
          </div>
        </div>
      </div>

      <div class="table-footer">
        <el-pagination v-model:current-page="page" v-model:page-size="pageSize" :total="total" :page-sizes="[10, 20, 50]"
          layout="total, sizes, prev, pager, next" background size="small"
          @current-change="loadItems" @size-change="search" />
      </div>
    </el-card>

    <el-dialog v-model="dialogVisible" :title="editingId ? '编辑器材' : '新增器材'" width="min(520px, 92vw)"
      :close-on-click-modal="!saving" :show-close="!saving">
      <el-alert v-if="formError" :title="formError" type="error" show-icon class="message" />
      <el-form label-position="top" :disabled="saving">
        <el-form-item label="器材名称" required>
          <el-input v-model="form.name" maxlength="100" placeholder="例如：USB 数据线 Type-C" />
        </el-form-item>
        <div class="form-row">
          <el-form-item label="分类" required>
            <el-select v-model="form.category_id" placeholder="请选择分类" style="width: 100%">
              <el-option v-for="category in categories" :key="category.id" :label="category.name" :value="category.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="总库存" required>
            <el-input-number v-model="form.total_stock" :min="0" :step="1" step-strictly style="width: 100%" />
            <p v-if="editingId" class="form-hint">已借出 {{ borrowedStock }} 件，总库存不能少于该数量</p>
          </el-form-item>
        </div>
        <el-form-item label="描述">
          <el-input v-model="form.description" type="textarea" :rows="3" placeholder="规格、配件、存放位置等（选填）" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="saving" @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="save">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.item-name {
  font-weight: 600;
  color: #1f2937;
  line-height: 1.4;
}

.item-desc {
  margin-top: 2px;
  font-size: 12px;
  color: var(--app-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.stock-cell {
  display: flex;
  align-items: center;
  gap: 10px;
}

.stock-text {
  min-width: 76px;
  font-size: 13px;
  color: var(--app-muted);
  white-space: nowrap;
}

.stock-text strong {
  margin-right: 4px;
  font-size: 15px;
  color: #142b5d;
}

.stock-text strong.is-zero,
.m-card-meta strong.is-zero {
  color: #e5484d;
}

.stock-cell .el-progress {
  flex: 1;
}

.selection-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
  padding: 8px 12px;
  border-radius: 10px;
  background: #eef4ff;
  color: #142b5d;
  font-size: 13px;
}

.empty-state {
  padding: 28px 0;
  color: var(--app-muted);
  line-height: 1.6;
}

.empty-state .el-icon {
  color: #c0c8d6;
}

.empty-state p {
  margin: 6px 0 0;
  font-size: 13px;
}

.mobile-list {
  min-height: 80px;
}

.mobile-batch {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  padding: 8px 10px;
  border-radius: 10px;
  background: #eef4ff;
  color: #142b5d;
  font-size: 13px;
}

.m-card {
  padding: 12px;
  margin-bottom: 10px;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: #ffffff;
}

.m-card-top {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.m-card-title {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.m-card-title strong {
  font-size: 15px;
  line-height: 1.4;
  color: #1f2937;
}

.m-card-title span {
  margin-top: 2px;
  font-size: 12px;
  color: var(--app-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.m-card-meta {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  margin: 10px 0;
  font-size: 13px;
  color: #475467;
}

.m-card-meta strong {
  color: #142b5d;
}

.m-card-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.form-row {
  display: flex;
  gap: 16px;
}

.form-row .el-form-item {
  flex: 1;
  min-width: 0;
}

.form-hint {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.4;
  color: var(--app-muted);
}

@media (max-width: 768px) {
  .form-row {
    flex-direction: column;
    gap: 0;
  }
}
</style>
