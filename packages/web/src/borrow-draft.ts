export interface BorrowDraftLine {
  item_id: number
  name: string
  available_stock: number
  borrow_qty: number
}

export interface BorrowDraft {
  items: BorrowDraftLine[]
  remark: string
}

export function borrowDraftKey(userId: number | string) {
  return `borrow-draft:${userId}`
}

export function saveBorrowDraft(userId: number | string, draft: BorrowDraft) {
  try {
    sessionStorage.setItem(borrowDraftKey(userId), JSON.stringify(draft))
  } catch {
    // sessionStorage 不可用时忽略，借用页会从空清单开始
  }
}

export function takeBorrowDraft(userId: number | string): BorrowDraft | null {
  const key = borrowDraftKey(userId)
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw) return null
    sessionStorage.removeItem(key)
    const parsed = JSON.parse(raw) as Partial<BorrowDraft>
    if (!parsed || !Array.isArray(parsed.items)) return null
    const items = parsed.items
      .filter((line): line is BorrowDraftLine => {
        if (!line || typeof line !== 'object') return false
        const entry = line as Partial<BorrowDraftLine>
        return Number.isInteger(entry.item_id) && (entry.item_id as number) > 0
          && typeof entry.name === 'string'
          && Number.isInteger(entry.available_stock) && (entry.available_stock as number) > 0
          && Number.isInteger(entry.borrow_qty) && (entry.borrow_qty as number) > 0
      })
      .map(line => ({ ...line, borrow_qty: Math.min(line.borrow_qty, line.available_stock) }))
    return { items, remark: typeof parsed.remark === 'string' ? parsed.remark : '' }
  } catch {
    try { sessionStorage.removeItem(key) } catch { /* ignore */ }
    return null
  }
}
