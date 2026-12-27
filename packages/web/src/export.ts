import { formatShort, orderStatusText, type OrderSummary } from './order'

export interface DateRange {
  start?: string
  end?: string
}

export function inDateRange(value: string | null | undefined, range: DateRange) {
  if (!value) return false
  const time = new Date(value).getTime()
  if (Number.isNaN(time)) return false
  if (range.start) {
    const start = new Date(`${range.start}T00:00:00`).getTime()
    if (time < start) return false
  }
  if (range.end) {
    const end = new Date(`${range.end}T23:59:59.999`).getTime()
    if (time > end) return false
  }
  return true
}

function lineState(orderStatus: number, remaining: number) {
  if (orderStatus === 0 || orderStatus === 4) return '未借出'
  if (remaining > 0) return '未还完'
  return '已还清'
}

export const BORROW_DETAIL_HEADERS = [
  '订单号', '借用人', '学号/工号', '订单状态', '提交时间', '审批时间', '应还时间',
  '器材名称', '借用数量', '已还数量', '未还数量', '明细状态', '备注',
]

export function buildBorrowDetailRows(orders: OrderSummary[]) {
  const rows: Array<Array<unknown>> = []
  for (const order of orders) {
    for (const line of order.items) {
      const remaining = Math.max(line.borrow_qty - line.returned_qty, 0)
      rows.push([
        order.id,
        order.user_name,
        order.username,
        orderStatusText(order.status),
        formatShort(order.submit_at),
        formatShort(order.confirm_at),
        formatShort(order.due_date),
        line.item_name,
        line.borrow_qty,
        line.returned_qty,
        remaining,
        lineState(order.status, remaining),
        order.remark || '',
      ])
    }
  }
  return rows
}
