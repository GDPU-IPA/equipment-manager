<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { api, errorMessage } from '../api'
import { disableInvalidDueDate, QUICK_DUES, type OrderSummary } from '../order'
import { useDuePicker } from '../due-picker'

const props = defineProps<{
  modelValue: boolean
  mode: 'approve' | 'due'
  order: OrderSummary | null
}>()
const emit = defineEmits<{ (e: 'update:modelValue', value: boolean): void; (e: 'success'): void }>()

const open = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const submitting = ref(false)
const {
  value: due,
  quick: quickDays,
  pickQuick,
  pickUnset,
  resetToDays,
  resetToDate,
  resolve,
} = useDuePicker()

const isApprove = computed(() => props.mode === 'approve')
const title = computed(() => `${isApprove.value ? '审批通过' : '修改应还时间'} · 订单 #${props.order?.id ?? ''}`)

watch(
  () => [props.modelValue, props.mode, props.order?.id] as const,
  ([isOpen]) => {
    if (!isOpen || !props.order) return
    if (props.mode === 'approve') resetToDays(7)
    else resetToDate(props.order.due_date)
  },
  { immediate: true },
)

function stockHint(line: OrderSummary['items'][number]) {
  if (line.item_status !== 1) return `已停用（可借 ${line.available_stock}/${line.total_stock}）`
  if (line.available_stock < line.borrow_qty) return `库存不足（可借 ${line.available_stock}/${line.total_stock}）`
  return `可借 ${line.available_stock}/${line.total_stock}`
}

async function submit() {
  if (!props.order || submitting.value) return
  const resolved = resolve()
  if (!resolved.ok) {
    ElMessage.warning(resolved.message)
    return
  }
  submitting.value = true
  try {
    if (isApprove.value) {
      await api.patch(`/borrows/${props.order.id}/approve`, { due_date: resolved.dueDate })
      ElMessage.success('审批通过，库存已扣减')
    } else {
      await api.patch(`/borrows/${props.order.id}/due-date`, { due_date: resolved.dueDate })
      ElMessage.success('应还时间已更新')
    }
    open.value = false
    emit('success')
  } catch (reason) {
    ElMessage.error(errorMessage(reason))
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <el-drawer v-model="open" :title="title" size="min(460px, 100vw)"
    :close-on-click-modal="!submitting" :show-close="!submitting">
    <div v-if="order" class="drawer-body">
      <div class="order-brief">
        <strong>{{ order.user_name }}</strong>
        <span>{{ order.username }} · 订单 #{{ order.id }}</span>
      </div>

      <section v-if="isApprove" class="panel-section">
        <h3>器材库存</h3>
        <div class="approve-stocks">
          <span v-for="line in order.items" :key="line.item_id" class="stock-chip"
            :class="{ short: line.item_status !== 1 || line.available_stock < line.borrow_qty }">
            {{ line.item_name }} ×{{ line.borrow_qty }} · {{ stockHint(line) }}
          </span>
        </div>
      </section>

      <section class="panel-section">
        <h3>应还时间</h3>
        <div class="quick-dues">
          <button v-for="days in QUICK_DUES" :key="days" type="button" class="quick-chip"
            :class="{ active: quickDays === days }" @click="pickQuick(days)">{{ days }} 天后</button>
          <button type="button" class="quick-chip" :class="{ active: quickDays === 'unset' }"
            @click="pickUnset">未指定</button>
        </div>
        <el-date-picker v-model="due" type="datetime" value-format="YYYY-MM-DD HH:mm:ss"
          :disabled-date="disableInvalidDueDate" placeholder="选择应还时间" size="small" class="due-picker" />
        <p class="approve-hint">{{ isApprove ? '通过后立即扣减库存，应还时间可留空表示不限日期' : '保存后立即生效并重算逾期' }}</p>
      </section>
    </div>
    <template #footer>
      <div class="drawer-footer">
        <el-button :disabled="submitting" @click="open = false">取消</el-button>
        <el-button type="primary" :loading="submitting" :disabled="!order" @click="submit">
          {{ isApprove ? '确认通过' : '保存' }}
        </el-button>
      </div>
    </template>
  </el-drawer>
</template>

<style scoped>
.drawer-body {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.order-brief {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 12px 14px;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-surface-soft);
}

.order-brief strong {
  font-size: 15px;
  color: var(--app-text-strong);
}

.order-brief span {
  font-size: 12px;
  color: var(--app-muted);
}

.panel-section h3 {
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 600;
  color: var(--app-text-secondary);
}

.approve-stocks {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.stock-chip {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--app-primary-soft);
  color: var(--app-text-secondary);
  font-size: 12px;
  line-height: 1.6;
}

.stock-chip.short {
  background: var(--app-danger-soft);
  color: var(--app-danger-text);
}

.quick-dues {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 10px;
}

.quick-chip {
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

.quick-chip:hover {
  border-color: var(--app-primary-border);
  color: var(--app-primary);
}

.quick-chip.active {
  border-color: var(--app-primary-fill);
  background: var(--app-primary-fill);
  color: var(--app-on-primary);
}

.due-picker {
  width: 100%;
}

.approve-hint {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--app-muted);
}

.drawer-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
