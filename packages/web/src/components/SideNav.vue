<script setup lang="ts">
import { computed } from 'vue'
import {
  Collection,
  DocumentChecked,
  House,
  Monitor,
  Setting,
  ShoppingCart,
  SwitchButton,
  Tickets,
  User,
} from '@element-plus/icons-vue'
import { displayNameOf, initialOf } from '../profile'
import { prefetchRoute } from '../router'
import { currentUser } from '../session'
import ThemeToggle from './ThemeToggle.vue'

const props = withDefaults(defineProps<{ prefetch?: boolean; loggingOut?: boolean; tooltip?: boolean }>(), {
  prefetch: false,
  loggingOut: false,
  tooltip: false,
})
const emit = defineEmits<{ (e: 'logout'): void; (e: 'select'): void }>()

const displayName = computed(() => displayNameOf(currentUser.value))
const avatarText = computed(() => initialOf(currentUser.value))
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

function maybePrefetch(path: string) {
  if (props.prefetch) prefetchRoute(path)
}
</script>

<template>
  <div class="side-nav">
    <div class="brand">
      <img src="/ipa-t.png" alt="协会标志" width="40" height="40" />
      <div class="brand-text">
        <strong>器材管理</strong>
        <span>创新实践协会</span>
      </div>
      <ThemeToggle tooltip class="brand-theme" />
    </div>
    <el-menu router :default-active="$route.path" class="side-menu" @select="emit('select')">
      <template v-for="group in menuGroups" :key="group.label">
        <p class="menu-label">{{ group.label }}</p>
        <el-menu-item v-for="item in group.items" :key="item.path" :index="item.path"
          @mouseenter="maybePrefetch(item.path)" @touchstart.passive="maybePrefetch(item.path)">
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
      <el-tooltip content="退出登录" placement="top" :disabled="!tooltip">
        <button type="button" class="logout-button" :disabled="loggingOut" aria-label="退出登录" @click="emit('logout')">
          <el-icon><SwitchButton /></el-icon>
        </button>
      </el-tooltip>
    </div>
  </div>
</template>

<style scoped>
.side-nav {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--app-surface);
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
  background: var(--app-logo-bg);
  flex-shrink: 0;
}

.brand-theme {
  margin-left: auto;
}

.brand-text {
  display: flex;
  flex-direction: column;
  line-height: 1.3;
  min-width: 0;
}

.brand-text strong {
  font-size: 15px;
  color: var(--app-primary);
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
  --el-menu-hover-bg-color: var(--app-surface-muted);
  --el-menu-item-height: 42px;
}

.menu-label {
  margin: 14px 10px 6px;
  font-size: 12px;
  color: var(--app-text-faint);
  letter-spacing: 0.08em;
}

.side-menu :deep(.el-menu-item) {
  height: 42px;
  line-height: 42px;
  border-radius: 10px;
  margin-bottom: 2px;
  padding-left: 12px !important;
  padding-right: 12px;
  color: var(--app-text-tertiary);
}

.side-menu :deep(.el-menu-item .el-icon) {
  margin-right: 10px;
  font-size: 17px;
  color: var(--app-text-muted);
}

.side-menu :deep(.el-menu-item:hover) {
  background: var(--app-surface-muted);
}

.side-menu :deep(.el-menu-item.is-active) {
  background: var(--app-primary-soft);
  color: var(--app-primary);
  font-weight: 600;
}

.side-menu :deep(.el-menu-item.is-active .el-icon) {
  color: var(--app-primary);
}

.sidebar-user {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-top: 1px solid var(--app-divider);
}

.avatar {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: var(--app-primary-soft);
  color: var(--app-primary);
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
  color: var(--app-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.user-meta span {
  font-size: 12px;
  color: var(--app-text-faint);
}

.logout-button {
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--app-text-faint);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
}

.logout-button:hover {
  background: var(--app-danger-soft);
  color: var(--app-danger);
}

.logout-button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
