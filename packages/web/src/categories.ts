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

export function categoryDescendantIds<T extends CategoryNode>(categories: T[], rootId: number): Set<number> {
  const children = new Map<number, number[]>()
  for (const cat of categories) {
    if (cat.parent_id === 0) continue
    const list = children.get(cat.parent_id) || []
    list.push(cat.id)
    children.set(cat.parent_id, list)
  }
  const found = new Set<number>([rootId])
  const queue = [rootId]
  while (queue.length > 0) {
    const current = queue.shift()!
    for (const childId of children.get(current) || []) {
      if (found.has(childId)) continue
      found.add(childId)
      queue.push(childId)
    }
  }
  return found
}

export function categoryPath<T extends CategoryNode>(categories: T[], target: T): string {
  const byId = new Map(categories.map(cat => [cat.id, cat]))
  const names: string[] = []
  const seen = new Set<number>()
  let current: T | undefined = target
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    names.unshift(current.name)
    current = current.parent_id === 0 ? undefined : byId.get(current.parent_id)
  }
  return names.join(' / ')
}
