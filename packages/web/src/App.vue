<script setup lang="ts">
import './styles/light.css'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import { Expand } from '@element-plus/icons-vue'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import { api, errorMessage } from './api'
import { clearSession, currentUser } from './session'
import { displayNameOf } from './profile'
import SideNav from './components/SideNav.vue'
import ThemeToggle from './components/ThemeToggle.vue'

const router = useRouter()
const drawerVisible = ref(false)
const displayName = computed(() => displayNameOf(currentUser.value))
const roleText = computed(() => currentUser.value?.role === 'admin' ? '管理员' : '普通用户')
const loggingOut = ref(false)
const logoutError = ref('')

async function logout() {
  if (loggingOut.value) return
  loggingOut.value = true
  logoutError.value = ''
  drawerVisible.value = false
  try {
    await api.post('/sessions/current')
    clearSession()
    await router.replace('/login')
  } catch (reason) {
    if (axios.isAxiosError(reason) && reason.response?.status === 401) {
      clearSession()
      await router.replace('/login')
    } else logoutError.value = errorMessage(reason)
  } finally { loggingOut.value = false }
}
</script>

<template>
  <el-config-provider :locale="zhCn">
    <router-view v-if="$route.meta.layout === 'auth'" />
    <el-container v-else class="app-shell">

      <el-aside id="sidebar" width="220px">
        <SideNav prefetch tooltip :logging-out="loggingOut" @logout="logout" />
      </el-aside>

      <el-container class="app-body">
        <el-header class="app-header">
          <button type="button" class="hamburger" aria-label="打开菜单" @click="drawerVisible = true">
            <el-icon :size="20"><Expand /></el-icon>
          </button>
          <div class="mobile-brand">
            <strong>器材管理</strong>
            <span>{{ displayName }} · {{ roleText }}</span>
          </div>
          <ThemeToggle class="header-theme" />
        </el-header>
        <el-main class="app-main">
          <el-alert v-if="logoutError" :title="logoutError" type="error" show-icon class="message" />
          <router-view />
        </el-main>
      </el-container>

    </el-container>

    <el-drawer v-model="drawerVisible" direction="ltr" size="250px" :with-header="false" class="mobile-drawer">
      <div class="drawer-inner">
        <SideNav :logging-out="loggingOut" @logout="logout" @select="drawerVisible = false" />
      </div>
    </el-drawer>
  </el-config-provider>
</template>

<style scoped>
.app-shell {
  min-height: 100vh;
}

#sidebar {
  width: 220px;
  height: 100vh;
  position: sticky;
  top: 0;
  display: flex;
  flex-direction: column;
  background: var(--app-surface);
  border-right: 1px solid var(--app-border);
}

.app-body {
  min-width: 0;
}

.app-main {
  padding: 24px;
}

.app-header {
  display: none;
}

.drawer-inner {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--app-surface);
}

@media (max-width: 768px) {
  #sidebar {
    display: none;
  }

  .app-header {
    display: flex;
    align-items: center;
    gap: 12px;
    height: 56px;
    padding: 0 14px;
    background: var(--app-surface);
    border-bottom: 1px solid var(--app-border);
  }

  .hamburger {
    width: 36px;
    height: 36px;
    border: 0;
    border-radius: 10px;
    background: var(--app-surface-muted);
    color: var(--app-primary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
  }

  .mobile-brand {
    display: flex;
    flex-direction: column;
    line-height: 1.3;
    min-width: 0;
  }

  .mobile-brand strong {
    font-size: 16px;
    color: var(--app-primary);
  }

  .header-theme {
    margin-left: auto;
  }

  .mobile-brand span {
    font-size: 12px;
    color: var(--app-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .app-main {
    padding: 12px;
  }
}
</style>
