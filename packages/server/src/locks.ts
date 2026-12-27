import type { Prisma } from '@prisma/client';

export async function lockBorrowOrder(tx: Prisma.TransactionClient, id: number): Promise<void> {
  await tx.$queryRaw`SELECT id FROM borrow_order WHERE id = ${id} FOR UPDATE`;
}

export async function lockItem(tx: Prisma.TransactionClient, id: number): Promise<void> {
  await tx.$queryRaw`SELECT id FROM item WHERE id = ${id} FOR UPDATE`;
}
