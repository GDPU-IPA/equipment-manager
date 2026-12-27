import { ref } from 'vue'
import { api, type ApiResponse } from './api'

export interface CurrentUser {
  id: number
  username: string
  role: string
  status: number
  profile: unknown
  created_at: string
  updated_at: string
}
export const currentUser = ref<CurrentUser | null>(null)
export function clearSession() {
  currentUser.value = null
  for (const key of ['token', 'role', 'username']) localStorage.removeItem(key)
}
export function applyCurrentUser(user: CurrentUser) {
  currentUser.value = user
  localStorage.setItem('username', user.username)
  localStorage.setItem('role', user.role)
}
export function updateSessionToken(token: string) {
  localStorage.setItem('token', token)
}
export async function loadCurrentUser() {
  const { data } = await api.get<ApiResponse<CurrentUser>>('/user/me')
  applyCurrentUser(data.data)
  return data.data
}
