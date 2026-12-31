import { Router } from 'express';
import type { Request, Response } from 'express';
import type { Prisma as PrismaTypes } from '../db.js';
import { prisma } from '../db.js';
import { requireAdmin } from '../auth/require-auth.js';
import type { AuthenticatedRequest } from '../auth/require-auth.js';
import { BorrowOperationError, refreshOrderState, sendBorrowError } from './borrow-state.js';
import { INT4_MAX, parseDateRange, parseId, parsePagination, profileName } from './http.js';
import { lockBorrowOrder, lockItem } from '../locks.js';

const router: Router = Router();

const escapeLike = (value: string) => value.replace(/[\\%_]/g, '\\$&');

// GET /api/return-records?page=1&pageSize=50&start=2026-12-01&end=2026-12-27&q=关键字
router.get('/', requireAdmin, async (req: Request, res: Response) => {
  const { page, pageSize } = parsePagination(req.query, 50, 100);
  const range = parseDateRange(req.query);
  if (!range.ok) {
    res.status(400).json({ code: 400, msg: range.error, data: null });
    return;
  }
  const query = (typeof req.query.q === 'string' ? req.query.q.trim() : '').slice(0, 50);
  let searchWhere: PrismaTypes.ReturnRecordWhereInput = {};
  if (query) {
    const like = `%${escapeLike(query)}%`;
    const orderId = /^\d+$/.test(query) ? Number(query) : 0;
    const matched = await prisma.$queryRaw<Array<{ id: number }>>`
      SELECT r.id
      FROM return_record r
      JOIN borrow_order o ON o.id = r.order_id
      JOIN sys_user u ON u.id = o.user_id
      JOIN item i ON i.id = r.item_id
      WHERE o.id = ${orderId > 0 && orderId <= INT4_MAX ? orderId : -1}
         OR u.username ILIKE ${like}
         OR COALESCE(u.profile->>'name', '') ILIKE ${like}
         OR i.name ILIKE ${like}
    `;
    searchWhere = { id: { in: matched.map((row) => Number(row.id)) } };
  }
  const where: PrismaTypes.ReturnRecordWhereInput = {
    ...(range.start || range.end
      ? {
          return_at: {
            ...(range.start ? { gte: range.start } : {}),
            ...(range.end ? { lte: range.end } : {}),
          },
        }
      : {}),
    ...searchWhere,
  };
  const [total, records] = await prisma.$transaction([
    prisma.returnRecord.count({ where }),
    prisma.returnRecord.findMany({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy: [{ return_at: 'desc' }, { id: 'desc' }],
      include: {
        order: { select: { id: true, user: { select: { username: true, profile: true } } } },
        item: { select: { name: true } },
        admin: { select: { username: true, profile: true } },
        voided_by: { select: { username: true, profile: true } },
      },
    }),
  ]);
  const list = records.map((record) => ({
    id: record.id,
    order_id: record.order_id,
    item_id: record.item_id,
    item_name: record.item.name,
    return_qty: record.return_qty,
    item_condition: record.item_condition,
    return_at: record.return_at,
    admin_name: profileName(record.admin.profile) || record.admin.username,
    remark: record.remark,
    is_void: record.is_void,
    void_reason: record.void_reason,
    void_at: record.void_at,
    void_by_name: record.voided_by ? (profileName(record.voided_by.profile) || record.voided_by.username) : null,
    user_name: profileName(record.order.user.profile) || record.order.user.username,
    username: record.order.user.username,
  }));
  res.json({ code: 200, msg: 'success', data: { list, page, pageSize, total } });
});

router.post('/:id/void', requireAdmin, async (req: Request, res: Response) => {
  const id = parseId(req.params.id);
  const reason = typeof req.body?.void_reason === 'string' ? req.body.void_reason.trim() : '';
  if (id === null) {
    res.status(400).json({ code: 400, msg: 'invalid_id', data: null });
    return;
  }
  if (!reason || reason.length > 255) {
    res.status(400).json({ code: 400, msg: 'void_reason_is_required_and_must_be_at_most_255_characters', data: null });
    return;
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const target = await tx.returnRecord.findUnique({
        where: { id },
        select: { order_id: true },
      });
      if (!target) throw new BorrowOperationError(404, 'return_record_not_found');
      await lockBorrowOrder(tx, target.order_id);
      const record = await tx.returnRecord.findUnique({ where: { id } });
      if (!record) throw new BorrowOperationError(404, 'return_record_not_found');
      if (record.is_void !== 0) throw new BorrowOperationError(409, 'return_record_already_void');

      const line = await tx.borrowOrderItem.findFirst({
        where: { order_id: record.order_id, item_id: record.item_id },
      });
      if (!line || line.returned_qty < record.return_qty) {
        throw new BorrowOperationError(409, 'return_record_cannot_be_reversed');
      }
      await lockItem(tx, record.item_id);

      if (record.item_condition === 3) {
        await tx.item.update({
          where: { id: record.item_id },
          data: { total_stock: { increment: record.return_qty } },
        });
      } else {
        const stock = await tx.item.updateMany({
          where: { id: record.item_id, available_stock: { gte: record.return_qty } },
          data: { available_stock: { decrement: record.return_qty } },
        });
        if (stock.count === 0) {
          throw new BorrowOperationError(409, 'returned_equipment_is_already_borrowed');
        }
      }

      const changedRecord = await tx.returnRecord.updateMany({
        where: { id, is_void: 0 },
        data: {
          is_void: 1,
          void_at: new Date(),
          void_by: Number((req as AuthenticatedRequest).user.sub),
          void_reason: reason,
        },
      });
      if (changedRecord.count === 0) throw new BorrowOperationError(409, 'return_record_already_void');

      const changedLine = await tx.borrowOrderItem.updateMany({
        where: { id: line.id, returned_qty: { gte: record.return_qty } },
        data: { returned_qty: { decrement: record.return_qty } },
      });
      if (changedLine.count === 0) throw new BorrowOperationError(409, 'return_record_cannot_be_reversed');

      await refreshOrderState(tx, record.order_id);

      return tx.returnRecord.findUniqueOrThrow({
        where: { id },
        include: { admin: { select: { id: true, username: true } }, voided_by: { select: { id: true, username: true } } },
      });
    });
    res.json({ code: 200, msg: 'success', data: result });
  } catch (error) {
    if (sendBorrowError(res, error)) return;
    throw error;
  }
});

export default router;
