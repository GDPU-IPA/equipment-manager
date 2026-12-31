import { api, type ApiResponse, type PageData } from './api'
import { dateStamp, downloadCsv } from './csv'
import { formatShort } from './order'
import { profileField } from './profile'

interface CategoryRecord {
  id: number
  parent_id: number
  name: string
  sort_order: number
  icon: string | null
  status: number
}

interface EquipmentRecord {
  id: number
  name: string
  description: string | null
  total_stock: number
  available_stock: number
  status: number
  category?: { name: string } | null
}

interface UserRecord {
  id: number
  username: string
  role: string
  profile: unknown
  status: number
  created_at: string
}

async function fetchAllPages<T>(path: string, pageSize: number): Promise<T[]> {
  const rows: T[] = []
  let page = 1
  while (true) {
    const { data } = await api.get<ApiResponse<PageData<T>>>(path, { params: { page, pageSize } })
    const result = data.data
    rows.push(...result.list)
    if (rows.length >= result.total || result.list.length === 0 || page >= 200) break
    page += 1
  }
  return rows
}

export async function exportCategoriesCsv(): Promise<number> {
  const { data } = await api.get<ApiResponse<CategoryRecord[]>>('/categories', { params: { all: 1 } })
  const rows = data.data.map(category => [
    category.id,
    category.parent_id,
    category.name,
    category.sort_order,
    category.status === 1 ? '启用' : '停用',
    category.icon || '',
  ])
  if (!rows.length) return 0
  downloadCsv(`分类清单-${dateStamp()}.csv`, ['ID', '上级ID', '名称', '排序', '状态', '图标'], rows)
  return rows.length
}

export async function exportEquipmentsCsv(): Promise<number> {
  const items = await fetchAllPages<EquipmentRecord>('/equipments', 100)
  const rows = items.map(item => [
    item.id,
    item.name,
    item.category?.name || '未分类',
    item.total_stock,
    item.available_stock,
    item.total_stock - item.available_stock,
    item.status === 1 ? '启用' : '停用',
    item.description || '',
  ])
  if (!rows.length) return 0
  downloadCsv(
    `器材清单-${dateStamp()}.csv`,
    ['ID', '名称', '分类', '总库存', '可借数量', '已借出数量', '状态', '描述'],
    rows,
  )
  return rows.length
}

export async function exportUsersCsv(): Promise<number> {
  const users = await fetchAllPages<UserRecord>('/user', 100)
  const rows = users.map(user => [
    user.id,
    user.username,
    profileField(user.profile, 'name'),
    user.role === 'admin' ? '管理员' : '普通用户',
    user.status === 1 ? '启用' : '停用',
    profileField(user.profile, 'email'),
    profileField(user.profile, 'phone'),
    formatShort(user.created_at),
  ])
  if (!rows.length) return 0
  downloadCsv(
    `成员清单-${dateStamp()}.csv`,
    ['ID', '学号/工号', '姓名', '角色', '状态', '邮箱', '电话', '创建时间'],
    rows,
  )
  return rows.length
}
