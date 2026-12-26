<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Collection, Plus } from '@element-plus/icons-vue'
import { api, errorMessage, type ApiResponse } from '../api'
import { flattenCategoryTree } from '../categories'

interface Category {
  id: number
  parent_id: number
  name: string
  sort_order: number
  icon: string | null
  status: number
}

interface Row {
  cat: Category
  depth: number
  childCount: number
}

interface CategoryForm {
  name: string
  parent_id: number
  sort_order: number
}

const categories = ref<Category[]>([])
const loading = ref(false)
const error = ref('')
const rowBusy = ref<Record<number, boolean>>({})

const drawerVisible = ref(false)
const editingId = ref<number>()
const originalParentId = ref(0)
const saving = ref(false)
const formError = ref('')
const form = ref<CategoryForm>({ name: '', parent_id: 0, sort_order: 0 })

const rows = computed<Row[]>(() => {
  const children = new Map<number, Category[]>()
  const ids = new Set(categories.value.map(cat => cat.id))
  for (const cat of categories.value) {
    const list = children.get(cat.parent_id) || []
    list.push(cat)
    children.set(cat.parent_id, list)
  }
  for (const list of children.values()) list.sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)

  const result: Row[] = []
  const seen = new Set<number>()
  const visit = (cat: Category, depth: number) => {
    if (seen.has(cat.id)) return
    seen.add(cat.id)
    const kids = children.get(cat.id) || []
    result.push({ cat, depth, childCount: kids.length })
    for (const child of kids) visit(child, depth + 1)
  }
  const roots = categories.value
    .filter(cat => cat.parent_id === 0 || !ids.has(cat.parent_id))
    .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
  for (const root of roots) visit(root, 0)
  for (const cat of categories.value) if (!seen.has(cat.id)) visit(cat, 0)
  return result
})

function collectDescendants(rootId: number) {
  const found = new Set<number>([rootId])
  let changed = true
  while (changed) {
    changed = false
    for (const cat of categories.value) {
      if (!found.has(cat.id) && found.has(cat.parent_id)) {
        found.add(cat.id)
        changed = true
      }
    }
  }
  return found
}

function categoryPath(cat: Category) {
  const names: string[] = []
  const seen = new Set<number>()
  let current: Category | undefined = cat
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    names.unshift(current.name)
    const parentId: number = current.parent_id
    current = parentId === 0 ? undefined : categories.value.find(item => item.id === parentId)
  }
  return names.join(' / ')
}

const parentOptions = computed(() => {
  const excluded = editingId.value ? collectDescendants(editingId.value) : new Set<number>()
  const currentParentId = editingId.value
    ? categories.value.find(cat => cat.id === editingId.value)?.parent_id
    : undefined
  const disabledParent = currentParentId && currentParentId !== 0
    && !categories.value.some(cat => cat.id === currentParentId && cat.status === 1)
    ? categories.value.find(cat => cat.id === currentParentId)
    : undefined
  return [
    { id: 0, name: '顶级分类' },
    ...flattenCategoryTree(categories.value)
      .filter(row => row.category.status === 1 && !excluded.has(row.category.id))
      .map(row => ({ id: row.category.id, name: row.path })),
    ...(disabledParent ? [{ id: disabledParent.id, name: `${categoryPath(disabledParent)}（已停用）` }] : []),
  ]
})

async function loadCategories(silent = false) {
  if (!silent) loading.value = true
  if (!silent) error.value = ''
  try {
    const { data } = await api.get<ApiResponse<Category[]>>('/categories', { params: { all: 1 } })
    categories.value = data.data
  } catch (reason) {
    if (!silent) {
      error.value = errorMessage(reason)
      categories.value = []
    }
  } finally {
    if (!silent) loading.value = false
  }
}

function openCreate(parentId = 0) {
  editingId.value = undefined
  originalParentId.value = 0
  formError.value = ''
  form.value = { name: '', parent_id: parentId, sort_order: 0 }
  drawerVisible.value = true
}

function openEdit(cat: Category) {
  editingId.value = cat.id
  originalParentId.value = cat.parent_id
  formError.value = ''
  form.value = { name: cat.name, parent_id: cat.parent_id, sort_order: cat.sort_order }
  drawerVisible.value = true
}

function closeEditor() {
  if (saving.value) return
  drawerVisible.value = false
}

async function save() {
  if (saving.value) return
  formError.value = ''
  const name = form.value.name.trim()
  if (!name || name.length > 50) {
    formError.value = '请输入 1-50 字的分类名称'
    return
  }
  if (!Number.isInteger(form.value.sort_order)) {
    formError.value = '排序必须是整数'
    return
  }
  saving.value = true
  try {
    const payload: { name: string; sort_order: number; parent_id?: number } = {
      name,
      sort_order: form.value.sort_order,
    }
    if (!editingId.value || form.value.parent_id !== originalParentId.value) {
      payload.parent_id = form.value.parent_id
    }
    if (editingId.value) await api.patch(`/categories/${editingId.value}`, payload)
    else await api.post('/categories', payload)
    drawerVisible.value = false
    await loadCategories(true)
    ElMessage.success(editingId.value ? '分类已保存' : '分类已新增')
  } catch (reason) {
    formError.value = errorMessage(reason)
  } finally {
    saving.value = false
  }
}

async function toggleStatus(cat: Category): Promise<boolean> {
  if (rowBusy.value[cat.id]) return false
  const next = cat.status === 1 ? 0 : 1
  if (next === 0) {
    try {
      await ElMessageBox.confirm(`停用分类「${cat.name}」后，它不会再出现在器材和借用页的分类筛选中。`, '停用分类', {
        confirmButtonText: '停用',
        cancelButtonText: '取消',
        type: 'warning',
      })
    } catch {
      return false
    }
  }
  rowBusy.value[cat.id] = true
  try {
    await api.patch(`/categories/${cat.id}/status`, { status: next })
    cat.status = next
    ElMessage.success(next === 1 ? `已启用「${cat.name}」` : `已停用「${cat.name}」`)
    await loadCategories(true)
    return true
  } catch (reason) {
    ElMessage.error(errorMessage(reason))
    return false
  } finally {
    delete rowBusy.value[cat.id]
  }
}

onMounted(() => loadCategories())
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>器材分类</h1>
        <p>维护分类层级和排序；停用的分类会保留并显示在下方，可随时重新启用</p>
      </div>
      <el-button type="primary" @click="openCreate(0)">
        <el-icon><Plus /></el-icon>
        <span>新增分类</span>
      </el-button>
    </div>

    <el-card shadow="never">
      <div class="cat-head">
        <span class="cat-col-name">分类名称</span>
        <span class="cat-col-side">启用 / 操作</span>
      </div>

      <el-alert v-if="error" :title="error" type="error" show-icon class="message" />

      <div v-if="loading && !categories.length" class="skeleton-wrap">
        <el-skeleton :rows="5" animated />
      </div>
      <template v-else>
        <div v-if="!rows.length" class="empty-state">
          <el-icon :size="32"><Collection /></el-icon>
          <p>还没有分类，点右上角新增第一个分类吧</p>
        </div>
        <div v-else v-loading="loading" class="cat-list">
          <div v-for="row in rows" :key="row.cat.id" class="cat-row" :class="{ off: row.cat.status !== 1 }">
            <div class="cat-main" :style="{ paddingLeft: `${row.depth * 22}px` }">
              <span v-if="row.depth > 0" class="tree-branch">└</span>
              <div class="cat-info">
                <div class="cat-line">
                  <strong>{{ row.cat.name }}</strong>
                  <el-tag v-if="row.cat.status !== 1" type="info" size="small" round>已停用</el-tag>
                </div>
                <span class="cat-meta">{{ row.childCount ? `${row.childCount} 个子分类` : '末级分类' }} · 排序 {{ row.cat.sort_order }}</span>
              </div>
            </div>
            <div class="cat-side">
              <el-switch :model-value="row.cat.status === 1" :loading="!!rowBusy[row.cat.id]"
                :before-change="() => toggleStatus(row.cat)" />
              <el-button v-if="row.cat.status === 1" link type="primary" size="small" @click="openCreate(row.cat.id)">添加子分类</el-button>
              <el-button size="small" @click="openEdit(row.cat)">编辑</el-button>
            </div>
          </div>
        </div>
      </template>
    </el-card>

    <el-drawer v-model="drawerVisible" :title="editingId ? '编辑分类' : '新增分类'" size="min(440px, 100vw)"
      :close-on-click-modal="!saving" :show-close="!saving">
      <el-alert v-if="formError" :title="formError" type="error" show-icon class="message" />
      <el-form label-position="top" :disabled="saving" @submit.prevent="save">
        <el-form-item label="分类名称" required>
          <el-input v-model="form.name" maxlength="50" placeholder="例如：耗材 / 仪器 / 开发板" @keyup.enter="save" />
        </el-form-item>
        <el-form-item label="父分类">
          <el-select v-model="form.parent_id" style="width: 100%">
            <el-option v-for="option in parentOptions" :key="option.id" :label="option.name" :value="option.id" />
          </el-select>
          <p class="form-hint">不选父分类时作为顶级分类</p>
        </el-form-item>
        <el-form-item label="排序">
          <el-input-number v-model="form.sort_order" :precision="0" :step="1" step-strictly style="width: 100%" />
          <p class="form-hint">数值越小越靠前</p>
        </el-form-item>
        <div class="drawer-footer">
          <el-button :disabled="saving" @click="closeEditor">取消</el-button>
          <el-button type="primary" native-type="submit" :loading="saving">保存</el-button>
        </div>
      </el-form>
    </el-drawer>
  </div>
</template>

<style scoped>
.cat-head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 0 4px 10px;
  margin-bottom: 4px;
  border-bottom: 1px solid #eef1f6;
  font-size: 12px;
  color: #98a2b3;
}

.skeleton-wrap {
  padding: 8px 0;
}

.empty-state {
  padding: 44px 0;
  text-align: center;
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

.cat-list {
  min-height: 40px;
}

.cat-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 4px;
  border-bottom: 1px solid #f0f3f8;
}

.cat-row:last-child {
  border-bottom: 0;
}

.cat-row.off .cat-info strong {
  color: #98a2b3;
}

.cat-main {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.tree-branch {
  flex-shrink: 0;
  color: #c0c8d6;
  font-size: 13px;
  line-height: 1;
}

.cat-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.cat-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.cat-line strong {
  font-size: 14px;
  font-weight: 600;
  color: #1f2937;
}

.cat-meta {
  font-size: 12px;
  color: var(--app-muted);
}

.cat-side {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.form-hint {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.4;
  color: var(--app-muted);
}

.drawer-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
}

@media (max-width: 768px) {
  .cat-row {
    flex-wrap: wrap;
    gap: 8px;
  }

  .cat-side {
    width: 100%;
    justify-content: flex-end;
    padding-left: 12px;
  }
}
</style>
