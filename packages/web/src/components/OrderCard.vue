<script setup lang="ts">
import { computed } from 'vue'
import { currentUser } from '../session'
import {
  formatShort,
  isLateReturn,
  isOrderOverdue,
  overdueText,
  orderStatusText,
  relativeTime,
  remainingHint,
  returnInfoText,
  type OrderSummary,
} from '../order'

const props = withDefaults(defineProps<{ order: OrderSummary; showUser?: boolean }>(), {
  showUser: false,
})

const initial = computed(() => props.order.user_name.slice(0, 1).toUpperCase())
const isOwn = computed(() => currentUser.value?.id === props.order.user_id)
// 按 user_id 生成固定色相，避免多账号共用同一个首字母时完全无法区分
const avatarHue = computed(() => ((Number(props.order.user_id) || 0) * 47 + 210) % 360)
const returnInfo = computed(() => returnInfoText(props.order))
const returnLate = computed(() => isLateReturn(props.order.due_date, props.order.last_return_at))
const overdue = computed(() => isOrderOverdue(props.order))
const dueHint = computed(() => (
  props.order.status === 1 || props.order.status === 2 ? remainingHint(props.order.due_date) : ''
))
const tone = computed(() => {
  const status = props.order.status
  if (status === 0) return 'pending'
  if (status === 1 || status === 2) return 'active'
  if (status === 3) return 'done'
  return 'cancelled'
})
</script>

<template>
  <article class="order-card" :class="{ overdue }">
    <header class="order-head">
      <div class="order-who">
        <span v-if="showUser" class="avatar" :style="{ '--avatar-hue': avatarHue }">{{ initial }}</span>
        <div class="who-text">
          <div class="who-top">
            <strong class="who-name">{{ showUser ? order.user_name : `订单 #${order.id}` }}</strong>
            <span v-if="showUser && isOwn" class="self-mark">我的申请</span>
          </div>
          <span class="who-sub" :title="formatShort(order.submit_at)">
            {{ showUser ? `${order.username} · #${order.id}` : relativeTime(order.submit_at) + '提交' }}
          </span>
        </div>
      </div>
      <span class="status-text" :class="`tone-${tone}`">
        <i class="status-dot" aria-hidden="true"></i>{{ orderStatusText(order.status) }}
      </span>
    </header>

    <div class="order-items">
      <span v-for="line in order.items" :key="line.item_id" class="item-line">
        {{ line.item_name }} <em>×{{ line.borrow_qty }}</em>
        <small v-if="line.returned_qty > 0 && order.status !== 3">已还 {{ line.returned_qty }}</small>
      </span>
    </div>
    <p v-if="order.remark" class="order-remark" :title="order.remark">备注：{{ order.remark }}</p>

    <div class="order-meta">
      <template v-if="order.due_date">
        <span class="due-text" :class="{ late: overdue }">应还 {{ formatShort(order.due_date) }}</span>
        <span v-if="overdue" class="overdue-badge">{{ overdueText(order.due_date) }}</span>
        <span v-else-if="dueHint" class="due-hint">{{ dueHint }}</span>
      </template>
      <span v-else class="due-text muted">{{ order.status === 0 ? '等待管理员审批' : '未设置应还时间' }}</span>
      <span v-if="returnInfo" class="return-info" :class="{ late: returnLate }">{{ returnInfo }}</span>
    </div>

    <footer v-if="$slots.actions" class="order-foot">
      <div class="order-actions">
        <slot name="actions" />
      </div>
    </footer>
  </article>
</template>

<style scoped>
.order-card {
  padding: 12px 14px;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: var(--app-surface);
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.order-card + .order-card {
  margin-top: 8px;
}

.order-card.overdue {
  border-left: 3px solid var(--app-danger);
}

.order-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.order-who {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.avatar {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: hsl(var(--avatar-hue, 220) 45% 45% / 0.16);
  color: hsl(var(--avatar-hue, 220) 45% 32%);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 600;
  flex-shrink: 0;
}

:global(:root.dark) .avatar {
  background: hsl(var(--avatar-hue, 220) 50% 62% / 0.2);
  color: hsl(var(--avatar-hue, 220) 60% 78%);
}

.who-text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  line-height: 1.35;
}

.who-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
}

.who-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--app-text-strong);
}

.self-mark {
  padding: 0 5px;
  border-radius: 4px;
  background: var(--app-primary-soft);
  color: var(--app-primary-muted);
  font-size: 11px;
  font-weight: 500;
  line-height: 17px;
  white-space: nowrap;
}

.who-sub {
  font-size: 12px;
  color: var(--app-text-muted);
}

.status-text {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.4;
  white-space: nowrap;
}

.status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  flex-shrink: 0;
}

.tone-pending {
  color: var(--app-warning-text);
}

.tone-active {
  color: var(--app-primary);
}

.tone-done {
  color: var(--app-success-text);
}

.tone-cancelled {
  color: var(--app-muted);
}

.order-items {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 12px;
  margin-top: 8px;
}

.item-line {
  font-size: 13px;
  color: var(--app-text);
  line-height: 1.5;
}

.item-line em {
  font-style: normal;
  font-weight: 600;
  color: var(--app-primary);
}

.item-line small {
  margin-left: 3px;
  font-size: 11px;
  color: var(--app-text-muted);
}

.order-remark {
  margin: 3px 0 0;
  font-size: 12px;
  color: var(--app-text-muted);
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}

.order-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 8px;
  margin-top: 8px;
  font-size: 12.5px;
  line-height: 1.45;
}

.due-text {
  color: var(--app-text-secondary);
  font-variant-numeric: tabular-nums;
}

.due-text.late {
  color: var(--app-danger-text);
  font-weight: 500;
}

.due-text.muted {
  color: var(--app-text-muted);
}

.due-hint {
  font-size: 12px;
  color: var(--app-text-muted);
}

.overdue-badge {
  display: inline-block;
  padding: 0 7px;
  border-radius: 999px;
  background: var(--app-danger-soft);
  color: var(--app-danger-text);
  font-size: 11px;
  font-weight: 600;
  line-height: 18px;
  white-space: nowrap;
}

.return-info {
  font-size: 12px;
  color: var(--app-text-muted);
}

.return-info.late {
  color: var(--app-danger-text);
}

.order-foot {
  margin-top: 10px;
}

.order-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
}
</style>
