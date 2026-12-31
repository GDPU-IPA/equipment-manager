<script setup lang="ts">
import { SCOPES, type OrderCounts, type Scope } from '../order'

defineProps<{ scope: Scope; counts: OrderCounts }>()
const emit = defineEmits<{ (e: 'select', scope: Scope): void }>()
</script>

<template>
  <div class="order-scope-tabs" role="tablist">
    <button v-for="item in SCOPES" :key="item.key" type="button" role="tab" class="order-scope-tab"
      :class="{ active: scope === item.key }" :aria-selected="scope === item.key" @click="emit('select', item.key)">
      {{ item.label }} <span class="tab-count">{{ counts[item.key] }}</span>
    </button>
  </div>
</template>

<style scoped>
.order-scope-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 14px;
}

.order-scope-tab {
  height: 32px;
  padding: 0 12px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--app-text-muted);
  font: inherit;
  font-size: 13px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.order-scope-tab:hover {
  background: var(--app-surface-muted);
  color: var(--app-text-secondary);
}

.order-scope-tab.active {
  background: var(--app-primary-soft);
  color: var(--app-primary);
  font-weight: 600;
}

.tab-count {
  font-size: 12px;
  font-weight: 500;
  color: var(--app-text-faint);
}

.order-scope-tab.active .tab-count {
  color: var(--app-primary-muted);
}

@media (max-width: 768px) {
  .order-scope-tabs {
    flex-wrap: nowrap;
    overflow-x: auto;
    padding-bottom: 2px;
    scrollbar-width: none;
  }

  .order-scope-tabs::-webkit-scrollbar {
    display: none;
  }

  .order-scope-tab {
    flex-shrink: 0;
  }
}
</style>
