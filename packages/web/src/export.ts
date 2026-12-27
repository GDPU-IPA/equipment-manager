import { conditionText, formatShort, orderStatusText, type OrderDetail, type OrderSummary } from './order'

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

export const SINGLE_ORDER_HEADERS = [
  '订单号', '借用人', '学号/工号', '订单状态', '提交时间', '审批管理员', '应还时间',
  '器材名称', '借用数量', '已归还数量', '明细状态', '归还流水', '订单备注',
]

function recordText(record: OrderDetail['return_records'][number]) {
  const parts = [`${formatShort(record.return_at)} 归还 ${record.return_qty} 件（${conditionText(record.item_condition)}）`]
  if (record.admin?.username) parts.push(`登记：${record.admin.username}`)
  if (record.remark) parts.push(`备注：${record.remark}`)
  if (record.is_void) {
    const info = [record.void_reason, record.voided_by?.username ? `作废人：${record.voided_by.username}` : '']
      .filter(Boolean)
      .join('，')
    parts.push(`已作废${info ? `（${info}）` : ''}`)
  }
  return parts.join(' ')
}

export function buildSingleOrderRows(detail: OrderDetail) {
  const borrower = detail.user_info?.name || detail.user_info?.username || ''
  const admin = detail.admin_info ? (detail.admin_info.name || detail.admin_info.username) : ''
  return detail.items.map((line) => {
    const flow = detail.return_records
      .filter(record => record.item_id === line.item_id)
      .map(recordText)
      .join('；')
    return [
      detail.id,
      borrower,
      detail.user_info?.username || '',
      orderStatusText(detail.status),
      formatShort(detail.submit_at),
      admin,
      formatShort(detail.due_date),
      line.item_name,
      line.borrow_qty,
      line.returned_qty,
      line.status_text,
      flow,
      detail.remark || '',
    ]
  })
}

export interface ReturnRecordItem {
  id: number
  order_id: number
  item_id: number
  item_name: string
  return_qty: number
  item_condition: number
  return_at: string
  admin_name: string
  remark: string | null
  is_void: number
  void_reason: string | null
  void_at: string | null
  void_by_name: string | null
  user_name: string
  username: string
}

export const RETURN_RECORD_HEADERS = [
  '订单号', '借用人', '学号/工号', '器材名称', '归还数量', '器材状况', '归还时间',
  '登记管理员', '备注', '流水状态', '作废原因', '作废人', '作废时间',
]

export function buildReturnRecordRows(records: ReturnRecordItem[]) {
  return records.map(record => [
    record.order_id,
    record.user_name,
    record.username,
    record.item_name,
    record.return_qty,
    conditionText(record.item_condition),
    formatShort(record.return_at),
    record.admin_name,
    record.remark || '',
    record.is_void ? '已作废' : '有效',
    record.is_void ? (record.void_reason || '') : '',
    record.is_void ? (record.void_by_name || '') : '',
    record.is_void ? formatShort(record.void_at) : '',
  ])
}
