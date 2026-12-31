<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { QUICK_DATE_RANGES, quickDateRange, sameDateRange, type DateRangeValue } from '../date-range'
import type { OrderDateField } from '../order'

const props = withDefaults(defineProps<{ modelValue: DateRangeValue; label?: string; field?: OrderDateField }>(), {
  label: '提交时间',
})
const emit = defineEmits<{
  (e: 'update:modelValue', value: DateRangeValue): void
  (e: 'update:field', value: OrderDateField): void
}>()

const FIELD_OPTIONS: Array<{ key: OrderDateField; label: string }> = [
  { key: 'submit', label: '提交时间' },
  { key: 'due', label: '应还时间' },
]

const value = computed({
  get: () => props.modelValue,
  set: (next: DateRangeValue) => {
    emit('update:modelValue', Array.isArray(next) && next.length === 2 ? next : null)
  },
})

const activeQuick = ref('all')

watch(() => props.modelValue, (current) => {
  const selected = Array.isArray(current) && current.length === 2 ? current : null
  if (!selected) {
    activeQuick.value = 'all'
    return
  }
  const matched = QUICK_DATE_RANGES.find(item =>
    item.key !== 'all' && sameDateRange(quickDateRange(item.key), selected))
  activeQuick.value = matched ? matched.key : 'custom'
}, { immediate: true, deep: true })

function pick(key: string) {
  value.value = quickDateRange(key)
}
</script>

<template>
  <div class="time-filter">
    <div v-if="field" class="field-switch" role="group" aria-label="时间筛选口径">
      <button v-for="option in FIELD_OPTIONS" :key="option.key" type="button" class="field-option"
        :class="{ active: field === option.key }" :aria-pressed="field === option.key"
        @click="emit('update:field', option.key)">{{ option.label }}</button>
    </div>
    <span v-else class="time-label">{{ label }}</span>
    <div class="quick-ranges" role="group" :aria-label="`${field ? (field === 'due' ? '应还时间' : '提交时间') : label}范围`">
      <button v-for="item in QUICK_DATE_RANGES" :key="item.key" type="button" class="time-chip"
        :class="{ active: activeQuick === item.key }" @click="pick(item.key)">{{ item.label }}</button>
    </div>
    <el-date-picker v-model="value" type="daterange" value-format="YYYY-MM-DD" unlink-panels
      range-separator="至" start-placeholder="开始日期" end-placeholder="结束日期" class="time-picker" />
  </div>
</template>

<style scoped>
.time-filter {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
}

.time-label {
  font-size: 12px;
  color: var(--app-muted);
}

.field-switch {
  display: inline-flex;
  height: 32px;
  box-sizing: border-box;
  padding: 2px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  background: var(--app-surface-muted);
}

.field-option {
  height: 26px;
  padding: 0 12px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--app-text-muted);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.field-option:hover {
  color: var(--app-text-secondary);
}

.field-option.active {
  background: var(--app-surface);
  color: var(--app-primary);
  font-weight: 600;
  box-shadow: var(--app-shadow-sm);
}

.quick-ranges {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 2px;
}

.time-chip {
  height: 32px;
  padding: 0 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--app-text-muted);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.time-chip:hover {
  background: var(--app-surface-muted);
  color: var(--app-text-secondary);
}

.time-chip.active {
  background: var(--app-primary-soft);
  color: var(--app-primary);
  font-weight: 600;
}

.time-picker {
  width: 240px;
}

@media (max-width: 768px) {
  .time-filter {
    gap: 6px;
  }

  .time-picker {
    width: 100%;
  }
}
</style>
