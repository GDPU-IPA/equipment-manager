<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Search, ShoppingCart, CircleCheckFilled } from '@element-plus/icons-vue'
import { api, errorMessage, type ApiResponse, type PageData } from '../api'
import { currentUser } from '../session'
import { flattenCategoryTree } from '../categories'

interface Equipment {
  id: number
  name: string
  description: string | null
  total_stock: number
  available_stock: number
  status: number
  category?: { name: string } | null
}

interface Category {
  id: number
  parent_id: number
  name: string
  sort_order: number
}

interface CartLine {
  item_id: number
  name: string
  available_stock: number
  borrow_qty: number
}

interface SubmittedResult {
  id: number
  items: CartLine[]
  count: number
  remark: string
}

const router = useRouter()
const PAGE_SIZE = 12
const isAdmin = computed(() => currentUser.value?.role === 'admin')

const items = ref<Equipment[]>([])
const categories = ref<Category[]>([])
const keyword = ref('')
const categoryId = ref<number>()
const page = ref(1)
const total = ref(0)
const loading = ref(false)
const error = ref('')

const cart = ref<CartLine[]>([])
const remark = ref('')
const submitting = ref(false)
const submitError = ref('')
const cartOpen = ref(false)
const submitted = ref<SubmittedResult | null>(null)

const hasFilter = computed(() => Boolean(keyword.value.trim() || categoryId.value !== undefined))
const categoryRows = computed(() => flattenCategoryTree(categories.value))
const cartCount = computed(() => cart.value.reduce((sum, line) => sum + line.borrow_qty, 0))

function qtyOf(itemId: number) {
  return cart.value.find(line => line.item_id === itemId)?.borrow_qty || 0
}

async function loadCategories() {
  try {
    const { data } = await api.get<ApiResponse<Category[]>>('/categories')
    categories.value = data.data
  } catch (reason) { error.value = errorMessage(reason) }
}

let itemsReq = 0

function syncCartAvailability(list: Equipment[]) {
  if (!cart.value.length) return
  const byId = new Map(list.map(item => [item.id, item]))
  for (const line of [...cart.value]) {
    const current = byId.get(line.item_id)
    if (!current) continue
    line.available_stock = current.available_stock
    if (line.available_stock <= 0) {
      cart.value = cart.value.filter(entry => entry.item_id !== line.item_id)
    } else if (line.borrow_qty > line.available_stock) {
      line.borrow_qty = line.available_stock
    }
  }
}

async function refreshCartAvailability() {
  if (!cart.value.length) return
  const results = await Promise.all(cart.value.map(async line => {
    try {
      const { data } = await api.get<ApiResponse<Equipment>>(`/equipments/${line.item_id}`)
      return { itemId: line.item_id, item: data.data }
    } catch {
      return { itemId: line.item_id, item: null }
    }
  }))
  for (const { itemId, item } of results) {
    const line = cart.value.find(entry => entry.item_id === itemId)
    if (!line) continue
    if (!item || item.status !== 1 || item.available_stock <= 0) {
      cart.value = cart.value.filter(entry => entry.item_id !== itemId)
      continue
    }
    line.available_stock = item.available_stock
    if (line.borrow_qty > item.available_stock) line.borrow_qty = item.available_stock
  }
}

async function loadItems(silent = false) {
  const req = ++itemsReq
  if (!silent) loading.value = true
  if (!silent) error.value = ''
  try {
    const { data } = await api.get<ApiResponse<PageData<Equipment>>>('/equipments', {
      params: {
        page: page.value,
        pageSize: PAGE_SIZE,
        name: keyword.value.trim() || undefined,
        category_id: categoryId.value,
        state: 'available',
      },
    })
    if (req !== itemsReq) return
    if (!data.data.list.length && data.data.total > 0 && page.value > 1) {
      page.value = Math.ceil(data.data.total / PAGE_SIZE)
      return loadItems(silent)
    }
    items.value = data.data.list
    total.value = data.data.total
    syncCartAvailability(items.value)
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

let searchTimer: number | undefined
watch(keyword, () => {
  window.clearTimeout(searchTimer)
  searchTimer = window.setTimeout(() => {
    page.value = 1
    loadItems()
  }, 280)
})
onUnmounted(() => window.clearTimeout(searchTimer))

function selectCategory(id?: number) {
  categoryId.value = id
  page.value = 1
  loadItems()
}

function addToCart(item: Equipment) {
  submitError.value = ''
  const line = cart.value.find(entry => entry.item_id === item.id)
  if (line) {
    if (line.borrow_qty >= item.available_stock) {
      ElMessage.warning(`「${item.name}」当前最多可借 ${item.available_stock} 件`)
      return
    }
    line.borrow_qty += 1
    line.available_stock = item.available_stock
    return
  }
  cart.value.push({ item_id: item.id, name: item.name, available_stock: item.available_stock, borrow_qty: 1 })
}

function decreaseCart(itemId: number) {
  const line = cart.value.find(entry => entry.item_id === itemId)
  if (!line) return
  submitError.value = ''
  if (line.borrow_qty <= 1) cart.value = cart.value.filter(entry => entry.item_id !== itemId)
  else line.borrow_qty -= 1
}

function increaseCart(itemId: number) {
  const line = cart.value.find(entry => entry.item_id === itemId)
  if (!line) return
  submitError.value = ''
  if (line.borrow_qty >= line.available_stock) {
    ElMessage.warning(`「${line.name}」当前最多可借 ${line.available_stock} 件`)
    return
  }
  line.borrow_qty += 1
}

function removeLine(itemId: number) {
  submitError.value = ''
  cart.value = cart.value.filter(entry => entry.item_id !== itemId)
}

function clearCart() {
  cart.value = []
  remark.value = ''
  submitError.value = ''
  cartOpen.value = false
}

async function submitBorrow() {
  if (submitting.value) return
  submitError.value = ''
  if (cart.value.length === 0) {
    ElMessage.warning('请先选择要借用的器材')
    return
  }
  const snapshot = cart.value.map(line => ({ ...line }))
  const count = cartCount.value
  const note = remark.value.trim()
  submitting.value = true
  try {
    const { data } = await api.post<ApiResponse<{ id?: number }>>('/borrows', {
      items: snapshot.map(line => ({ item_id: line.item_id, borrow_qty: line.borrow_qty })),
      remark: note || undefined,
    })
    submitted.value = { id: Number(data.data?.id) || 0, items: snapshot, count, remark: note }
    cart.value = []
    remark.value = ''
    cartOpen.value = false
    ElMessage.success(`借用申请已提交（共 ${count} 件），等待管理员审批`)
  } catch (reason) {
    submitError.value = errorMessage(reason)
    await refreshCartAvailability()
    await loadItems(true)
  } finally {
    submitting.value = false
  }
}

function continueBorrow() {
  submitted.value = null
  loadItems()
}

function viewMyBorrows() {
  router.push('/my-borrows')
}

function draftKey() {
  const userId = currentUser.value?.id
  return userId ? `borrow-cart:${userId}` : ''
}

function persistDraft() {
  const key = draftKey()
  if (!key) return
  try {
    if (!cart.value.length && !remark.value.trim()) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, JSON.stringify({ cart: cart.value, remark: remark.value }))
  } catch {
    // 存储不可用或超额时忽略，不影响本次借用
  }
}

function restoreCartDraft() {
  const key = draftKey()
  if (!key) return
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw) return
    const parsed = JSON.parse(raw) as { cart?: unknown; remark?: unknown }
    if (!parsed || typeof parsed !== 'object') {
      sessionStorage.removeItem(key)
      return
    }
    const lines: CartLine[] = []
    if (Array.isArray(parsed.cart)) {
      for (const item of parsed.cart) {
        if (!item || typeof item !== 'object') continue
        const entry = item as Partial<CartLine>
        if (!Number.isInteger(entry.item_id) || (entry.item_id as number) <= 0) continue
        if (typeof entry.name !== 'string') continue
        if (!Number.isInteger(entry.borrow_qty) || (entry.borrow_qty as number) <= 0) continue
        lines.push({
          item_id: entry.item_id as number,
          name: entry.name,
          available_stock: Number.isInteger(entry.available_stock) ? (entry.available_stock as number) : 1,
          borrow_qty: entry.borrow_qty as number,
        })
      }
    }
    if (!lines.length && typeof parsed.remark !== 'string') {
      sessionStorage.removeItem(key)
      return
    }
    if (lines.length) {
      cart.value = lines
      void refreshCartAvailability()
    }
    if (typeof parsed.remark === 'string') remark.value = parsed.remark
  } catch {
    try { sessionStorage.removeItem(key) } catch { /* ignore */ }
  }
}

let draftTimer: number | undefined
watch([cart, remark], () => {
  window.clearTimeout(draftTimer)
  draftTimer = window.setTimeout(persistDraft, 300)
}, { deep: true })
onUnmounted(() => {
  window.clearTimeout(draftTimer)
  persistDraft()
})

onMounted(() => {
  loadCategories()
  loadItems()
  restoreCartDraft()
})
</script>

<template>
  <div class="page borrow-page">
    <div class="page-head">
      <div>
        <h1>器材借用</h1>
        <p>把需要的器材加入清单，一次提交，等管理员审批后领取</p>
      </div>
      <el-button @click="router.push('/my-borrows')">我的借用</el-button>
    </div>

    <template v-if="submitted">
      <section class="result-card">
        <span class="result-icon"><el-icon :size="34"><CircleCheckFilled /></el-icon></span>
        <h2>借用申请已提交</h2>
        <p>等待管理员审批，通过后按约定时间领取并归还器材</p>
        <div class="result-summary">
          <div class="result-row">
            <span>订单编号</span>
            <strong>#{{ submitted.id }}</strong>
          </div>
          <div class="result-row">
            <span>借用数量</span>
            <strong>{{ submitted.items.length }} 种 · 共 {{ submitted.count }} 件</strong>
          </div>
          <div v-for="line in submitted.items" :key="line.item_id" class="result-item">
            <span>{{ line.name }}</span>
            <strong>×{{ line.borrow_qty }}</strong>
          </div>
          <div v-if="submitted.remark" class="result-row result-note">
            <span>备注</span>
            <strong>{{ submitted.remark }}</strong>
          </div>
        </div>
        <div class="result-actions">
          <el-button @click="continueBorrow">继续借用</el-button>
          <el-button type="primary" @click="viewMyBorrows">{{ isAdmin ? '查看我的借用' : '查看借用进度' }}</el-button>
        </div>
      </section>
    </template>

    <template v-else>
    <div class="borrow-layout">
      <el-card shadow="never" class="browse-card">
        <div class="filter-panel">
          <el-input v-model="keyword" clearable placeholder="搜索器材名称" class="filter-search">
            <template #prefix><el-icon><Search /></el-icon></template>
          </el-input>
          <div class="chips" role="group" aria-label="分类筛选">
            <button type="button" class="chip" :class="{ active: categoryId === undefined }" @click="selectCategory(undefined)">全部分类</button>
            <button v-for="row in categoryRows" :key="row.category.id" type="button" class="chip"
              :class="{ active: categoryId === row.category.id }" @click="selectCategory(row.category.id)">{{
                row.depth > 0 ? row.path : row.category.name }}</button>
          </div>
        </div>

        <el-alert v-if="error" :title="error" type="error" show-icon class="message" />

        <div v-if="loading && !items.length" class="skeleton-wrap">
          <el-skeleton :rows="5" animated />
        </div>
        <template v-else>
          <div v-if="!items.length" class="empty-state">
            <el-icon :size="32"><ShoppingCart /></el-icon>
            <p>{{ hasFilter ? '没有符合条件的可借器材' : '暂时没有可借用的器材' }}</p>
          </div>
          <div v-else v-loading="loading" class="equipment-grid">
            <div v-for="item in items" :key="item.id" class="equipment-card" :class="{ picked: qtyOf(item.id) > 0 }">
              <div class="equip-top">
                <strong class="equip-name">{{ item.name }}</strong>
                <span class="equip-cat">{{ item.category?.name || '未分类' }}</span>
              </div>
              <p class="equip-desc">{{ item.description || '暂无描述' }}</p>
              <div class="equip-foot">
                <span class="equip-stock">可借 <strong>{{ item.available_stock }}</strong> / {{ item.total_stock }}</span>
                <div v-if="qtyOf(item.id) === 0" class="equip-add">
                  <el-button size="small" type="primary" plain @click="addToCart(item)">加入清单</el-button>
                </div>
                <div v-else class="cart-stepper">
                  <button type="button" class="step-btn" aria-label="减少数量" @click="decreaseCart(item.id)">−</button>
                  <strong>{{ qtyOf(item.id) }}</strong>
                  <button type="button" class="step-btn" aria-label="增加数量"
                    :disabled="qtyOf(item.id) >= item.available_stock" @click="addToCart(item)">+</button>
                </div>
              </div>
            </div>
          </div>

          <div class="table-footer">
            <el-pagination v-model:current-page="page" :page-size="PAGE_SIZE" :total="total"
              layout="total, prev, pager, next" background size="small"
              @current-change="() => loadItems()" />
          </div>
        </template>
      </el-card>

      <div v-if="cartOpen" class="cart-mask" @click="cartOpen = false"></div>
      <aside class="cart-panel" :class="{ open: cartOpen }">
        <div class="cart-head">
          <div class="cart-title">
            <strong>借用清单</strong>
            <span v-if="cart.length">{{ cart.length }} 种 · 共 {{ cartCount }} 件</span>
            <span v-else>还没有选择器材</span>
          </div>
          <div class="cart-head-actions">
            <el-button v-if="cart.length" link type="danger" size="small" @click="clearCart">清空</el-button>
            <button type="button" class="cart-close" aria-label="收起清单" @click="cartOpen = false">×</button>
          </div>
        </div>

        <div class="cart-body">
          <div v-if="!cart.length" class="cart-empty">
            <el-icon :size="30"><ShoppingCart /></el-icon>
            <p>在左侧挑选器材，点「加入清单」</p>
          </div>
          <div v-for="line in cart" :key="line.item_id" class="cart-line">
            <div class="cart-line-info">
              <strong>{{ line.name }}</strong>
              <span>可借 {{ line.available_stock }} 件</span>
            </div>
            <div class="cart-stepper">
              <button type="button" class="step-btn" aria-label="减少数量" @click="decreaseCart(line.item_id)">−</button>
              <strong>{{ line.borrow_qty }}</strong>
              <button type="button" class="step-btn" aria-label="增加数量"
                :disabled="line.borrow_qty >= line.available_stock" @click="increaseCart(line.item_id)">+</button>
            </div>
            <button type="button" class="cart-remove" aria-label="移除" @click="removeLine(line.item_id)">×</button>
          </div>
        </div>

        <div class="cart-foot">
          <el-alert v-if="submitError" :title="submitError" type="error" show-icon :closable="false" class="message" />
          <el-input v-model="remark" type="textarea" :rows="2" maxlength="255" show-word-limit
            placeholder="备注（选填），如用途、预计归还时间" class="cart-remark" />
          <el-button type="primary" class="cart-submit" :loading="submitting" :disabled="!cart.length" @click="submitBorrow">
            提交借用申请{{ cartCount ? `（共 ${cartCount} 件）` : '' }}
          </el-button>
          <p class="cart-tip">提交后由管理员审批，通过后按约定时间归还</p>
        </div>
      </aside>
    </div>

    <div v-if="cartCount > 0" class="mobile-cart-bar">
      <div class="bar-info">
        <strong>已选 {{ cartCount }} 件</strong>
        <span>{{ cart.length }} 种器材</span>
      </div>
      <el-button type="primary" @click="cartOpen = true">查看借用清单</el-button>
    </div>
    </template>
  </div>
</template>

<style scoped>
.borrow-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  gap: 16px;
  align-items: start;
}

.browse-card :deep(.el-card__body) {
  padding: 18px;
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
  color: var(--app-text-disabled);
}

.empty-state p {
  margin: 6px 0 0;
  font-size: 13px;
}

.equipment-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 12px;
  min-height: 60px;
}

.equipment-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 14px;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: var(--app-surface);
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.equipment-card:hover {
  border-color: var(--app-input-border);
  box-shadow: 0 2px 10px rgba(20, 43, 93, 0.05);
}

.equipment-card.picked {
  border-color: var(--app-primary-border);
  background: var(--app-surface-soft);
}

.equip-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.equip-name {
  font-size: 15px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--app-text);
}

.equip-cat {
  flex-shrink: 0;
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--app-surface-muted);
  color: var(--app-text-muted);
  font-size: 12px;
  line-height: 20px;
}

.equip-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--app-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.equip-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 6px;
}

.equip-stock {
  font-size: 12px;
  color: var(--app-muted);
  white-space: nowrap;
}

.equip-stock strong {
  font-size: 15px;
  color: var(--app-primary);
}

.cart-stepper {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.cart-stepper strong {
  min-width: 20px;
  text-align: center;
  font-size: 14px;
  color: var(--app-primary);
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

.cart-panel {
  position: sticky;
  top: 24px;
  display: flex;
  flex-direction: column;
  max-height: calc(100vh - 48px);
  border: 1px solid var(--app-border);
  border-radius: 14px;
  background: var(--app-surface);
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04);
  overflow: hidden;
}

.cart-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--app-divider);
}

.cart-title {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.cart-title strong {
  font-size: 15px;
  color: var(--app-text-strong);
}

.cart-title span {
  font-size: 12px;
  color: var(--app-muted);
}

.cart-head-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.cart-close {
  display: none;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 8px;
  background: var(--app-surface-muted);
  color: var(--app-text-tertiary);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}

.cart-body {
  flex: 1;
  min-height: 80px;
  overflow-y: auto;
  padding: 6px 16px;
}

.cart-empty {
  padding: 28px 0;
  text-align: center;
  color: var(--app-muted);
  font-size: 13px;
}

.cart-empty .el-icon {
  color: var(--app-text-disabled);
}

.cart-empty p {
  margin: 6px 0 0;
}

.cart-line {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 0;
  border-bottom: 1px solid var(--app-divider);
}

.cart-line:last-child {
  border-bottom: 0;
}

.cart-line-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.cart-line-info strong {
  font-size: 13px;
  font-weight: 600;
  color: var(--app-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cart-line-info span {
  font-size: 11px;
  color: var(--app-muted);
}

.cart-remove {
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--app-text-faint);
  font-size: 17px;
  line-height: 1;
  cursor: pointer;
  flex-shrink: 0;
}

.cart-remove:hover {
  background: var(--app-danger-soft);
  color: var(--app-danger);
}

.cart-foot {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 16px 14px;
  border-top: 1px solid var(--app-divider);
  background: var(--app-surface-soft);
}

.cart-remark :deep(.el-textarea__inner) {
  font-size: 13px;
}

.cart-submit {
  width: 100%;
}

.cart-tip {
  margin: 0;
  font-size: 12px;
  line-height: 1.4;
  color: var(--app-muted);
  text-align: center;
}

.cart-mask {
  display: none;
  position: fixed;
  inset: 0;
  z-index: 1990;
  background: rgba(15, 23, 42, 0.35);
}

.mobile-cart-bar {
  display: none;
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 1995;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px calc(10px + env(safe-area-inset-bottom));
  background: var(--app-surface);
  border-top: 1px solid var(--app-border);
  box-shadow: 0 -4px 16px rgba(16, 24, 40, 0.08);
}

.bar-info {
  display: flex;
  flex-direction: column;
  line-height: 1.35;
}

.bar-info strong {
  font-size: 14px;
  color: var(--app-primary);
}

.bar-info span {
  font-size: 12px;
  color: var(--app-muted);
}

.result-card {
  max-width: 520px;
  margin: 12px auto 0;
  padding: 32px 28px;
  border: 1px solid var(--app-border);
  border-radius: 16px;
  background: var(--app-surface);
  text-align: center;
  box-shadow: 0 6px 24px rgba(20, 43, 93, 0.06);
}

.result-icon {
  width: 64px;
  height: 64px;
  margin-bottom: 14px;
  border-radius: 50%;
  background: var(--app-success-soft);
  color: var(--app-success);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.result-card h2 {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  color: var(--app-text-strong);
}

.result-card > p {
  margin: 6px 0 20px;
  font-size: 13px;
  color: var(--app-muted);
}

.result-summary {
  margin-bottom: 20px;
  padding: 6px 14px;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: var(--app-surface-soft);
  text-align: left;
}

.result-row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--app-divider);
  font-size: 13px;
}

.result-row span {
  flex-shrink: 0;
  color: var(--app-muted);
}

.result-row strong {
  color: var(--app-text);
  text-align: right;
  overflow-wrap: anywhere;
}

.result-item {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 0 9px 12px;
  border-bottom: 1px solid var(--app-divider);
  font-size: 13px;
  color: var(--app-text-secondary);
}

.result-item strong {
  color: var(--app-primary);
}

.result-summary > :last-child {
  border-bottom: 0;
}

.result-actions {
  display: flex;
  justify-content: center;
  gap: 10px;
  flex-wrap: wrap;
}

.result-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}

@media (max-width: 768px) {
  .result-card {
    margin-top: 4px;
    padding: 26px 18px;
  }

  .result-actions :deep(.el-button) {
    flex: 1 1 140px;
  }
}

@media (max-width: 768px) {
  .borrow-layout {
    display: block;
  }

  .borrow-page {
    padding-bottom: 76px;
  }

  .browse-card :deep(.el-card__body) {
    padding: 14px;
  }

  .equipment-grid {
    grid-template-columns: 1fr;
    gap: 10px;
  }

  .cart-panel {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    top: auto;
    z-index: 1998;
    max-height: 82vh;
    border-radius: 18px 18px 0 0;
    border-bottom: 0;
    transform: translateY(105%);
    transition: transform 0.22s ease;
    padding-bottom: env(safe-area-inset-bottom);
  }

  .cart-panel.open {
    transform: translateY(0);
  }

  .cart-body {
    max-height: 34vh;
  }

  .cart-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .cart-mask {
    display: block;
  }

  .mobile-cart-bar {
    display: flex;
  }
}
</style>
