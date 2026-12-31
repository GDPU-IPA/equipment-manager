<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, errorMessage, type ApiResponse } from '../api'
import { sanitizeRedirect } from '../redirect'
import { clearSession } from '../session'
import { isStrongPassword, passwordRule } from '../password'
import ThemeToggle from './ThemeToggle.vue'

interface SessionData {
  token: string
  role: string
}

const route = useRoute()
const router = useRouter()
const username = ref('')
const name = ref('')
const password = ref('')
const loading = ref(false)
const error = ref('')
const mode = ref<'login' | 'register'>('login')
const confirmPassword = ref('')
const success = ref('')

watch(mode, () => {
  password.value = ''
  confirmPassword.value = ''
  error.value = ''
  success.value = ''
}, { flush: 'sync' })

async function login() {
  if (loading.value) return
  if (!username.value.trim() || !password.value) {
    error.value = '请输入用户名和密码'
    return
  }

  if (mode.value === 'register' && !/^[0-9A-Za-z]{4,50}$/.test(username.value.trim())) {
    error.value = '学号/工号为 4-50 位字母或数字'
    return
  }
  if (mode.value === 'register' && !name.value.trim()) {
    error.value = '请输入姓名'
    return
  }
  if (mode.value === 'register' && password.value !== confirmPassword.value) {
    error.value = '两次输入的密码不一致'
    return
  }
  if (mode.value === 'register' && !isStrongPassword(password.value)) {
    error.value = passwordRule
    return
  }

  loading.value = true
  error.value = ''
  success.value = ''
  try {
    const credentials = {
      username: username.value.trim(),
      password: password.value,
    }
    if (mode.value === 'register') {
      const registration = { ...credentials, profile: { name: name.value.trim() } }
      const { data } = await api.post<ApiResponse<unknown>>('/users', registration)
      if (data.code !== 201) throw new Error(data.msg || '注册失败')
      mode.value = 'login'
      success.value = '注册成功，请登录'
      return
    }
    const { data } = await api.post<ApiResponse<SessionData>>('/session', credentials)
    if (data.code !== 200) throw new Error(data.msg || '登录失败')
    const session = data.data
    if (typeof session?.token !== 'string' || !session.token) throw new Error('登录响应缺少有效凭证')
    clearSession()
    localStorage.setItem('token', session.token)
    localStorage.setItem('role', session.role)
    localStorage.setItem('username', username.value.trim())
    await router.replace(sanitizeRedirect(route.query.redirect) || '/')
  } catch (reason) {
    error.value = errorMessage(reason)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <main class="login-page">
    <ThemeToggle class="login-theme" />
    <div class="login-shell">
      <div class="login-brand">
        <img src="/ipa.png" alt="创新实践协会标志" class="login-logo" width="72" height="72" />
        <div class="login-brand-text">
          <strong>创新实践协会器材管理</strong>
          <span>广东药科大学 · 创新实践协会</span>
        </div>
      </div>

      <section class="login-card">
        <div class="login-card-head">
          <h1>{{ mode === 'login' ? '欢迎回来' : '注册新账号' }}</h1>
          <p>{{ mode === 'login' ? '登录后借用器材、查看借用进度' : '填写学号/工号和姓名，创建普通用户账号' }}</p>
        </div>

        <el-alert v-if="success" :title="success" type="success" show-icon :closable="false" class="login-error" />
        <el-alert v-if="error" :title="error" type="error" show-icon class="login-error" />

        <el-form label-position="top" @submit.prevent="login">
          <el-form-item label="学号/工号">
            <el-input v-model="username" :disabled="loading" autocomplete="username" maxlength="50" placeholder="请输入学号或工号" />
            <p v-if="mode === 'register'" class="rule-hint">4-50 位字母或数字，注册后作为登录账号不可修改</p>
          </el-form-item>
          <el-form-item v-if="mode === 'register'" label="姓名">
            <el-input v-model="name" :disabled="loading" autocomplete="name" maxlength="50" placeholder="请输入真实姓名" />
          </el-form-item>
          <el-form-item label="密码">
            <el-input v-model="password" type="password" :disabled="loading"
              :autocomplete="mode === 'login' ? 'current-password' : 'new-password'"
              :placeholder="mode === 'login' ? '请输入密码' : '请输入 8-16 位强密码'" show-password />
            <p v-if="mode === 'register'" class="rule-hint">{{ passwordRule }}</p>
          </el-form-item>
          <el-form-item v-if="mode === 'register'" label="确认密码">
            <el-input v-model="confirmPassword" :disabled="loading" type="password" autocomplete="new-password"
              placeholder="请再次输入密码" show-password />
          </el-form-item>
          <el-button class="login-button" type="primary" native-type="submit" :loading="loading">
            {{ mode === 'login' ? '登录' : '注册' }}
          </el-button>
          <el-button class="switch-button" link type="primary" :disabled="loading"
            @click="mode = mode === 'login' ? 'register' : 'login'">
            {{ mode === 'login' ? '没有账号？立即注册' : '已有账号？返回登录' }}
          </el-button>
        </el-form>
      </section>

      <p class="login-footer">仅限协会成员使用 · 忘记密码请联系管理员重置</p>
    </div>
  </main>
</template>

<style scoped>
.login-page {
  position: relative;
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 24px 16px;
  background:
    radial-gradient(900px 420px at 50% -8%, var(--app-login-glow) 0%, var(--app-login-glow-end) 62%),
    var(--app-bg);
}

.login-theme {
  position: absolute;
  top: 18px;
  right: 18px;
}

.login-shell {
  width: min(420px, 100%);
  display: flex;
  flex-direction: column;
  align-items: center;
}

.login-brand {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  margin-bottom: 20px;
  text-align: center;
}

.login-logo {
  width: 72px;
  height: 72px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 4px 16px rgba(20, 43, 93, 0.12);
}

.login-brand-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.login-brand-text strong {
  font-size: 19px;
  color: var(--app-primary);
  letter-spacing: 0.5px;
}

.login-brand-text span {
  font-size: 12px;
  color: var(--app-muted);
}

.login-card {
  width: 100%;
  padding: 24px;
  border: 1px solid var(--app-border);
  border-radius: 16px;
  background: var(--app-surface);
  box-shadow: 0 10px 30px rgba(20, 43, 93, 0.08);
}

.login-card-head {
  margin-bottom: 18px;
}

.login-card-head h1 {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  color: var(--app-text-strong);
}

.login-card-head p {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--app-muted);
}

.login-error {
  margin-bottom: 14px;
}

.rule-hint {
  width: 100%;
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--app-muted);
}

.login-button {
  width: 100%;
  height: 40px;
  margin-top: 2px;
  font-size: 15px;
}

.switch-button {
  display: flex;
  justify-content: center;
  margin: 12px 0 0;
  color: var(--app-primary);
}

.login-footer {
  margin: 18px 0 0;
  font-size: 12px;
  color: var(--app-text-faint);
  text-align: center;
}

@media (max-width: 768px) {
  .login-card {
    padding: 20px 16px;
  }

  .login-logo {
    width: 64px;
    height: 64px;
  }
}
</style>
