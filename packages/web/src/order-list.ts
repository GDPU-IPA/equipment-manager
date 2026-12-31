import { onMounted, onUnmounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api, errorMessage, type ApiResponse } from './api'
import type { DateRangeValue } from './date-range'
import type { OrderCounts, OrderDateField, OrderListData, OrderSummary, Scope } from './order'

const EMPTY_COUNTS: OrderCounts = { all: 0, pending: 0, borrowed: 0, returned: 0, cancelled: 0, overdue: 0 }

export function useOrderList(options: { mine?: boolean; isBusy?: () => boolean } = {}) {
  const scope = ref<Scope>('all')
  const scopeChosen = ref(false)
  const dateRange = ref<DateRangeValue>(null)
  const dateField = ref<OrderDateField>('submit')
  const keyword = ref('')
  const counts = ref<OrderCounts>({ ...EMPTY_COUNTS })
  const orders = ref<OrderSummary[]>([])
  const page = ref(1)
  const pageSize = ref(10)
  const total = ref(0)
  const loading = ref(false)
  const error = ref('')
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
          ...(keyword.value.trim() ? { q: keyword.value.trim() } : {}),
          ...(dateRange.value ? { start: dateRange.value[0], end: dateRange.value[1] } : {}),
          ...(dateField.value !== 'submit' ? { date_field: dateField.value } : {}),
          ...(options.mine ? { mine: '1' } : {}),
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
    void loadOrders()
  }

  watch(dateRange, () => {
    page.value = 1
    void loadOrders()
  })

  watch(dateField, () => {
    page.value = 1
    void loadOrders()
  })

  let keywordTimer: number | undefined
  watch(keyword, () => {
    window.clearTimeout(keywordTimer)
    keywordTimer = window.setTimeout(() => {
      page.value = 1
      void loadOrders()
    }, 300)
  })
  onUnmounted(() => window.clearTimeout(keywordTimer))

  function lockScope() {
    scopeChosen.value = true
  }

  const cancellingId = ref<number | null>(null)
  const confirmingId = ref<number | null>(null)
  async function cancelOrder(
    order: OrderSummary,
    options: { title: string; message: string; confirmText: string; successText: string },
  ) {
    if (cancellingId.value !== null || confirmingId.value !== null) return
    confirmingId.value = order.id
    try {
      await ElMessageBox.confirm(options.message, options.title, {
        confirmButtonText: options.confirmText,
        cancelButtonText: '再想想',
        type: 'warning',
      })
    } catch {
      return
    } finally {
      confirmingId.value = null
    }
    cancellingId.value = order.id
    try {
      await api.patch(`/borrows/${order.id}/cancel`)
      ElMessage.success(options.successText)
      lockScope()
      await loadOrders(true)
    } catch (reason) {
      ElMessage.error(errorMessage(reason))
    } finally {
      cancellingId.value = null
    }
  }

  // 页面可见时每 30 秒静默刷新一次；展开面板/抽屉、提交中或页面在后台时跳过
  const AUTO_REFRESH_MS = 30_000
  let autoRefreshTimer: number | undefined
  function autoRefreshTick() {
    if (document.visibilityState !== 'visible') return
    if (loading.value || cancellingId.value !== null || confirmingId.value !== null) return
    if (options.isBusy?.()) return
    void loadOrders(true)
  }
  function handleVisibilityChange() {
    if (document.visibilityState === 'visible') autoRefreshTick()
  }
  onMounted(() => {
    autoRefreshTimer = window.setInterval(autoRefreshTick, AUTO_REFRESH_MS)
    document.addEventListener('visibilitychange', handleVisibilityChange)
  })
  onUnmounted(() => {
    if (autoRefreshTimer !== undefined) window.clearInterval(autoRefreshTimer)
    document.removeEventListener('visibilitychange', handleVisibilityChange)
  })

  return {
    scope, scopeChosen, dateRange, dateField, keyword, counts, orders, page, pageSize, total, loading, error, cancellingId,
    loadOrders, selectScope, lockScope, cancelOrder,
  }
}
