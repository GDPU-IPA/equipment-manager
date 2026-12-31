<script setup lang="ts">
import { Search } from '@element-plus/icons-vue'

withDefaults(defineProps<{ modelValue: string; placeholder?: string; label?: string }>(), {
  placeholder: '搜索学号 / 姓名 / 器材 / 订单号',
  label: '关键字',
})
const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()
</script>

<template>
  <div class="keyword-filter">
    <span class="keyword-label">{{ label }}</span>
    <el-input :model-value="modelValue" clearable :placeholder="placeholder" maxlength="50" size="small"
      class="keyword-input" @update:model-value="emit('update:modelValue', $event)">
      <template #prefix><el-icon><Search /></el-icon></template>
    </el-input>
  </div>
</template>

<style scoped>
.keyword-filter {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
}

.keyword-label {
  font-size: 12px;
  color: var(--app-muted);
}

.keyword-input {
  width: 280px;
}

@media (max-width: 768px) {
  .keyword-input {
    width: 100%;
  }
}
</style>
