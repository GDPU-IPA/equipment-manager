import type { Response } from 'express';
import type { Prisma } from '@prisma/client';
import { sendError } from './http.js';

export interface BorrowLineState {
  borrow_qty: number;
  returned_qty: number;
}

export function orderStatus(items: BorrowLineState[]): number {
  if (items.every((item) => item.returned_qty >= item.borrow_qty)) return 3;
  if (items.some((item) => item.returned_qty > 0)) return 2;
  return 1;
}

export function lineStatus(item: BorrowLineState, hasDamagedReturn: boolean): number {
  if (item.returned_qty < item.borrow_qty) return 1;
  return hasDamagedReturn ? 3 : 2;
}

export async function refreshOrderState(tx: Prisma.TransactionClient, orderId: number): Promise<number> {
  const lines = await tx.borrowOrderItem.findMany({ where: { order_id: orderId } });
  const damagedReturns = await tx.returnRecord.findMany({
    where: { order_id: orderId, is_void: 0, item_condition: 3 },
    select: { item_id: true },
  });
  const damagedItemIds = new Set(damagedReturns.map((record) => record.item_id));
  for (const line of lines) {
    await tx.borrowOrderItem.update({
      where: { id: line.id },
      data: { status: lineStatus(line, damagedItemIds.has(line.item_id)) },
    });
  }
  const status = orderStatus(lines);
  await tx.borrowOrder.update({ where: { id: orderId }, data: { status } });
  return status;
}

export class BorrowOperationError extends Error {
  constructor(
    readonly statusCode: number,
    readonly responseCode: number,
    message: string,
  ) {
    super(message);
  }
}

export function sendBorrowError(res: Response, error: unknown): boolean {
  if (!(error instanceof BorrowOperationError)) return false;
  sendError(res, error.statusCode, error.message);
  return true;
}
