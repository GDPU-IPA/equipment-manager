<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { api, errorMessage, type ApiResponse } from '../api'
import { formatShort, type OrderDetail } from '../order'

interface ReturnRow {
  item_id: number
  item_name: string
  borrowed: number
  returned: number
  remaining: number
  available_stock: number
  total_stock: number
  return_qty: number
  item_condition: number
  remark: string
}

const props = defineProps<{ modelValue: boolean; orderId: number | null }>()
const emit = defineEmits<{ (e: 'update:modelValue', value: boolean): void; (e: 'success'): void }>()

const open = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const detail = ref<OrderDetail | null>(null)
const rows = ref<ReturnRow[]>([])
const loading = ref(false)
const error = ref('')
const submitting = ref(false)
let loadReq = 0

async function loadOrder(orderId: number) {
  const req = ++loadReq
  loading.value = true
  error.value = ''
  detail.value = null
  rows.value = []
  try {
    const { data } = await api.get<ApiResponse<OrderDetail>>(`/borrows/${orderId}`)
    if (req !== loadReq) return
    detail.value = data.data
    rows.value = data.data.items
      .filter(item => item.borrow_qty > item.returned_qty)
      .map(item => ({
        item_id: item.item_id,
        item_name: item.item_name,
        borrowed: item.borrow_qty,
        returned: item.returned_qty,
        remaining: item.borrow_qty - item.returned_qty,
        available_stock: item.available_stock,
        total_stock: item.total_stock,
        return_qty: item.borrow_qty - item.returned_qty,
        item_condition: 1,
        remark: '',
      }))
  } catch (reason) {
    if (req === loadReq) error.value = errorMessage(reason)
  } finally {
    if (req === loadReq) loading.value = false
  }
}

watch(() => [props.modelValue, props.orderId] as const, ([isOpen, id]) => {
  if (isOpen && id) {
    void loadOrder(id)
  } else if (!isOpen) {
    loadReq++
    loading.value = false
  }
}, { immediate: true })

async function submitReturn() {
  if (!props.orderId || submitting.value) return
  error.value = ''
  const damageRow = rows.value.find(row => row.return_qty > 0 && row.item_condition === 3 && !row.remark.trim())
  if (damageRow) {
    error.value = `请填写「${damageRow.item_name}」的损坏情况说明`
    return
  }
  const returns = rows.value
    .filter(row => row.return_qty > 0)
    .map(row => ({
      item_id: row.item_id,
      return_qty: row.return_qty,
      item_condition: row.item_condition,
      remark: row.remark.trim() || undefined,
    }))
  if (returns.length === 0) {
    ElMessage.warning('请至少填写一项归还数量')
    return
  }
  submitting.value = true
  try {
    await api.post(`/borrows/${props.orderId}/return`, { returns })
    ElMessage.success('归还登记成功')
    open.value = false
    emit('success')
  } catch (reason) {
    error.value = errorMessage(reason)
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <el-drawer v-model="open" :title="`登记归还 · 订单 #${orderId ?? ''}`" size="min(500px, 100vw)"
    :close-on-click-modal="!submitting" :show-close="!submitting">
    <div v-if="loading" class="skeleton-wrap">
      <el-skeleton :rows="4" animated />
    </div>
    <div v-else class="drawer-body">
      <el-alert v-if="error" :title="error" type="error" show-icon class="message" />
      <template v-if="detail">
        <div class="return-info">
          <span>借用人 <strong>{{ detail.user_info?.name || detail.user_info?.username }}</strong></span>
          <span>应还 <strong>{{ detail.due_date ? formatShort(detail.due_date) : '未指定' }}</strong></span>
        </div>
        <div v-if="rows.length" class="return-lines">
          <div v-for="row in rows" :key="row.item_id" class="return-line">
            <div class="return-line-head">
              <strong>{{ row.item_name }}</strong>
              <span class="muted">共借 {{ row.borrowed }} · 已还 {{ row.returned }} · 未还 {{ row.remaining }}</span>
            </div>
            <p class="stock-note">当前可借 {{ row.available_stock }} / {{ row.total_stock }}</p>
            <div class="return-line-fields">
              <label class="field">
                <span>本次归还</span>
                <el-input-number v-model="row.return_qty" :min="0" :max="row.remaining" :step="1" :precision="0" step-strictly style="width: 100%" />
              </label>
              <label class="field">
                <span>器材状况</span>
                <el-select v-model="row.item_condition" style="width: 100%">
                  <el-option label="完好" :value="1" />
                  <el-option label="磨损" :value="2" />
                  <el-option label="损坏" :value="3" />
                </el-select>
              </label>
            </div>
            <label class="field">
              <span>{{ row.item_condition === 3 ? '损坏情况说明（必填）' : '备注（选填）' }}</span>
              <el-input v-model="row.remark" maxlength="255"
                :placeholder="row.item_condition === 3 ? '请说明损坏/遗失情况' : '如：配件齐全 / 外壳轻微划痕'"
                :class="{ 'damage-remark': row.item_condition === 3 && !row.remark.trim() }" />
            </label>
            <p v-if="row.item_condition === 3" class="damage-hint">选择「损坏」会核减该器材总库存，需线下处理赔偿</p>
          </div>
        </div>
        <div v-else class="empty-state"><p>该订单没有需要归还的器材</p></div>
        <p v-if="rows.length" class="return-hint">损坏器材会核减总库存，需线下处理赔偿</p>
      </template>
    </div>
    <template #footer>
      <div class="drawer-footer">
        <el-button :disabled="submitting" @click="open = false">取消</el-button>
        <el-button type="primary" :loading="submitting" :disabled="!rows.length || loading" @click="submitReturn">确认归还</el-button>
      </div>
    </template>
  </el-drawer>
</template>

<style scoped>
.skeleton-wrap {
  padding: 8px 0;
}

.drawer-body {
  min-height: 120px;
}

.muted {
  font-size: 12px;
  color: var(--app-muted);
}

.empty-state {
  padding: 24px 0;
  text-align: center;
  font-size: 13px;
  color: var(--app-muted);
}

.empty-state p {
  margin: 0;
}

.return-info {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  margin-bottom: 12px;
  font-size: 13px;
  color: var(--app-muted);
}

.return-info strong {
  color: var(--app-text);
  font-weight: 600;
}

.return-lines {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.return-line {
  padding: 12px;
  border: 1px solid var(--app-border);
  border-radius: 12px;
}

.return-line-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}

.return-line-head strong {
  font-size: 14px;
  color: var(--app-text);
}

.stock-note {
  margin: 0 0 8px;
  font-size: 12px;
  color: var(--app-muted);
}

.return-line-fields {
  display: flex;
  gap: 10px;
  margin-bottom: 10px;
}

.field {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.field > span {
  font-size: 12px;
  color: var(--app-muted);
}

.damage-hint {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--app-danger-text);
}

.damage-remark :deep(.el-input__wrapper) {
  box-shadow: 0 0 0 1px var(--app-danger-border) inset;
}

.return-hint {
  margin: 14px 0 0;
  font-size: 12px;
  color: var(--app-muted);
}

.drawer-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

@media (max-width: 768px) {
  .return-line-fields {
    flex-direction: column;
  }
}
</style>
