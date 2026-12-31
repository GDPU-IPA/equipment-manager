-- 兼容已有数据库的增量迁移，可重复执行。
-- 新库直接使用 pnpm db:push 按 schema.prisma 建表即可，无需执行本文件。

-- #21 停用/重置密码后旧令牌立即失效
ALTER TABLE "sys_user" ADD COLUMN IF NOT EXISTS "token_version" INTEGER NOT NULL DEFAULT 0;

-- #31 登出黑名单持久化
CREATE TABLE IF NOT EXISTS "revoked_token" (
  "jti" VARCHAR(64) NOT NULL,
  "expires_at" TIMESTAMP(6) NOT NULL,
  "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "revoked_token_pkey" PRIMARY KEY ("jti")
);
CREATE INDEX IF NOT EXISTS "idx_revoked_token_expires_at" ON "revoked_token"("expires_at");

-- #32 借还链路查询索引与明细唯一约束
CREATE INDEX IF NOT EXISTS "idx_borrow_order_user_submit" ON "borrow_order"("user_id", "submit_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_borrow_order_status_due" ON "borrow_order"("status", "due_date");
CREATE INDEX IF NOT EXISTS "idx_borrow_order_submit_at" ON "borrow_order"("submit_at");
CREATE UNIQUE INDEX IF NOT EXISTS "uk_borrow_order_item" ON "borrow_order_item"("order_id", "item_id");
CREATE INDEX IF NOT EXISTS "idx_borrow_order_item_item_id" ON "borrow_order_item"("item_id");
CREATE INDEX IF NOT EXISTS "idx_return_record_order_id" ON "return_record"("order_id");
CREATE INDEX IF NOT EXISTS "idx_return_record_return_at" ON "return_record"("return_at");
CREATE INDEX IF NOT EXISTS "idx_return_record_item_id" ON "return_record"("item_id");
