export interface OrderSummary {
  id: number
  user_id: number
  status: number
  submit_at: string
  confirm_at: string | null
  due_date: string | null
  last_return_at: string | null
  remark: string | null
  username: string
  user_name: string
  items: Array<{
    item_id: number
    item_name: string
    borrow_qty: number
    returned_qty: number
    available_stock: number
    total_stock: number
    item_status: number
  }>
}

export interface OrderCounts {
  all: number
  pending: number
  borrowed: number
  returned: number
  cancelled: number
  overdue: number
}

export interface OrderListData {
  list: OrderSummary[]
  page: number
  pageSize: number
  total: number
  scope: Scope
  counts: OrderCounts
}

export interface OrderDetail {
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
    available_stock: number
    total_stock: number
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
    admin?: { username: string } | null
    voided_by?: { username: string } | null
  }>
}

export type Scope = 'all' | 'pending' | 'borrowed' | 'overdue' | 'returned' | 'cancelled'

export type OrderDateField = 'submit' | 'due'

export const ORDER_STATUS: Record<number, string> = {
  0: '待审批', 1: '借用中', 2: '部分归还', 3: '已结清', 4: '已取消',
}

export const CONDITION: Record<number, string> = { 1: '完好', 2: '磨损', 3: '损坏' }

export const SCOPES: Array<{ key: Scope; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'pending', label: '待审批' },
  { key: 'borrowed', label: '借出中' },
  { key: 'overdue', label: '已逾期' },
  { key: 'returned', label: '已结清' },
  { key: 'cancelled', label: '已取消' },
]

export const QUICK_DUES = [1, 3, 7, 14]

function pad(value: number) {
  return String(value).padStart(2, '0')
}

export function formatShort(value: string | null) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function relativeTime(value: string) {
  const diff = Date.now() - new Date(value).getTime()
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`
  return formatShort(value)
}

export function isOrderOverdue(order: { due_date: string | null; status: number }) {
  return (order.status === 1 || order.status === 2)
    && !!order.due_date && new Date(order.due_date).getTime() < Date.now()
}

export function overdueText(dueDate: string | null) {
  if (!dueDate) return '已逾期'
  const days = Math.floor((Date.now() - new Date(dueDate).getTime()) / 86_400_000)
  return days >= 1 ? `已逾期 ${days} 天` : '已逾期'
}

export function isLateReturn(dueDate: string | null, returnedAt: string | null) {
  if (!dueDate || !returnedAt) return false
  const due = new Date(dueDate).getTime()
  const returned = new Date(returnedAt).getTime()
  if (Number.isNaN(due) || Number.isNaN(returned)) return false
  return returned - due > 60_000
}

// 已还清订单的归还时机文案：提前 / 按时 / 逾期归还
export function returnTimingText(dueDate: string | null, returnedAt: string | null) {
  if (!dueDate || !returnedAt) return ''
  const due = new Date(dueDate).getTime()
  const returned = new Date(returnedAt).getTime()
  if (Number.isNaN(due) || Number.isNaN(returned)) return ''
  const diff = due - returned
  if (diff >= 0) {
    if (diff < 3_600_000) return '按时归还'
    const hours = Math.round(diff / 3_600_000)
    if (hours >= 20) return `提前 ${Math.max(1, Math.round(diff / 86_400_000))} 天归还`
    return `提前 ${Math.max(1, hours)} 小时归还`
  }
  const late = -diff
  if (late < 60_000) return '按时归还'
  if (late < 3_600_000) return '逾期归还'
  if (late < 86_400_000) return `逾期 ${Math.max(1, Math.ceil(late / 3_600_000))} 小时归还`
  return `逾期 ${Math.max(1, Math.round(late / 86_400_000))} 天归还`
}

// 结清订单补上实际归还时间与时机，避免只看到应还时间造成“未到期/已逾期却已结清”的误读
export function returnInfoText(order: Pick<OrderSummary, 'status' | 'due_date' | 'last_return_at'>) {
  const { status, due_date, last_return_at } = order
  if (!last_return_at) return ''
  if (status === 3) {
    const timing = returnTimingText(due_date, last_return_at)
    return `已于 ${formatShort(last_return_at)} 归还${timing ? `（${timing}）` : ''}`
  }
  if (status === 2) return `最近归还 ${formatShort(last_return_at)}`
  return ''
}

// 未到期订单的剩余时间提示，逾期或未设置返回空
export function remainingHint(dueDate: string | null) {
  if (!dueDate) return ''
  const diff = new Date(dueDate).getTime() - Date.now()
  if (!(diff > 0)) return ''
  const hours = diff / 3_600_000
  if (hours >= 24) return `还剩 ${Math.floor(hours / 24)} 天`
  return `还剩 ${Math.max(1, Math.ceil(hours))} 小时`
}

export function orderStatusText(value: number) {
  return ORDER_STATUS[value] || `状态 ${value}`
}

export function statusTagType(value: number): 'warning' | 'primary' | 'success' | 'info' | 'danger' {
  if (value === 0) return 'warning'
  if (value === 1 || value === 2) return 'primary'
  if (value === 3) return 'success'
  return 'info'
}

export function conditionText(value: number) {
  return CONDITION[value] || `状态 ${value}`
}

export function conditionTagType(value: number): 'success' | 'warning' | 'danger' {
  if (value === 1) return 'success'
  if (value === 2) return 'warning'
  return 'danger'
}

export function dueAfterDays(days: number) {
  const date = new Date(Date.now() + days * 86_400_000)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function disableInvalidDueDate(date: Date) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const max = new Date()
  max.setFullYear(max.getFullYear() + 10)
  return date.getTime() < today.getTime() || date.getTime() > max.getTime()
}
