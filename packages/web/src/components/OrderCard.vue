<script setup lang="ts">
import { computed } from 'vue'
import { currentUser } from '../session'
import {
  formatShort,
  isLateReturn,
  isOrderOverdue,
  overdueText,
  relativeTime,
  returnInfoText,
  statusTagType,
  orderStatusText,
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
</script>

<template>
  <article class="order-card">
    <header class="order-head">
      <div class="order-who">
        <span v-if="showUser" class="avatar" :style="{ '--avatar-hue': avatarHue }">{{ initial }}</span>
        <div class="who-text">
          <template v-if="showUser">
            <strong>
              {{ order.user_name }}
              <el-tag v-if="isOwn" size="small" round effect="plain" class="mine-tag">我的申请</el-tag>
            </strong>
            <span :title="formatShort(order.submit_at)">{{ order.username }} · #{{ order.id }} · {{ relativeTime(order.submit_at) }}提交</span>
          </template>
          <template v-else>
            <strong>订单 #{{ order.id }}</strong>
            <span :title="formatShort(order.submit_at)">{{ relativeTime(order.submit_at) }}提交</span>
          </template>
        </div>
      </div>
      <div class="order-status">
        <el-tag v-if="isOrderOverdue(order)" type="danger" effect="dark" round size="small">{{ overdueText(order.due_date) }}</el-tag>
        <el-tag :type="statusTagType(order.status)" effect="light" round size="small">{{ orderStatusText(order.status) }}</el-tag>
      </div>
    </header>

    <div class="order-items">
      <span v-for="line in order.items" :key="line.item_id" class="item-pill">
        {{ line.item_name }} <em>×{{ line.borrow_qty }}</em>
        <small v-if="line.returned_qty > 0 && order.status !== 3">已还 {{ line.returned_qty }}</small>
      </span>
    </div>
    <p v-if="order.remark" class="order-remark">备注：{{ order.remark }}</p>

    <footer class="order-foot">
      <div class="order-due">
        <template v-if="order.due_date"><span class="muted">应还</span> {{ formatShort(order.due_date) }}</template>
        <template v-else><span class="muted">{{ order.status === 0 ? '等待管理员审批' : '未设置应还时间' }}</span></template>
        <template v-if="returnInfo">
          <span class="due-sep" aria-hidden="true">·</span>
          <span class="return-info" :class="{ late: returnLate }">{{ returnInfo }}</span>
        </template>
      </div>
      <div class="order-actions">
        <slot name="actions" />
      </div>
    </footer>
  </article>
</template>

<style scoped>
.order-card {
  padding: 16px;
  border: 1px solid var(--app-border);
  border-radius: 14px;
  background: var(--app-surface);
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.order-card + .order-card {
  margin-top: 12px;
}

.order-card:hover {
  border-color: var(--app-border-strong);
  box-shadow: var(--app-shadow-md);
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
  gap: 10px;
  min-width: 0;
}

.avatar {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: hsl(var(--avatar-hue, 220) 45% 45% / 0.16);
  color: hsl(var(--avatar-hue, 220) 45% 32%);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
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
  min-width: 0;
  line-height: 1.35;
}

.who-text strong {
  font-size: 14px;
  color: var(--app-text);
}

.mine-tag {
  margin-left: 4px;
  vertical-align: 0;
  font-weight: 500;
}

.who-text span {
  font-size: 12px;
  color: var(--app-muted);
}

.order-status {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 6px;
}

.order-items {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 12px;
}

.item-pill {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--app-surface-muted);
  color: var(--app-text-secondary);
  font-size: 13px;
  line-height: 1.5;
}

.item-pill em {
  font-style: normal;
  font-weight: 600;
  color: var(--app-primary);
}

.item-pill small {
  font-size: 11px;
  color: var(--app-muted);
}

.order-remark {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--app-text-muted);
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.order-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
}

.order-due {
  font-size: 13px;
  color: var(--app-text-secondary);
}

.due-sep {
  margin: 0 4px;
  color: var(--app-text-faint);
}

.return-info {
  color: var(--app-text-secondary);
}

.return-info.late {
  color: var(--app-danger-text);
}

.muted {
  font-size: 12px;
  color: var(--app-muted);
}

.order-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

@media (max-width: 768px) {
  .order-card {
    padding: 12px;
  }

  .order-foot {
    align-items: flex-start;
  }

  .order-actions {
    width: 100%;
    justify-content: flex-end;
  }
}
</style>
