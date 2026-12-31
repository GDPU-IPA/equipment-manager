<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { api, errorMessage, type ApiResponse } from '../api'
import { applyCurrentUser, currentUser, updateSessionToken, type CurrentUser } from '../session'
import { isValidEmail, isValidPhone, profileField } from '../profile'
import { isStrongPassword, passwordRule } from '../password'
const account = ref({ username: '', name: '', email: '', phone: '' })
const initialPhone = ref('')
const profileSaving = ref(false)
const profileError = ref('')
const profileSuccess = ref('')
const legacyPhone = computed(() => {
  const phone = account.value.phone.trim()
  return Boolean(phone) && phone === initialPhone.value.trim() && !isValidPhone(phone)
})
watch(currentUser, user => {
  if (!user) return
  account.value = {
    username: user.username,
    name: profileField(user.profile, 'name'),
    email: profileField(user.profile, 'email'),
    phone: profileField(user.profile, 'phone'),
  }
  initialPhone.value = account.value.phone
}, { immediate: true })
async function saveAccount() {
  if (profileSaving.value) return
  profileError.value = profileSuccess.value = ''
  if (!account.value.username.trim()) {
    profileError.value = '请输入学号/工号'
    return
  }
  if (!account.value.name.trim()) {
    profileError.value = '请输入姓名'
    return
  }
  if (account.value.email.trim() && !isValidEmail(account.value.email.trim())) {
    profileError.value = '请输入正确的邮箱'
    return
  }
  if (account.value.phone !== initialPhone.value && account.value.phone.trim()
    && !isValidPhone(account.value.phone.trim())) {
    profileError.value = '请输入正确的联系电话'
    return
  }
  profileSaving.value = true
  try {
    const payload = { name: account.value.name, email: account.value.email, phone: account.value.phone }
    const { data } = await api.patch<ApiResponse<CurrentUser>>('/user/me', payload)
    applyCurrentUser(data.data)
    profileSuccess.value = '账号信息保存成功'
  } catch (reason) { profileError.value = errorMessage(reason) }
  finally { profileSaving.value = false }
}
const oldPassword = ref('')
const newPassword = ref('')
const confirmation = ref('')
const saving = ref(false)
const error = ref('')
const success = ref('')
async function save() {
  if (saving.value) return
  error.value = success.value = ''
  if (!oldPassword.value || newPassword.value.length < 8) {
    error.value = '请输入旧密码，新密码必须不少于8位'
    return
  }
  if (newPassword.value !== confirmation.value) {
    error.value = '两次输入的新密码不一致'
    return
  }
  if (newPassword.value === oldPassword.value) {
    error.value = '新密码不能与旧密码相同'
    return
  }
  if (!isStrongPassword(newPassword.value)) {
    error.value = passwordRule
    return
  }
  saving.value = true
  try {
    const { data } = await api.post<ApiResponse<{ token?: string }>>('/user/me/password', {
      old_pwd: oldPassword.value,
      new_pwd: newPassword.value,
    })
    if (data.data?.token) updateSessionToken(data.data.token)
    oldPassword.value = newPassword.value = confirmation.value = ''
    success.value = '密码修改成功'
  } catch (reason) { error.value = errorMessage(reason) }
  finally { saving.value = false }
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>账号信息</h1>
        <p>维护个人资料和登录密码</p>
      </div>
    </div>

    <div class="account-grid">
      <el-card shadow="never">
        <template #header><strong>基本资料</strong></template>
        <el-alert v-if="profileError" :title="profileError" type="error" show-icon class="message" />
        <el-alert v-if="profileSuccess" :title="profileSuccess" type="success" show-icon class="message" />
        <el-form label-position="top" :disabled="profileSaving" @submit.prevent="saveAccount">
          <div class="form-row">
            <el-form-item label="学号/工号">
              <el-input v-model="account.username" maxlength="50" disabled />
              <p class="field-hint">学号/工号为登录账号，不可修改；如有误请联系管理员。</p>
            </el-form-item>
            <el-form-item label="姓名" required>
              <el-input v-model="account.name" maxlength="50" autocomplete="name" placeholder="真实姓名" />
            </el-form-item>
          </div>
          <div class="form-row">
            <el-form-item label="邮箱">
              <el-input v-model="account.email" maxlength="254" autocomplete="email" placeholder="选填" />
            </el-form-item>
            <el-form-item label="联系电话">
              <el-input v-model="account.phone" maxlength="30" autocomplete="tel" placeholder="手机号或带区号固话（选填）" />
              <p v-if="legacyPhone" class="field-hint legacy">原联系电话格式已失效，请清空或更正后保存。</p>
            </el-form-item>
          </div>
          <el-button type="primary" native-type="submit" :loading="profileSaving">保存账号信息</el-button>
        </el-form>
      </el-card>

      <el-card shadow="never">
        <template #header><strong>修改密码</strong></template>
        <el-alert v-if="error" :title="error" type="error" show-icon class="message" />
        <el-alert v-if="success" :title="success" type="success" show-icon class="message" />
        <el-form label-position="top" :disabled="saving" @submit.prevent="save">
          <el-form-item label="旧密码" required>
            <el-input v-model="oldPassword" type="password" show-password autocomplete="current-password" placeholder="请输入当前密码" />
          </el-form-item>
          <el-form-item label="新密码" required>
            <el-input v-model="newPassword" type="password" show-password autocomplete="new-password" placeholder="请输入 8-16 位强密码" />
            <p class="field-hint">{{ passwordRule }}</p>
          </el-form-item>
          <el-form-item label="确认新密码" required>
            <el-input v-model="confirmation" type="password" show-password autocomplete="new-password" placeholder="请再次输入新密码" />
          </el-form-item>
          <el-button type="primary" native-type="submit" :loading="saving">保存密码</el-button>
        </el-form>
      </el-card>
    </div>
  </div>
</template>

<style scoped>
.account-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  align-items: start;
}

.form-row {
  display: flex;
  gap: 14px;
}

.form-row .el-form-item {
  flex: 1;
  min-width: 0;
}

.field-hint {
  width: 100%;
  margin: 4px 0 0;
  color: var(--app-muted);
  font-size: 12px;
  line-height: 1.55;
}

.field-hint.legacy {
  color: var(--app-warning-text);
}

@media (max-width: 900px) {
  .account-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 640px) {
  .form-row {
    flex-direction: column;
    gap: 0;
  }
}
</style>
