<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { QUICK_DATE_RANGES, quickDateRange, sameDateRange, type DateRangeValue } from '../date-range'

const props = withDefaults(defineProps<{ modelValue: DateRangeValue; label?: string }>(), {
  label: '提交时间',
})
const emit = defineEmits<{ (e: 'update:modelValue', value: DateRangeValue): void }>()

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
    <span class="time-label">{{ label }}</span>
    <div class="quick-ranges" role="group" :aria-label="`${label}范围`">
      <button v-for="item in QUICK_DATE_RANGES" :key="item.key" type="button" class="time-chip"
        :class="{ active: activeQuick === item.key }" @click="pick(item.key)">{{ item.label }}</button>
    </div>
    <el-date-picker v-model="value" type="daterange" value-format="YYYY-MM-DD" unlink-panels
      range-separator="至" start-placeholder="开始日期" end-placeholder="结束日期"
      size="small" class="time-picker" />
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

.quick-ranges {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
}

.time-chip {
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--app-border-strong);
  border-radius: 999px;
  background: var(--app-surface);
  color: var(--app-text-tertiary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.time-chip:hover {
  border-color: var(--app-primary-border);
  color: var(--app-primary);
}

.time-chip.active {
  border-color: var(--app-primary-fill);
  background: var(--app-primary-fill);
  color: var(--app-on-primary);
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
