export interface CategoryNode {
  id: number
  parent_id: number
  name: string
  sort_order: number
  status?: number
}

export interface CategoryTreeRow<T extends CategoryNode> {
  category: T
  depth: number
  path: string
}

export function flattenCategoryTree<T extends CategoryNode>(categories: T[]): Array<CategoryTreeRow<T>> {
  const ids = new Set(categories.map(cat => cat.id))
  const children = new Map<number, T[]>()
  for (const cat of categories) {
    const list = children.get(cat.parent_id) || []
    list.push(cat)
    children.set(cat.parent_id, list)
  }
  for (const list of children.values()) {
    list.sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
  }

  const result: Array<CategoryTreeRow<T>> = []
  const seen = new Set<number>()
  const visit = (cat: T, depth: number, prefix: string) => {
    if (seen.has(cat.id)) return
    seen.add(cat.id)
    const path = prefix ? `${prefix} / ${cat.name}` : cat.name
    result.push({ category: cat, depth, path })
    for (const child of children.get(cat.id) || []) visit(child, depth + 1, path)
  }
  const roots = categories
    .filter(cat => cat.parent_id === 0 || !ids.has(cat.parent_id))
    .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
  for (const root of roots) visit(root, 0, '')
  for (const cat of categories) {
    if (!seen.has(cat.id)) visit(cat, 0, '')
  }
  return result
}
