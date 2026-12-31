import express, { Router } from 'express';
import type { Request, Response } from 'express';
import type { Prisma as PrismaTypes } from '../db.js';
import { dbNow, prisma } from '../db.js';
import { requireAdmin } from '../auth/require-auth.js';
import type { AuthenticatedRequest } from '../auth/require-auth.js';
import {
  BorrowOperationError,
  lineStatus,
  LINE_STATUS_TEXT,
  refreshOrderState,
  sendBorrowError,
} from './borrow-state.js';
import { INT4_MAX, escapeLike, parseDateRange, parseId, parsePagination, profileName } from './http.js';
import { lockBorrowOrder, lockItems } from '../locks.js';

const router: Router = express.Router();

function currentUserId(req: Request): number {
  return Number((req as AuthenticatedRequest).user.sub);
}

function validateItemList(items: unknown): items is Array<{ item_id: number; borrow_qty: number }> {
  if (!Array.isArray(items) || items.length === 0) return false;
  const seen = new Set<number>();
  for (const item of items) {
    if (!item || !Number.isInteger(item.item_id) || item.item_id <= 0 || item.item_id > INT4_MAX
      || !Number.isInteger(item.borrow_qty) || item.borrow_qty <= 0 || item.borrow_qty > INT4_MAX
      || seen.has(item.item_id)) return false;
    seen.add(item.item_id);
  }
  return true;
}

const DUE_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function parseStrictDueDate(value: string): Date | null {
  const match = DUE_DATE_PATTERN.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hasTime = match[4] !== undefined;
  const hour = hasTime ? Number(match[4]) : 0;
  const minute = hasTime ? Number(match[5]) : 0;
  const second = match[6] === undefined ? 0 : Number(match[6]);
  const millisecond = match[7] === undefined ? 0 : Number(match[7].slice(0, 3).padEnd(3, '0'));
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)
    || hour > 23 || minute > 59 || second > 59) return null;

  const zone = match[8];
  if (!zone) {
    const local = new Date(0);
    local.setFullYear(year, month - 1, day);
    local.setHours(hour, minute, second, millisecond);
    if (local.getFullYear() !== year || local.getMonth() !== month - 1 || local.getDate() !== day
      || local.getHours() !== hour || local.getMinutes() !== minute || local.getSeconds() !== second) {
      return null;
    }
    return local;
  }

  const utc = new Date(0);
  utc.setUTCFullYear(year, month - 1, day);
  utc.setUTCHours(hour, minute, second, millisecond);
  if (zone === 'Z') return utc;
  const zoneHour = Number(zone.slice(1, 3));
  const zoneMinute = Number(zone.slice(-2));
  if (zoneHour > 14 || zoneMinute > 59) return null;
  const offset = (zone[0] === '-' ? -1 : 1) * (zoneHour * 60 + zoneMinute) * 60 * 1000;
  return new Date(utc.getTime() - offset);
}

function parseDueDate(value: unknown, now: Date): { ok: true; dueDate: Date | null } | { ok: false; msg: string } {
  if (value === undefined || value === null || value === '') return { ok: true, dueDate: null };
  if (typeof value !== 'string') return { ok: false, msg: 'invalid_due_date' };
  const parsed = parseStrictDueDate(value);
  if (!parsed) return { ok: false, msg: 'invalid_due_date' };
  const maxDueDate = new Date(now);
  maxDueDate.setFullYear(maxDueDate.getFullYear() + 10);
  if (parsed.getTime() < now.getTime()) return { ok: false, msg: 'due_date_cannot_be_in_the_past' };
  if (parsed.getTime() > maxDueDate.getTime()) return { ok: false, msg: 'due_date_out_of_range' };
  return { ok: true, dueDate: parsed };
}

function validateReturns(returns: unknown): returns is Array<{
  item_id: number;
  return_qty: number;
  item_condition: number;
  remark?: string;
}> {
  if (!Array.isArray(returns) || returns.length === 0) return false;
  const seen = new Set<number>();
  for (const item of returns) {
    if (!item || !Number.isInteger(item.item_id) || item.item_id <= 0 || item.item_id > INT4_MAX
      || !Number.isInteger(item.return_qty) || item.return_qty <= 0 || item.return_qty > INT4_MAX
      || ![1, 2, 3].includes(item.item_condition)
      || (item.remark !== undefined && typeof item.remark !== 'string')
      || seen.has(item.item_id)) return false;
    seen.add(item.item_id);
  }
  return true;
}

// GET /api/borrows?page=1&pageSize=20&status=1
router.get('/', async (req: Request, res: Response) => {
  const { page, pageSize } = parsePagination(req.query, 20, 100);
  const rawStatus = req.query.status;
  const status = rawStatus === undefined || rawStatus === '' ? null : Number(rawStatus);
  if (status !== null && ![0, 1, 2, 3, 4].includes(status)) {
    res.status(400).json({ code: 400, msg: 'invalid_borrow_status', data: null });
    return;
  }

  const user = (req as AuthenticatedRequest).user;
  const orderWhere: PrismaTypes.BorrowOrderWhereInput = {
    ...(status !== null ? { status } : {}),
    ...(user.role === 'admin' ? {} : { user_id: Number(user.sub) }),
  };
  const where: PrismaTypes.BorrowOrderItemWhereInput = { order: { is: orderWhere } };
  const [total, list] = await prisma.$transaction([
    prisma.borrowOrderItem.count({ where }),
    prisma.borrowOrderItem.findMany({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy: { id: 'desc' },
      include: {
        order: { select: { id: true, status: true, due_date: true } },
        item: { select: { id: true, name: true } },
      },
    }),
  ]);
  res.json({ code: 200, msg: 'success', data: { list, page, pageSize, total } });
});

// POST /api/borrows
router.post('/', async (req: Request, res: Response) => {
  const { items, remark } = req.body ?? {};
  if (!validateItemList(items)) {
    res.status(400).json({ code: 400, msg: 'items_must_contain_unique_positive_quantities', data: null });
    return;
  }
  if (remark !== undefined && (typeof remark !== 'string' || remark.length > 255)) {
    res.status(400).json({ code: 400, msg: 'remark_must_be_at_most_255_characters', data: null });
    return;
  }

  const requestedIds = items.map((item) => item.item_id);
  const equipment = await prisma.item.findMany({
    where: { id: { in: requestedIds } },
    select: { id: true, name: true, status: true, available_stock: true },
  });
  const byId = new Map(equipment.map((item) => [item.id, item]));
  for (const requested of items) {
    const item = byId.get(requested.item_id);
    if (!item || item.status !== 1) {
      res.status(400).json({ code: 400, msg: 'equipment_not_available', data: { item_id: requested.item_id } });
      return;
    }
    if (item.available_stock < requested.borrow_qty) {
      res.status(409).json({ code: 409, msg: 'insufficient_available_stock', data: { item_id: item.id } });
      return;
    }
  }

  const created = await prisma.borrowOrder.create({
    data: {
      user_id: currentUserId(req),
      submit_at: await dbNow(),
      status: 0,
      remark: remark?.trim() || null,
      order_items: {
        create: items.map((item) => ({
          item_id: item.item_id,
          borrow_qty: item.borrow_qty,
        })),
      },
    },
    include: {
      order_items: { include: { item: { select: { id: true, name: true } } } },
    },
  });
  res.status(201).json({ code: 201, msg: 'success', data: created });
});

// GET /api/borrows/orders?scope=pending&page=1&pageSize=10&q=关键字
const BORROW_SCOPE_STATUS: Record<string, number[] | null> = {
  pending: [0],
  borrowed: [1, 2],
  returned: [3],
  cancelled: [4],
  all: null,
};

router.get('/orders', async (req: Request, res: Response) => {
  const { page, pageSize } = parsePagination(req.query, 10, 50);
  const requestedScope = typeof req.query.scope === 'string' ? req.query.scope : '';
  if (requestedScope && requestedScope !== 'overdue' && !(requestedScope in BORROW_SCOPE_STATUS)) {
    res.status(400).json({ code: 400, msg: 'invalid_borrow_scope', data: null });
    return;
  }
  const dateFieldParam = req.query.date_field;
  if (dateFieldParam !== undefined
    && (typeof dateFieldParam !== 'string' || (dateFieldParam !== 'submit' && dateFieldParam !== 'due'))) {
    res.status(400).json({ code: 400, msg: 'invalid_date_field', data: null });
    return;
  }
  const dateField: 'submit' | 'due' = dateFieldParam === 'due' ? 'due' : 'submit';
  const range = parseDateRange(req.query);
  if (!range.ok) {
    res.status(400).json({ code: 400, msg: range.error, data: null });
    return;
  }
  const query = (typeof req.query.q === 'string' ? req.query.q.trim() : '').slice(0, 50);
  let searchWhere: PrismaTypes.BorrowOrderWhereInput = {};
  if (query) {
    const like = `%${escapeLike(query)}%`;
    const matched = await prisma.$queryRaw<Array<{ id: number }>>`
      SELECT o.id
      FROM borrow_order o
      JOIN sys_user u ON u.id = o.user_id
      WHERE u.username ILIKE ${like}
         OR COALESCE(u.profile->>'name', '') ILIKE ${like}
         OR EXISTS (
           SELECT 1 FROM borrow_order_item boi
           JOIN item i ON i.id = boi.item_id
           WHERE boi.order_id = o.id AND i.name ILIKE ${like}
         )
    `;
    const ids = new Set<number>(matched.map((row) => Number(row.id)));
    if (/^\d+$/.test(query)) {
      const orderId = Number(query);
      if (Number.isInteger(orderId) && orderId > 0 && orderId <= INT4_MAX) ids.add(orderId);
    }
    searchWhere = { id: { in: [...ids] } };
  }

  const user = (req as AuthenticatedRequest).user;
  const mineOnly = req.query.mine === '1';
  const userId = Number(user.sub);
  const userWhere: PrismaTypes.BorrowOrderWhereInput =
    user.role === 'admin' && !mineOnly ? {} : { user_id: userId };
  const rangeWhere = range.start || range.end
    ? {
        ...(range.start ? { gte: range.start } : {}),
        ...(range.end ? { lte: range.end } : {}),
      }
    : null;
  const dateRangeWhere: PrismaTypes.BorrowOrderWhereInput = rangeWhere
    ? {
        [dateField === 'due' ? 'due_date' : 'submit_at']: rangeWhere,
      }
    : {};
  const scopedWhere: PrismaTypes.BorrowOrderWhereInput = {
    ...userWhere,
    ...searchWhere,
    ...dateRangeWhere,
  };
  const now = await dbNow();
  const overdueWhere: PrismaTypes.BorrowOrderWhereInput = {
    ...scopedWhere,
    status: { in: [1, 2] },
    // date_field=due 时 scopedWhere 已带 due_date 范围，这里合并而不是覆盖，避免逾期口径丢掉日期筛选
    due_date: {
      ...(dateField === 'due' && rangeWhere ? rangeWhere : {}),
      lt: now,
    },
  };

  const [grouped, overdueTotal] = await Promise.all([
    prisma.borrowOrder.groupBy({
      by: ['status'],
      where: scopedWhere,
      _count: { _all: true },
    }),
    prisma.borrowOrder.count({ where: overdueWhere }),
  ]);
  const counts = { all: 0, pending: 0, borrowed: 0, returned: 0, cancelled: 0, overdue: overdueTotal };
  for (const row of grouped) {
    const amount = row._count._all;
    counts.all += amount;
    if (row.status === 0) counts.pending += amount;
    else if (row.status === 1 || row.status === 2) counts.borrowed += amount;
    else if (row.status === 3) counts.returned += amount;
    else if (row.status === 4) counts.cancelled += amount;
  }
  const scope = requestedScope
    || (counts.pending > 0 ? 'pending' : counts.borrowed > 0 ? 'borrowed' : 'all');
  const statusList = scope === 'overdue' ? undefined : BORROW_SCOPE_STATUS[scope];
  const where: PrismaTypes.BorrowOrderWhereInput = scope === 'overdue'
    ? overdueWhere
    : {
        ...scopedWhere,
        ...(statusList ? { status: { in: statusList } } : {}),
      };

  const [total, orders] = await prisma.$transaction([
    prisma.borrowOrder.count({ where }),
    prisma.borrowOrder.findMany({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy: scope === 'pending'
        ? [{ submit_at: 'asc' }, { id: 'asc' }]
        : scope === 'overdue'
          ? [{ due_date: 'asc' }, { id: 'asc' }]
          : dateField === 'due'
            ? [{ due_date: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }]
            : [{ submit_at: 'desc' }, { id: 'desc' }],
      include: {
        user: { select: { username: true, profile: true } },
        order_items: {
          include: {
            item: { select: { id: true, name: true, available_stock: true, total_stock: true, status: true } },
          },
          orderBy: { id: 'asc' },
        },
        return_records: {
          where: { is_void: 0 },
          select: { return_at: true },
          orderBy: { return_at: 'desc' },
          take: 1,
        },
      },
    }),
  ]);

  const list = orders.map((order) => {
    return {
      id: order.id,
      user_id: order.user_id,
      status: order.status,
      submit_at: order.submit_at,
      confirm_at: order.confirm_at,
      due_date: order.due_date,
      last_return_at: order.return_records[0]?.return_at ?? null,
      remark: order.remark,
      username: order.user.username,
      user_name: profileName(order.user.profile) || order.user.username,
      items: order.order_items.map((line) => ({
        item_id: line.item.id,
        item_name: line.item.name,
        borrow_qty: line.borrow_qty,
        returned_qty: line.returned_qty,
        available_stock: line.item.available_stock,
        total_stock: line.item.total_stock,
        item_status: line.item.status,
      })),
    };
  });

  res.json({ code: 200, msg: 'success', data: { list, page, pageSize, total, scope, counts } });
});

// GET /api/borrows/trend?days=7 — 近 N 天（含今天）每日申请单数与归还件数，按东八自然日统计
router.get('/trend', async (req: Request, res: Response) => {
  const daysParam = req.query.days;
  let days = 7;
  if (daysParam !== undefined) {
    if (typeof daysParam !== 'string' || !/^\d+$/.test(daysParam)) {
      res.status(400).json({ code: 400, msg: 'invalid_days', data: null });
      return;
    }
    days = Number(daysParam);
    if (days < 1 || days > 30) {
      res.status(400).json({ code: 400, msg: 'invalid_days', data: null });
      return;
    }
  }
  const dayFormat = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  });
  const dayOf = (date: Date) => dayFormat.format(date);
  const todayStart = Date.parse(`${dayOf(await dbNow())}T00:00:00+08:00`);
  const from = new Date(todayStart - (days - 1) * 86400000);
  const to = new Date(todayStart + 86400000 - 1);
  const user = (req as AuthenticatedRequest).user;
  const userId = Number(user.sub);
  const [orders, returns] = await Promise.all([
    prisma.borrowOrder.findMany({
      where: {
        submit_at: { gte: from, lte: to },
        ...(user.role === 'admin' ? {} : { user_id: userId }),
      },
      select: { submit_at: true },
    }),
    prisma.returnRecord.findMany({
      where: {
        is_void: 0,
        return_at: { gte: from, lte: to },
        ...(user.role === 'admin' ? {} : { order: { user_id: userId } }),
      },
      select: { return_at: true, return_qty: true },
    }),
  ]);
  const rows = new Map<string, { date: string; submitted: number; returned: number }>();
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = dayOf(new Date(todayStart - i * 86400000));
    rows.set(date, { date, submitted: 0, returned: 0 });
  }
  for (const order of orders) {
    const row = rows.get(dayOf(order.submit_at));
    if (row) row.submitted += 1;
  }
  for (const record of returns) {
    const row = rows.get(dayOf(record.return_at));
    if (row) row.returned += record.return_qty;
  }
  res.json({ code: 200, msg: 'success', data: { days, list: [...rows.values()] } });
});

// GET /api/borrows/:id
router.get('/:id', async (req: Request, res: Response) => {
  const id = parseId(req.params.id);
  if (id === null) {
    res.status(400).json({ code: 400, msg: 'invalid_id', data: null });
    return;
  }
  const user = (req as AuthenticatedRequest).user;
  const borrow = await prisma.borrowOrder.findUnique({
    where: { id },
    include: {
      user: { select: { username: true, profile: true } },
      admin: { select: { username: true, profile: true } },
      order_items: {
        include: {
          item: { select: { id: true, name: true, available_stock: true, total_stock: true } },
        },
        orderBy: { id: 'asc' },
      },
      return_records: {
        orderBy: { id: 'asc' },
        include: {
          admin: { select: { id: true, username: true } },
          voided_by: { select: { id: true, username: true } },
        },
      },
    },
  });
  if (!borrow) {
    res.status(404).json({ code: 404, msg: 'borrow_not_found', data: null });
    return;
  }
  if (user.role !== 'admin' && borrow.user_id !== Number(user.sub)) {
    res.status(403).json({ code: 403, msg: 'borrow_access_denied', data: null });
    return;
  }

  const damagedItemIds = new Set(
    borrow.return_records
      .filter((record) => record.is_void === 0 && record.item_condition === 3)
      .map((record) => record.item_id),
  );
  res.json({
    code: 200,
    msg: 'success',
    data: {
      id: borrow.id,
      user_id: borrow.user_id,
      status: borrow.status,
      submit_at: borrow.submit_at,
      confirm_at: borrow.confirm_at,
      due_date: borrow.due_date,
      remark: borrow.remark,
      user_info: {
        username: borrow.user.username,
        name: profileName(borrow.user.profile) || null,
      },
      admin_info: borrow.admin ? {
        username: borrow.admin.username,
        name: profileName(borrow.admin.profile) || null,
      } : null,
      items: borrow.order_items.map((line) => {
        const status = lineStatus(line, damagedItemIds.has(line.item_id));
        return {
          id: line.id,
          item_id: line.item.id,
          item_name: line.item.name,
          borrow_qty: line.borrow_qty,
          returned_qty: line.returned_qty,
          available_stock: line.item.available_stock,
          total_stock: line.item.total_stock,
          status,
          status_text: LINE_STATUS_TEXT[status],
        };
      }),
      return_records: borrow.return_records.map((record) => ({
        id: record.id,
        item_id: record.item_id,
        return_qty: record.return_qty,
        item_condition: record.item_condition,
        remark: record.remark,
        is_void: record.is_void,
        void_reason: record.void_reason,
        return_at: record.return_at,
        admin: record.admin ? { username: record.admin.username } : null,
        voided_by: record.voided_by ? { username: record.voided_by.username } : null,
      })),
    },
  });
});

// PATCH /api/borrows/:id/approve
router.patch('/:id/approve', requireAdmin, async (req: Request, res: Response) => {
  const id = parseId(req.params.id);
  if (id === null) {
    res.status(400).json({ code: 400, msg: 'invalid_id', data: null });
    return;
  }
  const now = await dbNow();
  const due = parseDueDate(req.body?.due_date, now);
  if (!due.ok) {
    res.status(400).json({ code: 400, msg: due.msg, data: null });
    return;
  }
  const dueDate = due.dueDate;

  const adminId = currentUserId(req);
  try {
    const updated = await prisma.$transaction(async (tx) => {
      await lockBorrowOrder(tx, id);
      const order = await tx.borrowOrder.findUnique({
        where: { id },
        include: { order_items: true },
      });
      if (!order) throw new BorrowOperationError(404, 'borrow_not_found');
      if (order.status !== 0) throw new BorrowOperationError(409, 'borrow_is_not_pending');

      const orderedLines = [...order.order_items].sort((a, b) => a.item_id - b.item_id);
      await lockItems(tx, orderedLines.map((line) => line.item_id));
      const items = await tx.item.findMany({
        where: { id: { in: orderedLines.map((line) => line.item_id) } },
        select: { id: true, status: true },
      });
      const itemsById = new Map(items.map((item) => [item.id, item]));
      for (const line of orderedLines) {
        if (itemsById.get(line.item_id)?.status !== 1) {
          throw new BorrowOperationError(409, 'equipment_not_available');
        }
      }

      for (const line of orderedLines) {
        const stock = await tx.item.updateMany({
          where: { id: line.item_id, status: 1, available_stock: { gte: line.borrow_qty } },
          data: { available_stock: { decrement: line.borrow_qty } },
        });
        if (stock.count === 0) {
          throw new BorrowOperationError(409, 'insufficient_available_stock');
        }
      }

      const changed = await tx.borrowOrder.updateMany({
        where: { id, status: 0 },
        data: {
          admin_id: adminId,
          confirm_at: now,
          due_date: dueDate,
          status: 1,
        },
      });
      if (changed.count === 0) throw new BorrowOperationError(409, 'borrow_is_not_pending');
      return tx.borrowOrder.findUniqueOrThrow({
        where: { id },
        include: { order_items: { include: { item: { select: { id: true, name: true } } } } },
      });
    });
    res.json({ code: 200, msg: 'success', data: updated });
  } catch (error) {
    if (sendBorrowError(res, error)) return;
    throw error;
  }
});

// PATCH /api/borrows/:id/due-date
router.patch('/:id/due-date', requireAdmin, async (req: Request, res: Response) => {
  const id = parseId(req.params.id);
  if (id === null) {
    res.status(400).json({ code: 400, msg: 'invalid_id', data: null });
    return;
  }
  const due = parseDueDate(req.body?.due_date, await dbNow());
  if (!due.ok) {
    res.status(400).json({ code: 400, msg: due.msg, data: null });
    return;
  }
  try {
    const updated = await prisma.$transaction(async (tx) => {
      await lockBorrowOrder(tx, id);
      const order = await tx.borrowOrder.findUnique({ where: { id }, select: { status: true } });
      if (!order) throw new BorrowOperationError(404, 'borrow_not_found');
      if (order.status !== 1 && order.status !== 2) {
        throw new BorrowOperationError(409, 'borrow_cannot_edit_due_date');
      }
      const changed = await tx.borrowOrder.updateMany({
        where: { id, status: { in: [1, 2] } },
        data: { due_date: due.dueDate },
      });
      if (changed.count === 0) throw new BorrowOperationError(409, 'borrow_cannot_edit_due_date');
      return tx.borrowOrder.findUniqueOrThrow({
        where: { id },
        include: { order_items: { include: { item: { select: { id: true, name: true } } } } },
      });
    });
    res.json({ code: 200, msg: 'success', data: updated });
  } catch (error) {
    if (sendBorrowError(res, error)) return;
    throw error;
  }
});

// PATCH /api/borrows/:id/cancel
router.patch('/:id/cancel', async (req: Request, res: Response) => {
  const id = parseId(req.params.id);
  if (id === null) {
    res.status(400).json({ code: 400, msg: 'invalid_id', data: null });
    return;
  }
  const user = (req as AuthenticatedRequest).user;
  const order = await prisma.borrowOrder.findUnique({ where: { id }, select: { id: true, user_id: true, status: true } });
  if (!order) {
    res.status(404).json({ code: 404, msg: 'borrow_not_found', data: null });
    return;
  }
  if (user.role !== 'admin' && order.user_id !== Number(user.sub)) {
    res.status(403).json({ code: 403, msg: 'borrow_access_denied', data: null });
    return;
  }
  if (order.status !== 0) {
    res.status(409).json({ code: 409, msg: 'only_pending_borrows_can_be_cancelled', data: null });
    return;
  }

  const result = await prisma.borrowOrder.updateMany({
    where: { id, status: 0 },
    data: { status: 4 },
  });
  if (result.count === 0) {
    res.status(409).json({ code: 409, msg: 'borrow_is_not_pending', data: null });
    return;
  }
  res.json({ code: 200, msg: 'success', data: { id, status: 4 } });
});

// PATCH /api/borrows/:id/restore
router.patch('/:id/restore', requireAdmin, async (req: Request, res: Response) => {
  const id = parseId(req.params.id);
  if (id === null) {
    res.status(400).json({ code: 400, msg: 'invalid_id', data: null });
    return;
  }
  try {
    const restored = await prisma.$transaction(async (tx) => {
      await lockBorrowOrder(tx, id);
      const order = await tx.borrowOrder.findUnique({ where: { id }, select: { status: true } });
      if (!order) throw new BorrowOperationError(404, 'borrow_not_found');
      if (order.status !== 4) throw new BorrowOperationError(409, 'borrow_is_not_cancelled');
      const changed = await tx.borrowOrder.updateMany({
        where: { id, status: 4 },
        data: { status: 0 },
      });
      if (changed.count === 0) throw new BorrowOperationError(409, 'borrow_is_not_cancelled');
      return tx.borrowOrder.findUniqueOrThrow({
        where: { id },
        include: { order_items: { include: { item: { select: { id: true, name: true } } } } },
      });
    });
    res.json({ code: 200, msg: 'success', data: restored });
  } catch (error) {
    if (sendBorrowError(res, error)) return;
    throw error;
  }
});

// POST /api/borrows/:id/return
router.post('/:id/return', requireAdmin, async (req: Request, res: Response) => {
  const id = parseId(req.params.id);
  const { returns } = req.body ?? {};
  if (id === null) {
    res.status(400).json({ code: 400, msg: 'invalid_id', data: null });
    return;
  }
  if (!validateReturns(returns)) {
    res.status(400).json({ code: 400, msg: 'returns_must_contain_unique_positive_quantities_and_valid_conditions', data: null });
    return;
  }
  if (returns.some((item) => item.remark && item.remark.length > 255)) {
    res.status(400).json({ code: 400, msg: 'remark_must_be_at_most_255_characters', data: null });
    return;
  }
  if (returns.some((item) => item.item_condition === 3 && !(item.remark ?? '').trim())) {
    res.status(400).json({ code: 400, msg: 'damage_remark_is_required', data: null });
    return;
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      await lockBorrowOrder(tx, id);
      const order = await tx.borrowOrder.findUnique({
        where: { id },
        include: { order_items: true },
      });
      if (!order) throw new BorrowOperationError(404, 'borrow_not_found');
      if (order.status !== 1 && order.status !== 2) {
        throw new BorrowOperationError(409, 'borrow_is_not_active');
      }

      const sortedReturns = [...returns].sort((a, b) => a.item_id - b.item_id);
      await lockItems(tx, sortedReturns.map((entry) => entry.item_id));
      for (const entry of sortedReturns) {
        const line = order.order_items.find((item) => item.item_id === entry.item_id);
        if (!line) throw new BorrowOperationError(400, 'equipment_is_not_in_borrow');
        if (line.borrow_qty - line.returned_qty < entry.return_qty) {
          throw new BorrowOperationError(409, 'return_quantity_exceeds_unreturned_quantity');
        }

        const updatedLine = await tx.borrowOrderItem.updateMany({
          where: {
            id: line.id,
            returned_qty: { lte: line.borrow_qty - entry.return_qty },
          },
          data: { returned_qty: { increment: entry.return_qty } },
        });
        if (updatedLine.count === 0) {
          throw new BorrowOperationError(409, 'return_quantity_exceeds_unreturned_quantity');
        }
        await tx.returnRecord.create({
          data: {
            order_id: id,
            item_id: entry.item_id,
            return_qty: entry.return_qty,
            admin_id: currentUserId(req),
            item_condition: entry.item_condition,
            remark: entry.remark?.trim() || null,
          },
        });
        if (entry.item_condition === 3) {
          const stock = await tx.item.updateMany({
            where: { id: entry.item_id, total_stock: { gte: entry.return_qty } },
            data: { total_stock: { decrement: entry.return_qty } },
          });
          if (stock.count === 0) {
            throw new BorrowOperationError(409, 'total_stock_cannot_be_reduced');
          }
        } else {
          await tx.item.update({ where: { id: entry.item_id }, data: { available_stock: { increment: entry.return_qty } } });
        }
      }

      await refreshOrderState(tx, id);
      return tx.borrowOrder.findUniqueOrThrow({
        where: { id },
        include: { order_items: { include: { item: { select: { id: true, name: true } } } } },
      });
    });
    res.json({ code: 200, msg: 'success', data: result });
  } catch (error) {
    if (sendBorrowError(res, error)) return;
    throw error;
  }
});

export default router;
