<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Box, Plus, Search, Upload } from '@element-plus/icons-vue'
import { api, errorMessage, type ApiResponse, type PageData } from '../api'
import { dateStamp, downloadCsv, parseCsv } from '../csv'
import { flattenCategoryTree } from '../categories'
import { formatShort, type OrderSummary } from '../order'
import TablePagination from './TablePagination.vue'

interface Category { id: number; parent_id: number; name: string; sort_order: number; status: number }
interface Item { id: number; name: string; category_id: number; description: string | null; total_stock: number; available_stock: number; status: number; category?: Category }
interface ItemForm { name: string; category_id?: number; description: string; total_stock: number }
interface BorrowedLine {
  order_id: number
  user_name: string
  username: string
  borrow_qty: number
  returned_qty: number
  due_date: string | null
}

interface ImportRow {
  line: number
  name: string
  categoryText: string
  totalStockText: string
  description: string
  categoryId?: number
  totalStock?: number
  error?: string
  warning?: string
}
interface EquipSummary { total: number; available: number; out: number; disabled: number }
type StockState = '' | 'available' | 'out' | 'disabled'

const items = ref<Item[]>([])
const categories = ref<Category[]>([])
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const keyword = ref('')
const categoryId = ref<number>()
const state = ref<StockState>('')
const summary = ref<EquipSummary>({ total: 0, available: 0, out: 0, disabled: 0 })
const loading = ref(false)
const error = ref('')
const rowBusy = ref<Record<number, boolean>>({})
const selectedRows = ref<Item[]>([])
const batchBusy = ref<'' | 'enable' | 'disable'>('')
const tableRef = ref<{ clearSelection: () => void }>()

const drawerVisible = ref(false)
const editingId = ref<number>()
const editingCategoryId = ref<number>()
const saving = ref(false)
const formError = ref('')
const copiedFromName = ref('')
const borrowedStock = ref(0)
const form = ref<ItemForm>({ name: '', description: '', total_stock: 0 })
const nameInputRef = ref<{ focus: () => void }>()
const showBorrowed = ref(false)
const borrowedLoading = ref(false)
const borrowedError = ref('')
const borrowedLines = ref<BorrowedLine[]>([])
let borrowedReq = 0
const importVisible = ref(false)
const importRows = ref<ImportRow[]>([])
const importError = ref('')
const importResult = ref('')
const importing = ref(false)
const importProgress = ref({ done: 0, total: 0 })
const importFileRef = ref<HTMLInputElement>()

const hasFilter = computed(() => Boolean(keyword.value.trim() || categoryId.value !== undefined || state.value))
const previewAvailable = computed(() => Math.max((form.value.total_stock || 0) - borrowedStock.value, 0))
const importValid = computed(() => importRows.value.filter(row => !row.error))
const importInvalidCount = computed(() => importRows.value.length - importValid.value.length)
const categoryTree = computed(() => flattenCategoryTree(categories.value))
const activeCategories = computed(() => categoryTree.value.filter(row => row.category.status !== 0))
const formCategories = computed(() => categoryTree.value.filter(row =>
  row.category.status !== 0 || row.category.id === form.value.category_id))

async function loadCategories() {
  try {
    const { data } = await api.get<ApiResponse<Category[]>>('/categories', { params: { all: 1 } })
    categories.value = data.data
  } catch (reason) { error.value = errorMessage(reason) }
}

let summaryReq = 0
async function loadSummary() {
  const req = ++summaryReq
  try {
    const { data } = await api.get<ApiResponse<EquipSummary>>('/equipments/summary', {
      params: { name: keyword.value.trim() || undefined, category_id: categoryId.value },
    })
    if (req === summaryReq) summary.value = data.data
  } catch { /* 统计失败不影响列表 */ }
}

let itemsReq = 0
async function loadItems(silent = false) {
  const req = ++itemsReq
  if (!silent) loading.value = true
  if (!silent) error.value = ''
  try {
    const { data } = await api.get<ApiResponse<PageData<Item>>>('/equipments', {
      params: {
        page: page.value,
        pageSize: pageSize.value,
        name: keyword.value.trim() || undefined,
        category_id: categoryId.value,
        state: state.value || undefined,
      },
    })
    if (req !== itemsReq) return
    if (!data.data.list.length && data.data.total > 0 && page.value > 1) {
      page.value = Math.ceil(data.data.total / pageSize.value)
      return loadItems(silent)
    }
    items.value = data.data.list
    total.value = data.data.total
  } catch (reason) {
    if (req !== itemsReq) return
    if (!silent) {
      error.value = errorMessage(reason)
      items.value = []
      total.value = 0
    }
  } finally {
    if (req === itemsReq && !silent) loading.value = false
  }
}

async function reloadSilently() {
  await Promise.all([loadItems(true), loadSummary()])
}

const exporting = ref(false)
async function exportCsv() {
  if (exporting.value) return
  exporting.value = true
  try {
    const filterName = keyword.value.trim()
    const filterCategoryId = categoryId.value
    const filterState = state.value
    const rows: Array<Array<unknown>> = []
    let exportPage = 1
    const exportPageSize = 100
    while (true) {
      const { data } = await api.get<ApiResponse<PageData<Item>>>('/equipments', {
        params: {
          page: exportPage,
          pageSize: exportPageSize,
          name: filterName || undefined,
          category_id: filterCategoryId,
          state: filterState || undefined,
        },
      })
      rows.push(...data.data.list.map(item => [
        item.name,
        item.category?.name || '未分类',
        item.description || '',
        item.total_stock,
        item.available_stock,
        item.total_stock - item.available_stock,
        item.status === 1 ? '启用' : '停用',
      ]))
      if (rows.length >= data.data.total || data.data.list.length === 0) break
      exportPage += 1
    }
    if (!rows.length) {
      ElMessage.warning('当前筛选下没有可导出的器材')
      return
    }
    downloadCsv(`器材清单-${dateStamp()}.csv`, ['器材名称', '分类', '描述', '总库存', '可用库存', '已借出', '状态'], rows)
    ElMessage.success(`已导出 ${rows.length} 条器材`)
  } catch (reason) {
    ElMessage.error(errorMessage(reason))
  } finally {
    exporting.value = false
  }
}

let searchTimer: number | undefined
watch(keyword, () => {
  window.clearTimeout(searchTimer)
  searchTimer = window.setTimeout(() => {
    page.value = 1
    loadItems()
    loadSummary()
  }, 280)
})
onUnmounted(() => window.clearTimeout(searchTimer))

function selectCategory(id?: number) {
  categoryId.value = id
  page.value = 1
  loadItems()
  loadSummary()
}

function setState(next: StockState) {
  if (state.value === next) return
  state.value = next
  page.value = 1
  loadItems()
}

function handleSelectionChange(rows: Item[]) {
  selectedRows.value = rows
}

async function batchSetStatus(status: 0 | 1) {
  if (batchBusy.value) return
  const selected = selectedRows.value
  if (!selected.length) return
  const action = status === 1 ? '启用' : '停用'
  try {
    await ElMessageBox.confirm(
      status === 0
        ? `确定停用选中的 ${selected.length} 件器材吗？停用后用户将无法借用。`
        : `确定启用选中的 ${selected.length} 件器材吗？`,
      `批量${action}器材`,
      { confirmButtonText: action, cancelButtonText: '取消', type: status === 0 ? 'warning' : 'info' },
    )
  } catch {
    return
  }
  batchBusy.value = status === 1 ? 'enable' : 'disable'
  let success = 0
  const failures: string[] = []
  for (const row of selected) {
    if (row.status === status) continue
    try {
      await api.patch(`/equipments/${row.id}/status`, { status })
      success += 1
    } catch (reason) {
      failures.push(`「${row.name}」：${errorMessage(reason)}`)
    }
  }
  batchBusy.value = ''
  tableRef.value?.clearSelection()
  selectedRows.value = []
  if (failures.length) {
    ElMessage.warning(`成功 ${success} 件，失败 ${failures.length} 件：${failures.slice(0, 3).join('；')}${failures.length > 3 ? ' 等' : ''}`)
  } else if (success > 0) {
    ElMessage.success(`已${action} ${success} 件器材`)
  } else {
    ElMessage.info('所选器材均已处于该状态')
  }
  if (success > 0) await reloadSilently()
}

async function adjustStock(row: Item, delta: number) {
  if (rowBusy.value[row.id]) return
  const nextTotal = row.total_stock + delta
  if (nextTotal < 0 || row.available_stock + delta < 0) return
  const prevTotal = row.total_stock
  const prevAvailable = row.available_stock
  rowBusy.value[row.id] = true
  row.total_stock = nextTotal
  row.available_stock = prevAvailable + delta
  try {
    const { data } = await api.patch<ApiResponse<Pick<Item, 'total_stock' | 'available_stock'>>>(`/equipments/${row.id}`, {
      total_stock: nextTotal,
    })
    row.total_stock = data.data.total_stock
    row.available_stock = data.data.available_stock
    await reloadSilently()
  } catch (reason) {
    row.total_stock = prevTotal
    row.available_stock = prevAvailable
    ElMessage.error(errorMessage(reason))
    await reloadSilently()
  } finally {
    delete rowBusy.value[row.id]
  }
}

async function toggleStatus(row: Item): Promise<boolean> {
  if (rowBusy.value[row.id]) return false
  const next = row.status === 1 ? 0 : 1
  if (next === 0) {
    try {
      await ElMessageBox.confirm(`停用「${row.name}」后，用户将无法借用这件器材。`, '停用器材', {
        confirmButtonText: '停用',
        cancelButtonText: '取消',
        type: 'warning',
      })
    } catch {
      return false
    }
  }
  rowBusy.value[row.id] = true
  try {
    await api.patch(`/equipments/${row.id}/status`, { status: next })
    row.status = next
    ElMessage.success(next === 1 ? '器材已启用' : '器材已停用')
    window.setTimeout(() => { void reloadSilently() }, 0)
    return true
  } catch (reason) {
    ElMessage.error(errorMessage(reason))
    return false
  } finally {
    delete rowBusy.value[row.id]
  }
}

function resetForm(keepCategory: boolean) {
  formError.value = ''
  copiedFromName.value = ''
  form.value = { name: '', description: '', total_stock: 0, category_id: keepCategory ? form.value.category_id : undefined }
}

function resetBorrowedPanel() {
  borrowedReq += 1
  showBorrowed.value = false
  borrowedLoading.value = false
  borrowedError.value = ''
  borrowedLines.value = []
}

async function loadBorrowed(itemId: number) {
  const req = ++borrowedReq
  borrowedLoading.value = true
  borrowedError.value = ''
  try {
    const lines: BorrowedLine[] = []
    let fetched = 0
    let page = 1
    while (true) {
      const { data } = await api.get<ApiResponse<{ list: OrderSummary[]; total: number }>>('/borrows/orders', {
        params: { scope: 'borrowed', page, pageSize: 50 },
      })
      if (req !== borrowedReq) return
      const result = data.data
      fetched += result.list.length
      for (const order of result.list) {
        for (const line of order.items) {
          if (line.item_id === itemId && line.borrow_qty > line.returned_qty) {
            lines.push({
              order_id: order.id,
              user_name: order.user_name,
              username: order.username,
              borrow_qty: line.borrow_qty,
              returned_qty: line.returned_qty,
              due_date: order.due_date,
            })
          }
        }
      }
      if (fetched >= result.total || result.list.length === 0 || page >= 200) break
      page += 1
    }
    borrowedLines.value = lines.sort((a, b) =>
      (a.due_date || '9999').localeCompare(b.due_date || '9999') || a.order_id - b.order_id)
  } catch (reason) {
    if (req === borrowedReq) borrowedError.value = errorMessage(reason)
  } finally {
    if (req === borrowedReq) borrowedLoading.value = false
  }
}

async function toggleBorrowedList() {
  if (!editingId.value) return
  if (showBorrowed.value) {
    showBorrowed.value = false
    return
  }
  showBorrowed.value = true
  borrowedLines.value = []
  await loadBorrowed(editingId.value)
}

function openCreate() {
  borrowedStock.value = 0
  editingId.value = undefined
  editingCategoryId.value = undefined
  resetBorrowedPanel()
  resetForm(false)
  drawerVisible.value = true
  nextTick(() => nameInputRef.value?.focus())
}

function openEdit(item: Item) {
  borrowedStock.value = item.total_stock - item.available_stock
  formError.value = ''
  copiedFromName.value = ''
  editingId.value = item.id
  editingCategoryId.value = item.category_id
  form.value = { name: item.name, category_id: item.category_id, description: item.description || '', total_stock: item.total_stock }
  resetBorrowedPanel()
  drawerVisible.value = true
}

function openDuplicate(item: Item) {
  borrowedStock.value = 0
  editingId.value = undefined
  editingCategoryId.value = undefined
  formError.value = ''
  copiedFromName.value = item.name
  form.value = {
    name: '',
    category_id: item.category_id,
    description: item.description || '',
    total_stock: item.total_stock,
  }
  drawerVisible.value = true
  nextTick(() => nameInputRef.value?.focus())
}

async function save(continueAdding = false) {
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
    if (editingId.value) {
      const payload: { name: string; description: string; total_stock: number; category_id?: number } = {
        name: form.value.name,
        description: form.value.description,
        total_stock: form.value.total_stock,
      }
      if (form.value.category_id !== editingCategoryId.value) payload.category_id = form.value.category_id
      await api.patch(`/equipments/${editingId.value}`, payload)
      ElMessage.success('器材已保存')
      drawerVisible.value = false
    } else {
      await api.post('/equipments', form.value)
      page.value = 1
      if (state.value === 'disabled') state.value = ''
      if (continueAdding) {
        resetForm(true)
        ElMessage.success('已添加，可继续填写下一件')
        nextTick(() => nameInputRef.value?.focus())
      } else {
        ElMessage.success('器材已添加')
        drawerVisible.value = false
      }
    }
    await reloadSilently()
  } catch (reason) {
    formError.value = errorMessage(reason)
  } finally { saving.value = false }
}

function openImport() {
  importVisible.value = true
  importRows.value = []
  importError.value = ''
  importResult.value = ''
  importProgress.value = { done: 0, total: 0 }
  if (importFileRef.value) importFileRef.value.value = ''
}

function pickImportFile() {
  importFileRef.value?.click()
}

function downloadImportTemplate() {
  downloadCsv(`器材导入模板-${dateStamp()}.csv`, ['名称', '分类', '总库存', '描述'], [
    ['USB 数据线 Type-C', '电子 / 线材', 10, '1 米长，白色'],
    ['数字万用表', '测量工具', 5, '含表笔'],
  ])
}

function normalizeCategoryText(value: string) {
  return value.split('/').map(part => part.trim()).filter(Boolean).join(' / ')
}

function parseImportCsv(text: string) {
  importError.value = ''
  importResult.value = ''
  const table = parseCsv(text)
  if (!table.length) {
    importRows.value = []
    importError.value = '文件为空或无法解析，请确认是 UTF-8 编码的 CSV 文件'
    return
  }
  const header = table[0].map(cell => cell.trim())
  const hasHeader = header[0] === '名称' || header[0] === '器材名称' || header[0] === '器材'
  const dataRows = hasHeader ? table.slice(1) : table
  if (!dataRows.length) {
    importRows.value = []
    importError.value = '文件中没有可导入的数据行'
    return
  }
  if (dataRows.length > 500) {
    importRows.value = []
    importError.value = `单次最多导入 500 行，当前 ${dataRows.length} 行，请分批导入`
    return
  }
  const pathToId = new Map<string, number>()
  const nameToIds = new Map<string, number[]>()
  for (const row of activeCategories.value) {
    pathToId.set(row.path, row.category.id)
    const list = nameToIds.get(row.category.name) || []
    list.push(row.category.id)
    nameToIds.set(row.category.name, list)
  }
  const seenNames = new Map<string, number>()
  const startLine = hasHeader ? 2 : 1
  importRows.value = dataRows.map((cells, index) => {
    const name = (cells[0] ?? '').trim()
    const categoryText = (cells[1] ?? '').trim()
    const totalStockText = (cells[2] ?? '').trim()
    const description = (cells[3] ?? '').trim()
    const row: ImportRow = { line: index + startLine, name, categoryText, totalStockText, description }
    const errors: string[] = []
    if (!name) errors.push('名称为空')
    else if (name.length > 100) errors.push('名称超过 100 字')

    if (!categoryText) {
      errors.push('分类为空')
    } else {
      let categoryId = pathToId.get(normalizeCategoryText(categoryText))
      if (categoryId === undefined && !categoryText.includes('/')) {
        const candidates = nameToIds.get(categoryText) || []
        if (candidates.length === 1) categoryId = candidates[0]
        else if (candidates.length > 1) errors.push('分类名称不唯一，请填写完整路径')
      }
      if (categoryId === undefined) {
        if (!errors.some(item => item.startsWith('分类'))) errors.push('分类不存在或已停用')
      } else {
        row.categoryId = categoryId
      }
    }

    if (!/^\d+$/.test(totalStockText)) {
      errors.push('总库存需为非负整数')
    } else {
      const stock = Number(totalStockText)
      if (!Number.isSafeInteger(stock) || stock > 2147483647) errors.push('总库存超出范围')
      else row.totalStock = stock
    }
    if (description.length > 1000) errors.push('描述超过 1000 字')

    if (name) {
      const previous = seenNames.get(name)
      if (previous) row.warning = `与第 ${previous} 行名称相同`
      else seenNames.set(name, row.line)
    }
    if (errors.length) row.error = errors.join('；')
    return row
  })
}

async function onImportFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    parseImportCsv(await file.text())
  } catch {
    importRows.value = []
    importError.value = '读取文件失败，请确认是 UTF-8 编码的 CSV 文件'
  } finally {
    input.value = ''
  }
}

async function runImport() {
  if (importing.value) return
  const validRows = importValid.value
  if (!validRows.length) {
    importError.value = '没有可导入的有效行，请修正后重新选择文件'
    return
  }
  importing.value = true
  importError.value = ''
  importResult.value = ''
  importProgress.value = { done: 0, total: validRows.length }
  let success = 0
  const failures: string[] = []
  let processed = 0
  try {
    for (const row of validRows) {
      try {
        await api.post('/equipments', {
          name: row.name,
          category_id: row.categoryId,
          total_stock: row.totalStock,
          description: row.description,
        })
        success += 1
      } catch (reason) {
        failures.push(`第 ${row.line} 行「${row.name}」：${errorMessage(reason)}`)
      }
      processed += 1
      importProgress.value = { done: processed, total: validRows.length }
    }
    if (success > 0) {
      page.value = 1
      if (state.value === 'disabled') state.value = ''
      await reloadSilently()
    }
    if (failures.length) {
      importResult.value = `成功 ${success} 条，失败 ${failures.length} 条：${failures.slice(0, 5).join('；')}${failures.length > 5 ? ' 等' : ''}`
      ElMessage.warning(`导入完成：成功 ${success} 条，失败 ${failures.length} 条`)
    } else {
      ElMessage.success(`已导入 ${success} 条器材`)
      importVisible.value = false
    }
  } finally {
    importing.value = false
  }
}

onMounted(() => {
  loadCategories()
  loadItems()
  loadSummary()
})

</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>器材管理</h1>
        <p>点击器材名称或「编辑」按钮修改；列表中的 −/＋ 调整总库存（可借数量同步增减），开关用于启用或停用</p>
      </div>
      <div class="head-actions">
        <el-button @click="openImport">
          <el-icon><Upload /></el-icon>
          <span>批量导入</span>
        </el-button>
        <el-button :loading="exporting" @click="exportCsv">导出 CSV</el-button>
        <el-button type="primary" @click="openCreate">
          <el-icon><Plus /></el-icon>
          <span>新增器材</span>
        </el-button>
      </div>
    </div>

    <el-card shadow="never">
      <div class="filter-panel">
        <el-input v-model="keyword" clearable placeholder="输入名称立即搜索" class="filter-search">
          <template #prefix><el-icon><Search /></el-icon></template>
        </el-input>
        <div class="chips" role="group" aria-label="分类筛选">
          <button type="button" class="chip" :class="{ active: categoryId === undefined }" @click="selectCategory(undefined)">全部分类</button>
          <button v-for="row in activeCategories" :key="row.category.id" type="button" class="chip"
            :class="{ active: categoryId === row.category.id }" @click="selectCategory(row.category.id)">{{
              row.depth > 0 ? row.path : row.category.name }}</button>
        </div>
        <span class="chips-divider"></span>
        <div class="chips" role="group" aria-label="状态筛选">
          <button type="button" class="chip" :class="{ active: state === '' }" @click="setState('')">全部 <em>{{ summary.total }}</em></button>
          <button type="button" class="chip" :class="{ active: state === 'available' }" @click="setState('available')">可借 <em>{{ summary.available }}</em></button>
          <button type="button" class="chip" :class="{ active: state === 'out' }" @click="setState('out')">已借完 <em>{{ summary.out }}</em></button>
          <button type="button" class="chip" :class="{ active: state === 'disabled' }" @click="setState('disabled')">停用 <em>{{ summary.disabled }}</em></button>
        </div>
      </div>

      <div class="batch-bar desktop-only">
        <span class="batch-info">已选 {{ selectedRows.length }} 件</span>
        <el-button size="small" :loading="batchBusy === 'enable'" :disabled="!selectedRows.length || !!batchBusy"
          @click="batchSetStatus(1)">批量启用</el-button>
        <el-button size="small" :loading="batchBusy === 'disable'" :disabled="!selectedRows.length || !!batchBusy"
          @click="batchSetStatus(0)">批量停用</el-button>
      </div>

      <el-alert v-if="error" :title="error" type="error" show-icon class="message" />

      <div v-if="loading && !items.length" class="skeleton-wrap">
        <el-skeleton :rows="6" animated />
      </div>
      <template v-else>
        <el-table ref="tableRef" v-loading="loading" :data="items" row-key="id" class="desktop-only inventory-table"
          @selection-change="handleSelectionChange">
          <el-table-column type="selection" width="42" />
          <el-table-column label="器材" min-width="250">
            <template #default="{ row }">
              <button type="button" class="item-name item-name-btn" :title="`编辑 ${row.name}`"
                @click="openEdit(row)">{{ row.name }}</button>
              <div class="item-desc">{{ row.description || '暂无描述' }}</div>
            </template>
          </el-table-column>
          <el-table-column label="分类" width="110">
            <template #default="{ row }"><span class="category-text">{{ row.category?.name || '未分类' }}</span></template>
          </el-table-column>
          <el-table-column label="可借 / 总库存" width="200">
            <template #default="{ row }">
              <div class="stock-editor" @click.stop>
                <button type="button" class="step-btn" :disabled="!!rowBusy[row.id] || row.available_stock === 0"
                  title="总库存减 1，可借数量同步减少" aria-label="减少总库存" @click="adjustStock(row, -1)">−</button>
                <div class="stock-numbers">
                  <strong :class="{ zero: row.available_stock === 0 }">{{ row.available_stock }}</strong>
                  <span>/ {{ row.total_stock }}</span>
                </div>
                <button type="button" class="step-btn" :disabled="!!rowBusy[row.id]"
                  title="总库存加 1，可借数量同步增加" aria-label="增加总库存" @click="adjustStock(row, 1)">+</button>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="借出中" width="86" align="center">
            <template #default="{ row }">
              <strong :class="{ zero: row.total_stock - row.available_stock === 0 }">
                {{ row.total_stock - row.available_stock }}
              </strong>
            </template>
          </el-table-column>
          <el-table-column label="启用" width="84">
            <template #default="{ row }">
              <span class="switch-wrap" @click.stop>
                <el-switch :model-value="row.status === 1" :loading="!!rowBusy[row.id]"
                  :before-change="() => toggleStatus(row)" />
              </span>
            </template>
          </el-table-column>
          <el-table-column width="140" align="right">
            <template #default="{ row }">
              <el-button link type="primary" size="small" :aria-label="`编辑 ${row.name}`"
                @click.stop="openEdit(row)">编辑</el-button>
              <el-button link size="small" :aria-label="`复制新增 ${row.name}`" title="带入分类、描述与总库存，名称需重新填写"
                @click.stop="openDuplicate(row)">复制新增</el-button>
            </template>
          </el-table-column>
          <template #empty>
            <div class="empty-state">
              <el-icon :size="32"><Box /></el-icon>
              <p>{{ hasFilter ? '没有符合条件的器材' : '还没有器材，点右上角新增第一件吧' }}</p>
            </div>
          </template>
        </el-table>

        <div class="mobile-list mobile-only">
          <div v-if="!items.length" class="empty-state">
            <el-icon :size="32"><Box /></el-icon>
            <p>{{ hasFilter ? '没有符合条件的器材' : '还没有器材，点右上角新增第一件吧' }}</p>
          </div>
          <div v-for="item in items" :key="item.id" class="m-card">
            <div class="m-card-top">
              <div class="m-card-title">
                <button type="button" class="m-card-name-btn" :title="`编辑 ${item.name}`"
                  @click="openEdit(item)">{{ item.name }}</button>
                <span>{{ item.description || '暂无描述' }}</span>
              </div>
              <span class="switch-wrap" @click.stop>
                <el-switch :model-value="item.status === 1" :loading="!!rowBusy[item.id]"
                  :before-change="() => toggleStatus(item)" />
              </span>
            </div>
            <div class="m-card-meta">
              <span class="category-text">{{ item.category?.name || '未分类' }}</span>
              <div class="stock-editor" @click.stop>
                <button type="button" class="step-btn" :disabled="!!rowBusy[item.id] || item.available_stock === 0"
                  title="总库存减 1，可借数量同步减少" aria-label="减少总库存" @click="adjustStock(item, -1)">−</button>
                <div class="stock-numbers">
                  <span class="stock-label">可借</span>
                  <strong :class="{ zero: item.available_stock === 0 }">{{ item.available_stock }}</strong>
                  <span>/ {{ item.total_stock }}</span>
                </div>
                <button type="button" class="step-btn" :disabled="!!rowBusy[item.id]"
                  title="总库存加 1，可借数量同步增加" aria-label="增加总库存" @click="adjustStock(item, 1)">+</button>
              </div>
            </div>
            <div class="m-card-actions">
              <el-button link type="primary" size="small" :aria-label="`编辑 ${item.name}`"
                @click.stop="openEdit(item)">编辑</el-button>
              <el-button link size="small" :aria-label="`复制新增 ${item.name}`" title="带入分类、描述与总库存，名称需重新填写"
                @click.stop="openDuplicate(item)">复制新增</el-button>
            </div>
          </div>
        </div>

        <TablePagination v-model:page="page" v-model:page-size="pageSize" :total="total" @change="loadItems()" />
      </template>
    </el-card>

    <el-drawer v-model="drawerVisible" :title="editingId ? '编辑器材' : '新增器材'" size="min(460px, 100vw)"
      :close-on-click-modal="!saving" :show-close="!saving">
      <div v-if="editingId" class="drawer-meta">
        <div><span>编号</span><strong>#{{ editingId }}</strong></div>
        <div><span>已借出</span><strong>{{ borrowedStock }} 件</strong></div>
        <div><span>保存后可借</span><strong>{{ previewAvailable }} 件</strong></div>
      </div>
      <div v-if="editingId" class="borrowed-panel">
        <el-button v-if="borrowedStock > 0" link type="primary" size="small" @click="toggleBorrowedList">
          {{ showBorrowed ? '收起在借明细' : `查看在借明细（${borrowedStock} 件）` }}
        </el-button>
        <template v-if="showBorrowed">
          <div v-if="borrowedLoading" class="borrowed-hint">正在加载在借明细…</div>
          <div v-else-if="borrowedError" class="borrowed-hint error">{{ borrowedError }}</div>
          <div v-else-if="!borrowedLines.length" class="borrowed-hint">当前没有在借记录</div>
          <ul v-else class="borrowed-list">
            <li v-for="line in borrowedLines" :key="`${line.order_id}-${line.username}`">
              <span class="borrowed-user">{{ line.user_name }}（{{ line.username }}）</span>
              <span>借 {{ line.borrow_qty }} · 已还 {{ line.returned_qty }} · 未还 {{ line.borrow_qty - line.returned_qty }}</span>
              <span>应还 {{ line.due_date ? formatShort(line.due_date) : '未设置' }}</span>
            </li>
          </ul>
        </template>
      </div>
      <el-alert v-if="formError" :title="formError" type="error" show-icon class="message" />
      <p v-if="copiedFromName" class="copy-hint">已带入「{{ copiedFromName }}」的分类、描述和总库存，名称需重新填写。</p>
      <el-form label-position="top" :disabled="saving" @submit.prevent>
        <el-form-item label="器材名称" required>
          <el-input ref="nameInputRef" v-model="form.name" maxlength="100" placeholder="例如：USB 数据线 Type-C"
            @keyup.enter="save(false)" />
        </el-form-item>
        <div class="form-row">
          <el-form-item label="分类" required>
            <el-select v-model="form.category_id" placeholder="请选择分类" style="width: 100%">
              <el-option v-for="row in formCategories" :key="row.category.id"
                :label="row.category.status === 0 ? `${row.path}（已停用）` : row.path" :value="row.category.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="总库存" required>
            <el-input-number v-model="form.total_stock" :min="0" :step="1" :precision="0" step-strictly style="width: 100%" />
          </el-form-item>
        </div>
        <p v-if="editingId" class="form-hint">已借出 {{ borrowedStock }} 件，总库存不能少于该数量</p>
        <el-form-item label="描述" class="desc-item">
          <el-input v-model="form.description" type="textarea" :rows="3" maxlength="1000"
            placeholder="规格、配件、存放位置等（选填）" />
        </el-form-item>
      </el-form>
      <template #footer>
        <div class="drawer-footer">
          <template v-if="!editingId">
            <el-button :disabled="saving" @click="save(true)">保存并继续添加</el-button>
            <el-button type="primary" :loading="saving" @click="save(false)">保存</el-button>
          </template>
          <template v-else>
            <el-button :disabled="saving" @click="drawerVisible = false">取消</el-button>
            <el-button type="primary" :loading="saving" @click="save(false)">保存</el-button>
          </template>
        </div>
      </template>
    </el-drawer>

    <el-dialog v-model="importVisible" title="批量导入器材" width="min(780px, 94vw)"
      :close-on-click-modal="!importing" :close-on-press-escape="!importing" :show-close="!importing">
      <div class="import-body">
        <p class="import-note">
          CSV 需为 UTF-8 编码，列顺序为 <code>名称, 分类, 总库存, 描述</code>（描述可留空）；分类需与现有启用分类路径一致（如
          <code>电子 / 测量</code>，可在「器材分类」页查看），也可填写唯一的分类名称；单次最多导入 500 行。
        </p>
        <div class="import-actions">
          <el-button size="small" @click="downloadImportTemplate">下载模板</el-button>
          <el-button size="small" type="primary" plain :disabled="importing" @click="pickImportFile">选择 CSV 文件</el-button>
          <span v-if="importRows.length" class="import-file-name">已解析 {{ importRows.length }} 行</span>
        </div>
        <input ref="importFileRef" type="file" accept=".csv,text/csv" class="import-file-input" @change="onImportFileChange" />
        <el-alert v-if="importError" :title="importError" type="error" show-icon :closable="false" />
        <el-alert v-if="importResult" :title="importResult" type="warning" show-icon :closable="false" />
        <template v-if="importRows.length">
          <div class="import-summary">
            共解析 {{ importRows.length }} 行，可导入 <strong>{{ importValid.length }}</strong> 条，错误
            <strong>{{ importInvalidCount }}</strong> 条（错误行不会提交）
          </div>
          <el-table :data="importRows" max-height="260" size="small" class="import-table">
            <el-table-column prop="line" label="行" width="52" />
            <el-table-column prop="name" label="名称" min-width="130" show-overflow-tooltip />
            <el-table-column prop="categoryText" label="分类" min-width="120" show-overflow-tooltip />
            <el-table-column prop="totalStockText" label="总库存" width="72" />
            <el-table-column prop="description" label="描述" min-width="130" show-overflow-tooltip />
            <el-table-column label="校验" min-width="150" show-overflow-tooltip>
              <template #default="{ row }">
                <span v-if="row.error" class="import-error">{{ row.error }}</span>
                <span v-else-if="row.warning" class="import-warning">{{ row.warning }}</span>
                <span v-else class="import-ok">可导入</span>
              </template>
            </el-table-column>
          </el-table>
        </template>
      </div>
      <template #footer>
        <div class="drawer-footer">
          <el-button :disabled="importing" @click="importVisible = false">取消</el-button>
          <el-button type="primary" :loading="importing" :disabled="!importValid.length" @click="runImport">
            {{ importing ? `正在导入 ${importProgress.done}/${importProgress.total}` : `导入 ${importValid.length || ''} 条有效数据` }}
          </el-button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.batch-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin: 4px 0 12px;
}

.batch-info {
  font-size: 12px;
  color: var(--app-muted);
  margin-right: 2px;
}

.filter-panel {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-bottom: 4px;
}

.filter-search {
  width: 230px;
}

.chips {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.chips-divider {
  width: 1px;
  height: 18px;
  background: var(--app-divider-strong);
}

.chip {
  height: 30px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: transparent;
  color: var(--app-text-muted);
  font: inherit;
  font-size: 13px;
  line-height: 28px;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.chip em {
  margin-left: 4px;
  font-style: normal;
  font-size: 12px;
  color: var(--app-text-faint);
}

.chip:hover {
  background: var(--app-surface-muted);
  color: var(--app-text-secondary);
}

.chip.active {
  background: var(--app-primary-soft);
  color: var(--app-primary);
  font-weight: 600;
}

.chip.active em {
  color: var(--app-primary-muted);
}

.inventory-table :deep(.el-table__row) {
  cursor: pointer;
}

.inventory-table :deep(td.el-table__cell) {
  padding: 10px 0;
}

.item-name {
  font-weight: 600;
  color: var(--app-text);
  line-height: 1.45;
}

.item-name-btn {
  display: inline;
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  font-size: inherit;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}

.item-name-btn:hover,
.item-name-btn:focus-visible {
  color: var(--app-primary);
  text-decoration: underline;
}

.copy-hint {
  margin: 0 0 12px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--app-primary-soft);
  color: var(--app-primary);
  font-size: 12px;
  line-height: 1.5;
}

.item-desc {
  margin-top: 1px;
  font-size: 12px;
  color: var(--app-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.category-text {
  font-size: 13px;
  color: var(--app-text-muted);
}

.stock-editor {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.step-btn {
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid var(--app-border-strong);
  border-radius: 8px;
  background: var(--app-surface);
  color: var(--app-text-secondary);
  font-size: 16px;
  line-height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.step-btn:hover:not(:disabled) {
  background: var(--app-primary-soft);
  border-color: var(--app-primary-border);
  color: var(--app-primary);
}

.step-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.stock-numbers {
  min-width: 58px;
  display: inline-flex;
  align-items: baseline;
  justify-content: center;
  gap: 3px;
  font-size: 13px;
  color: var(--app-muted);
  white-space: nowrap;
}

.stock-numbers strong {
  font-size: 15px;
  color: var(--app-primary);
}

.stock-numbers strong.zero {
  color: var(--app-danger);
}

.stock-label {
  font-size: 12px;
}

.switch-wrap {
  display: inline-flex;
}

.skeleton-wrap {
  padding: 8px 0;
}

.empty-state {
  padding: 28px 0;
  color: var(--app-muted);
  line-height: 1.6;
}

.empty-state .el-icon {
  color: var(--app-text-disabled);
}

.empty-state p {
  margin: 6px 0 0;
  font-size: 13px;
}

.mobile-list {
  min-height: 40px;
}

.m-card {
  padding: 12px;
  margin-bottom: 10px;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: var(--app-surface);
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

.m-card-name-btn {
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--app-text);
  text-align: left;
  cursor: pointer;
}

.m-card-name-btn:hover,
.m-card-name-btn:focus-visible {
  color: var(--app-primary);
  text-decoration: underline;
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
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 10px;
}

.m-card-actions {
  display: flex;
  justify-content: flex-end;
  gap: 4px;
  margin-top: 4px;
}

.table-footer {
  padding-top: 14px;
}

.drawer-meta {
  display: flex;
  gap: 8px;
  margin-bottom: 16px;
}

.drawer-meta > div {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--app-surface-muted);
}

.drawer-meta span {
  font-size: 12px;
  color: var(--app-muted);
}

.drawer-meta strong {
  font-size: 14px;
  color: var(--app-primary);
}

.borrowed-panel {
  margin: -6px 0 14px;
}

.borrowed-hint {
  margin-top: 6px;
  font-size: 12px;
  color: var(--app-muted);
}

.borrowed-hint.error {
  color: var(--app-danger-text);
}

.borrowed-list {
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.borrowed-list li {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  padding: 8px 10px;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-surface-soft);
  font-size: 12px;
  color: var(--app-text-tertiary);
}

.borrowed-user {
  color: var(--app-primary);
  font-weight: 600;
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
  margin: -6px 0 14px;
  font-size: 12px;
  line-height: 1.4;
  color: var(--app-muted);
}

.desc-item {
  margin-bottom: 0;
}

.import-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.import-note {
  margin: 0;
  font-size: 13px;
  line-height: 1.65;
  color: var(--app-muted);
}

.import-note code {
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--app-surface-muted);
  font-size: 12px;
  color: var(--app-text-secondary);
}

.import-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.import-file-name {
  font-size: 12px;
  color: var(--app-muted);
}

.import-file-input {
  display: none;
}

.import-summary {
  font-size: 13px;
  color: var(--app-text-secondary);
}

.import-error {
  color: var(--app-danger-text);
}

.import-warning {
  color: var(--app-warning-text);
}

.import-ok {
  color: var(--app-success-text);
}

.drawer-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

@media (max-width: 768px) {
  .filter-search {
    flex: 1 1 100%;
    width: auto;
  }

  .chips {
    flex-wrap: nowrap;
    overflow-x: auto;
    max-width: 100%;
    padding-bottom: 2px;
    scrollbar-width: none;
  }

  .chips::-webkit-scrollbar {
    display: none;
  }

  .chips-divider {
    display: none;
  }

  .chip {
    flex-shrink: 0;
  }

  .form-row {
    flex-direction: column;
    gap: 0;
  }
}
</style>
