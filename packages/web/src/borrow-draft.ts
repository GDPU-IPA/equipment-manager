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

// 与借用页本地暂存的购物车草稿共用 key 与数据结构：{ cart: CartLine[], remark }
export function borrowDraftKey(userId: number | string) {
  return `borrow-cart:${userId}`
}

export function saveBorrowDraft(userId: number | string, draft: BorrowDraft) {
  try {
    sessionStorage.setItem(borrowDraftKey(userId), JSON.stringify({ cart: draft.items, remark: draft.remark }))
  } catch {
    // sessionStorage 不可用时忽略，借用页会从空清单开始
  }
}
