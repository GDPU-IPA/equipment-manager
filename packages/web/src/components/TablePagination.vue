<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  page: number
  pageSize: number
  total: number
  pageSizes?: number[]
}>(), {
  pageSizes: () => [10, 20, 50],
})

const emit = defineEmits<{
  (e: 'update:page', value: number): void
  (e: 'update:pageSize', value: number): void
  (e: 'change'): void
}>()

const visible = computed(() => props.total > Math.min(...props.pageSizes))
const pageCount = computed(() => Math.max(1, Math.ceil(props.total / props.pageSize)))
const layout = computed(() => pageCount.value > 1 ? 'total, sizes, prev, pager, next' : 'total, sizes')

function handlePage(value: number) {
  emit('update:page', value)
  emit('change')
}

function handleSize(value: number) {
  emit('update:pageSize', value)
  emit('update:page', 1)
  emit('change')
}
</script>

<template>
  <div v-if="visible" class="table-footer">
    <el-pagination :current-page="page" :page-size="pageSize" :page-sizes="pageSizes" :total="total"
      :layout="layout" background size="small"
      @current-change="handlePage" @size-change="handleSize" />
  </div>
</template>
