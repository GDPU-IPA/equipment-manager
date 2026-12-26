<script setup lang="ts">
import './styles/light.css'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api, errorMessage } from './api'
import { clearSession, currentUser } from './session'
import { prefetchRoute } from './router'
import axios from 'axios'
import {
  Collection,
  DocumentChecked,
  Expand,
  House,
  Monitor,
  Setting,
  ShoppingCart,
  SwitchButton,
  Tickets,
  User,
} from '@element-plus/icons-vue'
import zhCn from 'element-plus/es/locale/lang/zh-cn'

const drawerVisible = ref(false)

const displayName = computed(() => {
  const profile = currentUser.value?.profile
  if (profile && typeof profile === 'object' && 'name' in profile &&
    typeof profile.name === 'string' && profile.name.trim()) {
    return profile.name.trim()
  }
  return currentUser.value?.username || '用户'
})
const avatarText = computed(() => displayName.value.slice(0, 1).toUpperCase())
const roleText = computed(() => currentUser.value?.role === 'admin' ? '管理员' : '普通用户')

const menuGroups = computed(() => {
  const admin = currentUser.value?.role === 'admin'
  return [
    { label: '总览', items: [{ path: '/', label: '工作台', icon: House }] },
    {
      label: '器材',
      items: [
        { path: '/borrows/new', label: '器材借用', icon: ShoppingCart },
        { path: '/my-borrows', label: '我的借用', icon: Tickets },
        ...(admin ? [
          { path: '/item', label: '器材管理', icon: Monitor },
          { path: '/categories', label: '器材分类', icon: Collection },
        ] : []),
      ],
    },
    ...(admin ? [{
      label: '管理',
      items: [
        { path: '/borrows', label: '借用审批', icon: DocumentChecked },
        { path: '/users', label: '人员管理', icon: User },
      ],
    }] : []),
    { label: '个人', items: [{ path: '/account', label: '账号信息', icon: Setting }] },
  ]
})

const router = useRouter()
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
        <div class="brand">
          <img src="/ipa-t.png" alt="协会标志" width="40" height="40" />
          <div class="brand-text">
            <strong>器材管理</strong>
            <span>创新实践协会</span>
          </div>
        </div>
        <el-menu router :default-active="$route.path" class="side-menu">
          <template v-for="group in menuGroups" :key="group.label">
            <p class="menu-label">{{ group.label }}</p>
            <el-menu-item v-for="item in group.items" :key="item.path" :index="item.path"
              @mouseenter="prefetchRoute(item.path)" @touchstart.passive="prefetchRoute(item.path)">
              <el-icon><component :is="item.icon" /></el-icon>
              <span>{{ item.label }}</span>
            </el-menu-item>
          </template>
        </el-menu>
        <div class="sidebar-user">
          <span class="avatar">{{ avatarText }}</span>
          <div class="user-meta">
            <strong :title="displayName">{{ displayName }}</strong>
            <span>{{ roleText }}</span>
          </div>
          <el-tooltip content="退出登录" placement="top">
            <button type="button" class="logout-button" :disabled="loggingOut" aria-label="退出登录" @click="logout">
              <el-icon><SwitchButton /></el-icon>
            </button>
          </el-tooltip>
        </div>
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
        </el-header>
        <el-main class="app-main">
          <el-alert v-if="logoutError" :title="logoutError" type="error" show-icon class="message" />
          <router-view />
        </el-main>
      </el-container>

    </el-container>

    <el-drawer v-model="drawerVisible" direction="ltr" size="250px" :with-header="false" class="mobile-drawer">
      <div class="drawer-inner">
        <div class="brand">
          <img src="/ipa-t.png" alt="协会标志" width="40" height="40" />
          <div class="brand-text">
            <strong>器材管理</strong>
            <span>创新实践协会</span>
          </div>
        </div>
        <el-menu router :default-active="$route.path" class="side-menu" @select="drawerVisible = false">
          <template v-for="group in menuGroups" :key="group.label">
            <p class="menu-label">{{ group.label }}</p>
            <el-menu-item v-for="item in group.items" :key="item.path" :index="item.path">
              <el-icon><component :is="item.icon" /></el-icon>
              <span>{{ item.label }}</span>
            </el-menu-item>
          </template>
        </el-menu>
        <div class="sidebar-user">
          <span class="avatar">{{ avatarText }}</span>
          <div class="user-meta">
            <strong>{{ displayName }}</strong>
            <span>{{ roleText }}</span>
          </div>
          <button type="button" class="logout-button" :disabled="loggingOut" aria-label="退出登录" @click="logout">
            <el-icon><SwitchButton /></el-icon>
          </button>
        </div>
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
  background: #ffffff;
  border-right: 1px solid var(--app-border);
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 18px 16px 10px;
}

.brand img {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: #ffffff;
  flex-shrink: 0;
}

.brand-text {
  display: flex;
  flex-direction: column;
  line-height: 1.3;
  min-width: 0;
}

.brand-text strong {
  font-size: 15px;
  color: #142b5d;
  letter-spacing: 0.5px;
}

.brand-text span {
  font-size: 12px;
  color: var(--app-muted);
}

.side-menu {
  flex: 1;
  overflow-y: auto;
  border-right: none;
  padding: 0 10px 8px;
  --el-menu-bg-color: transparent;
  --el-menu-hover-bg-color: #f2f5fa;
  --el-menu-item-height: 42px;
}

.menu-label {
  margin: 14px 10px 6px;
  font-size: 12px;
  color: #98a2b3;
  letter-spacing: 0.08em;
}

.side-menu :deep(.el-menu-item) {
  height: 42px;
  line-height: 42px;
  border-radius: 10px;
  margin-bottom: 2px;
  padding-left: 12px !important;
  padding-right: 12px;
  color: #475467;
}

.side-menu :deep(.el-menu-item .el-icon) {
  margin-right: 10px;
  font-size: 17px;
  color: #667085;
}

.side-menu :deep(.el-menu-item:hover) {
  background: #f2f5fa;
}

.side-menu :deep(.el-menu-item.is-active) {
  background: #eaf0fb;
  color: #142b5d;
  font-weight: 600;
}

.side-menu :deep(.el-menu-item.is-active .el-icon) {
  color: #142b5d;
}

.sidebar-user {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-top: 1px solid #eef1f6;
}

.avatar {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: #e8eefb;
  color: #142b5d;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  font-weight: 600;
  flex-shrink: 0;
}

.user-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  line-height: 1.3;
}

.user-meta strong {
  font-size: 13px;
  color: #1f2937;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.user-meta span {
  font-size: 12px;
  color: #98a2b3;
}

.logout-button {
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #98a2b3;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
}

.logout-button:hover {
  background: #fdecec;
  color: #d92d20;
}

.logout-button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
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
  background: #ffffff;
}

.drawer-inner .side-menu {
  flex: 1;
  overflow-y: auto;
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
    background: #ffffff;
    border-bottom: 1px solid var(--app-border);
  }

  .hamburger {
    width: 36px;
    height: 36px;
    border: 0;
    border-radius: 10px;
    background: #f2f5fa;
    color: #142b5d;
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
    color: #142b5d;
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
