<template>
  <el-card shadow="never">
    <template #header>
      <div class="card-header">
        <strong>器材分类</strong>
        <div>
          <el-button type="primary" @click="openCreate">新增分类</el-button>
          <el-button @click="loadCategories">刷新</el-button>
        </div>
      </div>
    </template>
    <el-alert v-if="error" :title="error" type="error" show-icon class="message" />
    <el-table v-loading="loading" :data="categories" stripe empty-text="暂无启用分类">
      <el-table-column prop="id" label="编号" width="90" />
      <el-table-column prop="name" label="分类名称" min-width="180" />
      <el-table-column label="父分类" width="140">
        <template #default="{ row }">{{ parentName(row.parent_id) }}</template>
      </el-table-column>
      <el-table-column prop="sort_order" label="排序" width="100" />
      <el-table-column prop="icon" label="图标" min-width="140">
        <template #default="{ row }">{{ row.icon || '-' }}</template>
      </el-table-column>
      <el-table-column label="操作" width="140" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
          <el-button link type="warning" @click="toggleStatus(row)">停用</el-button>
        </template>
      </el-table-column>
    </el-table>
    <p class="hint">列表仅显示启用中的分类；停用后分类及其器材仍保留，只是不再展示在分类列表。</p>
  </el-card>

  <el-dialog v-model="dialogVisible" :title="editingId ? '编辑分类' : '新增分类'" width="min(460px, 92vw)"
    :close-on-click-modal="!saving" :show-close="!saving">
    <el-alert v-if="formError" :title="formError" type="error" show-icon class="message" />
    <el-form label-width="90px" :disabled="saving" @submit.prevent="save">
      <el-form-item label="分类名称" required>
        <el-input v-model="form.name" maxlength="50" placeholder="请输入名称" />
      </el-form-item>
      <el-form-item label="父分类">
        <el-select v-model="form.parent_id" style="width: 100%">
          <el-option v-for="option in parentOptions" :key="option.id" :label="option.name" :value="option.id" />
        </el-select>
      </el-form-item>
      <el-form-item label="排序">
        <el-input-number v-model="form.sort_order" :precision="0" />
      </el-form-item>
      <el-form-item label="图标">
        <el-input v-model="form.icon" maxlength="255" placeholder="选填" />
      </el-form-item>
      <el-form-item>
        <el-button :disabled="saving" @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" native-type="submit" :loading="saving">保存</el-button>
      </el-form-item>
    </el-form>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { api, errorMessage, type ApiResponse } from '../api'

interface Category {
  id: number
  parent_id: number
  name: string
  sort_order: number
  icon: string | null
}

interface CategoryForm {
  name: string
  parent_id: number
  sort_order: number
  icon: string
}

const ERROR_TEXT: Record<string, string> = {
  category_name_already_exists_under_parent: '同一父分类下名称已存在',
  invalid_parent_category: '父分类不合法或会形成循环',
  category_has_active_items_or_children: '该分类下仍有启用器材或子分类，请先停用它们',
  parent_category_not_found: '父分类不存在或已停用',
}

const categories = ref<Category[]>([])
const loading = ref(false)
const error = ref('')
const dialogVisible = ref(false)
const editingId = ref<number>()
const saving = ref(false)
const formError = ref('')
const form = ref<CategoryForm>({ name: '', parent_id: 0, sort_order: 0, icon: '' })

const parentOptions = computed(() => [
  { id: 0, name: '顶级分类' },
  ...categories.value.filter(item => item.id !== editingId.value),
])

function friendly(reason: unknown) {
  const raw = errorMessage(reason)
  return ERROR_TEXT[raw] || raw
}
function parentName(parentId: number) {
  return parentId === 0 ? '顶级分类' : categories.value.find(item => item.id === parentId)?.name || `#${parentId}`
}

async function loadCategories() {
  loading.value = true
  error.value = ''
  try {
    const { data } = await api.get<ApiResponse<Category[]>>('/categories')
    categories.value = data.data
  } catch (reason) {
    error.value = errorMessage(reason)
    categories.value = []
  } finally {
    loading.value = false
  }
}

function openCreate() {
  editingId.value = undefined
  form.value = { name: '', parent_id: 0, sort_order: 0, icon: '' }
  formError.value = ''
  dialogVisible.value = true
}

function openEdit(row: Category) {
  editingId.value = row.id
  form.value = {
    name: row.name,
    parent_id: row.parent_id,
    sort_order: row.sort_order,
    icon: row.icon || '',
  }
  formError.value = ''
  dialogVisible.value = true
}

async function save() {
  if (saving.value) return
  formError.value = ''
  if (!form.value.name.trim() || form.value.name.trim().length > 50) {
    formError.value = '请输入 1-50 字的分类名称'
    return
  }
  saving.value = true
  try {
    const payload = {
      parent_id: form.value.parent_id,
      name: form.value.name.trim(),
      sort_order: form.value.sort_order,
      icon: form.value.icon.trim() || null,
    }
    if (editingId.value) await api.patch(`/categories/${editingId.value}`, payload)
    else await api.post('/categories', payload)
    dialogVisible.value = false
    await loadCategories()
  } catch (reason) {
    formError.value = friendly(reason)
  } finally {
    saving.value = false
  }
}

async function toggleStatus(row: Category) {
  error.value = ''
  try {
    await api.patch(`/categories/${row.id}/status`, { status: 0 })
    await loadCategories()
  } catch (reason) {
    error.value = errorMessage(reason)
  }
}

onMounted(loadCategories)
</script>

<style scoped>
.hint {
  margin: 12px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
