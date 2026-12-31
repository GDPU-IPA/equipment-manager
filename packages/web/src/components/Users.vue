<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Search, User as UserIcon } from '@element-plus/icons-vue'
import { api, errorMessage, type ApiResponse, type PageData } from '../api'
import { exportCategoriesCsv, exportEquipmentsCsv, exportUsersCsv } from '../base-export'
import { formatShort, type OrderSummary } from '../order'
import { isStrongPassword, passwordRule } from '../password'
import { applyCurrentUser, currentUser, updateSessionToken } from '../session'
import { displayNameOf, initialOf, isValidEmail, isValidPhone, profileField, profileRecord } from '../profile'

interface UserRecord {
  id: number
  username: string
  role: string
  profile: unknown
  status: number
  created_at: string
  updated_at: string
}

type RoleTab = 'user' | 'admin'
type ManagementTab = 'profile' | 'password' | 'role'

const statusOptions: Array<{ label: string; value: number | undefined }> = [
  { label: '全部', value: undefined },
  { label: '启用', value: 1 },
  { label: '停用', value: 0 },
]
const manageTabs: Array<{ key: ManagementTab; label: string }> = [
  { key: 'profile', label: '修改资料' },
  { key: 'password', label: '重置密码' },
  { key: 'role', label: '用户类型' },
]

const users = ref<UserRecord[]>([])
const role = ref<RoleTab>('user')
const statusFilter = ref<number>()
const keyword = ref('')
const page = ref(1)
const pageSize = ref(10)
const total = ref(0)
const loading = ref(false)
const error = ref('')
const rowBusy = ref<Record<number, boolean>>({})

const drawerVisible = ref(false)
const managing = ref<UserRecord | null>(null)
const managementTab = ref<ManagementTab>('profile')
const saving = ref(false)
const formError = ref('')
const profileForm = ref({ name: '', email: '', phone: '' })
const initialPhone = ref('')
const extraProfile = ref<Record<string, string>>({})
const selectedRole = ref<RoleTab>('user')
const newPassword = ref('')
const confirmation = ref('')

const isSelf = computed(() => managing.value?.id === currentUser.value?.id)

const displayName = displayNameOf
const initial = initialOf

function contactLine(user: UserRecord) {
  const parts: string[] = []
  const email = profileField(user.profile, 'email').trim()
  const phone = profileField(user.profile, 'phone').trim()
  if (email) parts.push(email)
  if (phone) parts.push(phone)
  return parts.join(' · ') || '未填写联系方式'
}

let usersReq = 0
async function loadUsers(silent = false) {
  const req = ++usersReq
  if (!silent) loading.value = true
  if (!silent) error.value = ''
  try {
    const { data } = await api.get<ApiResponse<PageData<UserRecord>>>('/user', {
      params: {
        page: page.value,
        pageSize: pageSize.value,
        role: role.value,
        status: statusFilter.value,
        q: keyword.value.trim() || undefined,
      },
    })
    if (req !== usersReq) return
    if (!data.data.list.length && data.data.total > 0 && page.value > 1) {
      page.value = Math.ceil(data.data.total / pageSize.value)
      return loadUsers(silent)
    }
    users.value = data.data.list
    total.value = data.data.total
  } catch (reason) {
    if (req !== usersReq) return
    if (!silent) {
      error.value = errorMessage(reason)
      users.value = []
      total.value = 0
    }
  } finally {
    if (req === usersReq && !silent) loading.value = false
  }
}

let keywordTimer: number | undefined

function clearKeywordTimer() {
  window.clearTimeout(keywordTimer)
  keywordTimer = undefined
}

function selectRole(next: RoleTab) {
  if (role.value === next) return
  role.value = next
  page.value = 1
  clearKeywordTimer()
  loadUsers()
}

function selectStatus(value: number | undefined) {
  if (statusFilter.value === value) return
  statusFilter.value = value
  page.value = 1
  clearKeywordTimer()
  loadUsers()
}

function handleSizeChange() {
  page.value = 1
  clearKeywordTimer()
  loadUsers()
}

async function activeLoanSummary(userId: number): Promise<{ qty: number; nearest: string | null } | null> {
  try {
    const orders: OrderSummary[] = []
    let fetched = 0
    let page = 1
    while (true) {
      const { data } = await api.get<ApiResponse<{ list: OrderSummary[]; total: number }>>('/borrows/orders', {
        params: { scope: 'borrowed', page, pageSize: 50 },
      })
      const result = data.data
      fetched += result.list.length
      orders.push(...result.list)
      if (fetched >= result.total || result.list.length === 0 || page >= 200) break
      page += 1
    }
    let qty = 0
    let nearest: string | null = null
    for (const order of orders) {
      if (order.user_id !== userId) continue
      for (const line of order.items) {
        const remaining = line.borrow_qty - line.returned_qty
        if (remaining > 0) qty += remaining
      }
      if (order.due_date && (nearest === null || order.due_date < nearest)) nearest = order.due_date
    }
    return { qty, nearest }
  } catch {
    return null
  }
}

async function toggleUserStatus(user: UserRecord): Promise<boolean> {
  if (rowBusy.value[user.id]) return false
  if (user.id === currentUser.value?.id) {
    ElMessage.warning('不能停用当前登录账号')
    return false
  }
  const next = user.status === 1 ? 0 : 1
  if (next === 0) {
    const summary = await activeLoanSummary(user.id)
    const loanNote = summary && summary.qty > 0
      ? `\n该用户还有 ${summary.qty} 件器材未归还（最近应还 ${summary.nearest ? formatShort(summary.nearest) : '未设置'}）。`
      : ''
    try {
      await ElMessageBox.confirm(`停用「${displayName(user)}（${user.username}）」后，该用户将无法登录。${loanNote}`, '停用用户', {
        confirmButtonText: '停用',
        cancelButtonText: '取消',
        type: 'warning',
      })
    } catch {
      return false
    }
  }
  rowBusy.value[user.id] = true
  try {
    await api.patch(`/user/${user.id}/status`, { status: next })
    user.status = next
    ElMessage.success(next === 1 ? `已启用 ${displayName(user)}` : `已停用 ${displayName(user)}`)
    // 等开关完成自身状态更新后再刷新列表，避免行被筛选移除时触发已卸载开关的更新
    window.setTimeout(() => { void loadUsers(true) }, 0)
    return true
  } catch (reason) {
    ElMessage.error(errorMessage(reason))
    return false
  } finally {
    delete rowBusy.value[user.id]
  }
}

function openManage(user: UserRecord) {
  managing.value = user
  managementTab.value = 'profile'
  formError.value = ''
  saving.value = false
  const profile = profileRecord(user.profile)
  profileForm.value = {
    name: profileField(user.profile, 'name'),
    email: profileField(user.profile, 'email'),
    phone: profileField(user.profile, 'phone'),
  }
  initialPhone.value = profileForm.value.phone
  extraProfile.value = Object.fromEntries(
    Object.entries(profile).filter(([key, value]) => typeof value === 'string' && !['name', 'email', 'phone'].includes(key)),
  ) as Record<string, string>
  selectedRole.value = user.role === 'admin' ? 'admin' : 'user'
  newPassword.value = ''
  confirmation.value = ''
  drawerVisible.value = true
}

function switchManageTab(tab: ManagementTab) {
  managementTab.value = tab
  formError.value = ''
}

function closeManage() {
  if (saving.value) return
  drawerVisible.value = false
}

async function saveProfile() {
  if (saving.value || !managing.value) return
  formError.value = ''
  const name = profileForm.value.name.trim()
  const email = profileForm.value.email.trim()
  const phone = profileForm.value.phone.trim()
  if (!name) {
    formError.value = '请输入姓名'
    return
  }
  if (email && !isValidEmail(email)) {
    formError.value = '请输入正确的邮箱'
    return
  }
  if (phone && phone !== initialPhone.value.trim() && !isValidPhone(phone)) {
    formError.value = '请输入正确的联系电话'
    return
  }
  saving.value = true
  try {
    const { data } = await api.patch<ApiResponse<UserRecord>>(`/user/${managing.value.id}/profile`, {
      profile: { ...extraProfile.value, name, email, phone },
    })
    ElMessage.success(`已修改 ${displayName(managing.value)} 的用户信息`)
    managing.value = data.data
    if (managing.value.id === currentUser.value?.id) {
      applyCurrentUser(data.data)
    }
    drawerVisible.value = false
    await loadUsers(true)
  } catch (reason) {
    formError.value = errorMessage(reason)
  } finally {
    saving.value = false
  }
}

async function resetPassword() {
  if (saving.value || !managing.value) return
  formError.value = ''
  if (!isStrongPassword(newPassword.value)) {
    formError.value = passwordRule
    return
  }
  if (newPassword.value !== confirmation.value) {
    formError.value = '两次输入的新密码不一致'
    return
  }
  saving.value = true
  try {
    const { data } = await api.post<ApiResponse<{ token?: string } | null>>(
      `/user/${managing.value.id}/password`,
      { new_pwd: newPassword.value },
    )
    if (managing.value.id === currentUser.value?.id && data.data?.token) {
      updateSessionToken(data.data.token)
    }
    newPassword.value = ''
    confirmation.value = ''
    ElMessage.success(`已重置 ${displayName(managing.value)} 的密码`)
    drawerVisible.value = false
  } catch (reason) {
    formError.value = errorMessage(reason)
  } finally {
    saving.value = false
  }
}

async function saveRole() {
  if (saving.value || !managing.value) return
  formError.value = ''
  if (managing.value.id === currentUser.value?.id && selectedRole.value !== 'admin') {
    formError.value = '不能取消自己的管理员权限'
    return
  }
  const currentRole = managing.value.role === 'admin' ? 'admin' : 'user'
  if (selectedRole.value === currentRole) {
    ElMessage.info('用户类型没有变化')
    drawerVisible.value = false
    return
  }
  saving.value = true
  try {
    await api.patch(`/user/${managing.value.id}/role`, { role: selectedRole.value })
    ElMessage.success(`已修改 ${displayName(managing.value)} 的用户类型`)
    drawerVisible.value = false
    await loadUsers(true)
  } catch (reason) {
    formError.value = errorMessage(reason)
  } finally {
    saving.value = false
  }
}

onMounted(() => loadUsers())

type BaseExportKind = 'categories' | 'equipments' | 'users'
const exportingBase = ref<BaseExportKind | ''>('')
async function runBaseExport(kind: BaseExportKind) {
  if (exportingBase.value) return
  exportingBase.value = kind
  try {
    const count = kind === 'categories'
      ? await exportCategoriesCsv()
      : kind === 'equipments'
        ? await exportEquipmentsCsv()
        : await exportUsersCsv()
    if (!count) ElMessage.warning('没有可导出的数据')
    else ElMessage.success(`已导出 ${count} 条`)
  } catch (reason) {
    ElMessage.error(errorMessage(reason))
  } finally {
    exportingBase.value = ''
  }
}
watch(keyword, () => {
  window.clearTimeout(keywordTimer)
  keywordTimer = window.setTimeout(() => {
    keywordTimer = undefined
    page.value = 1
    void loadUsers()
  }, 300)
})
onUnmounted(() => clearKeywordTimer())
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>人员管理</h1>
        <p>查看成员资料，直接启停账号，或重置密码与调整类型</p>
      </div>
      <div class="head-actions">
        <el-button size="small" :loading="exportingBase === 'categories'" :disabled="!!exportingBase && exportingBase !== 'categories'"
          @click="runBaseExport('categories')">导出分类</el-button>
        <el-button size="small" :loading="exportingBase === 'equipments'" :disabled="!!exportingBase && exportingBase !== 'equipments'"
          @click="runBaseExport('equipments')">导出器材</el-button>
        <el-button size="small" :loading="exportingBase === 'users'" :disabled="!!exportingBase && exportingBase !== 'users'"
          @click="runBaseExport('users')">导出成员</el-button>
      </div>
    </div>

    <el-card shadow="never">
      <div class="user-filters">
        <div class="chips" role="tablist" aria-label="用户类型">
          <button type="button" role="tab" class="chip" :class="{ active: role === 'user' }"
            :aria-selected="role === 'user'" @click="selectRole('user')">普通用户</button>
          <button type="button" role="tab" class="chip" :class="{ active: role === 'admin' }"
            :aria-selected="role === 'admin'" @click="selectRole('admin')">管理员</button>
        </div>
        <span class="chips-divider"></span>
        <div class="chips" role="group" aria-label="账号状态">
          <button v-for="option in statusOptions" :key="String(option.value)" type="button" class="chip"
            :class="{ active: statusFilter === option.value }" @click="selectStatus(option.value)">{{ option.label }}</button>
        </div>
        <el-input v-model="keyword" clearable size="small" placeholder="搜索学号 / 姓名" class="user-search">
          <template #prefix><el-icon><Search /></el-icon></template>
        </el-input>
        <span class="toolbar-spacer"></span>
        <span class="toolbar-count">共 {{ total }} 人</span>
      </div>

      <el-alert v-if="error" :title="error" type="error" show-icon class="message" />

      <div v-if="loading && !users.length" class="skeleton-wrap">
        <el-skeleton :rows="5" animated />
      </div>
      <template v-else>
        <div v-if="!users.length" class="empty-state">
          <el-icon :size="32"><UserIcon /></el-icon>
          <p>{{ keyword.trim() || statusFilter !== undefined ? '没有符合条件的用户' : '这里还没有用户' }}</p>
        </div>
        <div v-else v-loading="loading" class="user-list">
          <div v-for="user in users" :key="user.id" class="user-row" :class="{ off: user.status !== 1 }">
            <span class="avatar">{{ initial(user) }}</span>
            <div class="user-main">
              <div class="user-line">
                <strong>{{ displayName(user) }}</strong>
                <span class="user-username">{{ user.username }}</span>
                <el-tag v-if="user.id === currentUser?.id" size="small" round effect="plain">我</el-tag>
                <el-tag :type="user.role === 'admin' ? 'primary' : 'info'" size="small" round effect="light">
                  {{ user.role === 'admin' ? '管理员' : '普通用户' }}
                </el-tag>
              </div>
              <div class="user-sub">{{ contactLine(user) }}</div>
            </div>
            <div class="user-side">
              <div class="status-cell">
                <el-switch v-if="user.id !== currentUser?.id" :model-value="user.status === 1"
                  :loading="!!rowBusy[user.id]" :before-change="() => toggleUserStatus(user)" />
                <span v-else class="self-status">当前账号</span>
              </div>
              <el-button size="small" @click="openManage(user)">管理</el-button>
            </div>
          </div>
        </div>

        <div class="table-footer">
          <el-pagination v-model:current-page="page" v-model:page-size="pageSize" :total="total"
            :page-sizes="[10, 20, 50]" layout="total, sizes, prev, pager, next" background size="small"
            @current-change="() => loadUsers()" @size-change="handleSizeChange" />
        </div>
      </template>
    </el-card>

    <el-drawer v-model="drawerVisible" :title="managing ? `管理 · ${displayName(managing)}` : '管理用户'"
      size="min(460px, 100vw)" :close-on-click-modal="!saving" :show-close="!saving">
      <div v-if="managing" class="manage-head">
        <span class="avatar">{{ initial(managing) }}</span>
        <div class="manage-meta">
          <strong>{{ displayName(managing) }}</strong>
          <span>{{ managing.username }} · {{ managing.role === 'admin' ? '管理员' : '普通用户' }} · {{ managing.status === 1 ? '启用' : '停用' }}</span>
        </div>
      </div>

      <div class="seg-tabs" role="tablist">
        <button v-for="tab in manageTabs" :key="tab.key" type="button" role="tab" class="seg-tab"
          :class="{ active: managementTab === tab.key }" :aria-selected="managementTab === tab.key"
          @click="switchManageTab(tab.key)">{{ tab.label }}</button>
      </div>

      <el-alert v-if="formError" :title="formError" type="error" show-icon class="message" />

      <el-form v-if="managementTab === 'profile'" label-position="top" :disabled="saving" @submit.prevent="saveProfile">
        <el-form-item label="姓名" required>
          <el-input v-model="profileForm.name" maxlength="50" placeholder="真实姓名" />
        </el-form-item>
        <el-form-item label="邮箱">
          <el-input v-model="profileForm.email" maxlength="254" type="email" placeholder="选填" />
        </el-form-item>
        <el-form-item label="联系电话">
          <el-input v-model="profileForm.phone" maxlength="30" placeholder="手机号或带区号固话（选填）" />
          <p v-if="profileForm.phone.trim() && profileForm.phone.trim() === initialPhone.trim() && !isValidPhone(profileForm.phone.trim())"
            class="form-hint">原联系电话格式已失效，请清空或更正后保存。</p>
        </el-form-item>
        <div class="drawer-footer">
          <el-button :disabled="saving" @click="closeManage">取消</el-button>
          <el-button type="primary" native-type="submit" :loading="saving">保存资料</el-button>
        </div>
      </el-form>

      <el-form v-else-if="managementTab === 'password'" label-position="top" :disabled="saving" @submit.prevent="resetPassword">
        <el-form-item label="新密码" required>
          <el-input v-model="newPassword" type="password" show-password autocomplete="new-password" placeholder="请输入新密码" />
          <p class="form-hint">{{ passwordRule }}</p>
        </el-form-item>
        <el-form-item label="确认新密码" required>
          <el-input v-model="confirmation" type="password" show-password autocomplete="new-password" placeholder="请再次输入新密码" />
        </el-form-item>
        <div class="drawer-footer">
          <el-button :disabled="saving" @click="closeManage">取消</el-button>
          <el-button type="primary" native-type="submit" :loading="saving">重置密码</el-button>
        </div>
      </el-form>

      <el-form v-else label-position="top" :disabled="saving" @submit.prevent="saveRole">
        <div class="role-options">
          <button type="button" class="role-option" :class="{ active: selectedRole === 'user', disabled: isSelf }"
            :disabled="saving || isSelf" @click="selectedRole = 'user'">
            <strong>普通用户</strong>
            <span>可提交借用申请、查看我的借用</span>
          </button>
          <button type="button" class="role-option" :class="{ active: selectedRole === 'admin' }"
            :disabled="saving" @click="selectedRole = 'admin'">
            <strong>管理员</strong>
            <span>可管理器材、审批申请、登记归还和管理人员</span>
          </button>
        </div>
        <p v-if="isSelf" class="form-hint">不能修改当前登录账号的管理员权限</p>
        <div class="drawer-footer">
          <el-button :disabled="saving" @click="closeManage">取消</el-button>
          <el-button type="primary" native-type="submit" :loading="saving">保存用户类型</el-button>
        </div>
      </el-form>
    </el-drawer>
  </div>
</template>

<style scoped>
.head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.user-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-bottom: 14px;
}

.user-search {
  width: 210px;
}

.skeleton-wrap {
  padding: 8px 0;
}

.empty-state {
  padding: 44px 0;
  text-align: center;
  color: var(--app-muted);
  line-height: 1.6;
}

.empty-state .el-icon {
  color: var(--app-text-disabled);
}

.empty-state p {
  margin: 6px 0 0;
  font-size: 13px;
}

.user-list {
  min-height: 60px;
}

.user-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 4px;
  border-bottom: 1px solid var(--app-divider);
}

.user-row:last-child {
  border-bottom: 0;
}

.user-row.off .avatar {
  filter: grayscale(1);
  opacity: 0.6;
}

.user-row.off .user-main strong {
  color: var(--app-text-faint);
}

.avatar {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  background: var(--app-primary-soft);
  color: var(--app-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 15px;
  font-weight: 600;
  flex-shrink: 0;
}

.user-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.user-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.user-line strong {
  font-size: 15px;
  font-weight: 600;
  color: var(--app-text);
}

.user-username {
  font-size: 13px;
  color: var(--app-text-faint);
}

.user-sub {
  font-size: 12px;
  color: var(--app-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-side {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-shrink: 0;
}

.status-cell {
  min-width: 66px;
  display: flex;
  justify-content: flex-end;
}

.self-status {
  font-size: 12px;
  color: var(--app-muted);
}

.manage-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px;
  border-radius: 12px;
  background: var(--app-surface-tint);
}

.manage-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.manage-meta strong {
  font-size: 15px;
  color: var(--app-text);
}

.manage-meta span {
  font-size: 12px;
  color: var(--app-muted);
}

.seg-tabs {
  display: flex;
  gap: 4px;
  margin: 16px 0;
  padding: 4px;
  border-radius: 10px;
  background: var(--app-surface-muted);
}

.seg-tab {
  flex: 1;
  height: 32px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--app-text-muted);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.seg-tab:hover {
  color: var(--app-text-secondary);
}

.seg-tab.active {
  background: var(--app-surface);
  color: var(--app-primary);
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.08);
}

.form-hint {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--app-muted);
}

.role-options {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 12px;
}

.role-option {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 12px 14px;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: var(--app-surface);
  text-align: left;
  font: inherit;
  cursor: pointer;
}

.role-option strong {
  font-size: 14px;
  color: var(--app-text);
}

.role-option span {
  font-size: 12px;
  color: var(--app-muted);
  line-height: 1.5;
}

.role-option.active {
  border-color: var(--app-primary);
  background: var(--app-surface-tint);
}

.role-option.active strong {
  color: var(--app-primary);
}

.role-option:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.drawer-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
}

@media (max-width: 768px) {
  .user-row {
    flex-wrap: wrap;
    align-items: flex-start;
  }

  .user-main {
    flex: 1 1 calc(100% - 50px);
  }

  .user-side {
    width: 100%;
    justify-content: space-between;
    padding-left: 50px;
  }

  .status-cell {
    justify-content: flex-start;
  }
}
</style>
