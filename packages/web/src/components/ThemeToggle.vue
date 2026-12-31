<script setup lang="ts">
import { computed } from 'vue'
import { Monitor, Moon, Sunny } from '@element-plus/icons-vue'
import { cycleThemeMode, themeLabel, themeMode } from '../theme'

withDefaults(defineProps<{ tooltip?: boolean }>(), { tooltip: false })

const icon = computed(() => {
  if (themeMode.value === 'dark') return Moon
  if (themeMode.value === 'light') return Sunny
  return Monitor
})
const label = computed(() => `切换主题（当前：${themeLabel.value}）`)
</script>

<template>
  <span class="theme-toggle-wrap">
    <el-tooltip :content="label" placement="top" :disabled="!tooltip">
      <button type="button" class="theme-toggle" :aria-label="label" :title="tooltip ? undefined : label"
        @click="cycleThemeMode()">
        <el-icon><component :is="icon" /></el-icon>
      </button>
    </el-tooltip>
  </span>
</template>

<style scoped>
.theme-toggle-wrap {
  display: inline-flex;
  flex-shrink: 0;
}

.theme-toggle {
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
  transition: background 0.15s ease, color 0.15s ease;
}

.theme-toggle:hover {
  background: var(--app-surface-muted);
  color: var(--app-primary);
}

.theme-toggle:focus-visible {
  outline: 2px solid var(--app-primary);
  outline-offset: 2px;
}
</style>
