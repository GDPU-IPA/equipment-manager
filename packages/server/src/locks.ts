import type { Prisma } from '@prisma/client';

export async function lockBorrowOrder(tx: Prisma.TransactionClient, id: number): Promise<void> {
  await tx.$queryRaw`SELECT id FROM borrow_order WHERE id = ${id} FOR UPDATE`;
}

export async function lockItem(tx: Prisma.TransactionClient, id: number): Promise<void> {
  await tx.$queryRaw`SELECT id FROM item WHERE id = ${id} FOR UPDATE`;
}

export async function lockItems(tx: Prisma.TransactionClient, ids: number[]): Promise<void> {
  const sorted = [...new Set(ids)].sort((a, b) => a - b);
  for (const id of sorted) {
    await lockItem(tx, id);
  }
}

export async function lockCategory(tx: Prisma.TransactionClient, id: number): Promise<void> {
  await tx.$queryRaw`SELECT id FROM item_category WHERE id = ${id} FOR UPDATE`;
}

// 串行化分类树、器材归类与启停校验，避免并发下出现停用分类挂启用器材或分类循环。
export async function lockCatalog(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(20261011, 2)::text AS locked`;
}
