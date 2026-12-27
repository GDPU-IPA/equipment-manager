import { Router } from 'express';
import type { Request, Response } from 'express';
import { Prisma as PrismaClient } from '@prisma/client';
import type { Prisma } from '../db.js';
import { prisma } from '../db.js';
import { requireAdmin } from '../auth/require-auth.js';
import { INT4_MAX, parseId, parsePagination, sendError } from './http.js';
import { lockCatalog, lockItem } from '../locks.js';

const router: Router = Router();

const escapeLike = (value: string) => value.replace(/[\\%_]/g, '\\$&');

function validateItemName(name: unknown): string | null {
    return typeof name !== 'string' || !name.trim() || name.trim().length > 100 ? 'invalid_name' : null;
}

function validateDescription(description: unknown): string | null {
    if (description === undefined || description === null) return null;
    if (typeof description !== 'string') return 'description_must_be_a_string_or_null';
    return description.length > 1000 ? 'description_too_long' : null;
}

function validateStockStatus(status: unknown): string | null {
    return status !== undefined && status !== 0 && status !== 1 ? 'status_must_be_0_or_1' : null;
}

async function parseEquipmentFilter(query: Record<string, unknown>) {
    const name = typeof query.name === 'string' ? query.name.trim() : '';
    const rawCategoryId = query.category_id;
    const categoryId = Number(rawCategoryId);
    if (rawCategoryId !== undefined && rawCategoryId !== ''
        && (!Number.isInteger(categoryId) || categoryId <= 0 || categoryId > INT4_MAX)) {
        return { error: 'invalid_category_id' as const };
    }
    const categoryScope = Number.isInteger(categoryId) && categoryId > 0
        ? await categoryScopeIds(categoryId)
        : null;
    return { name, categoryScope };
}

async function categoryScopeIds(categoryId: number): Promise<number[]> {
    const categories = await prisma.itemCategory.findMany({ select: { id: true, parent_id: true } });
    const byId = new Map(categories.map((category) => [category.id, category]));
    if (!byId.has(categoryId)) return [];
    const children = new Map<number, number[]>();
    for (const category of categories) {
        if (category.parent_id === 0) continue;
        const list = children.get(category.parent_id) ?? [];
        list.push(category.id);
        children.set(category.parent_id, list);
    }
    const ids: number[] = [];
    const seen = new Set<number>();
    const queue = [categoryId];
    while (queue.length > 0) {
        const current = queue.shift()!;
        if (seen.has(current) || !byId.has(current)) continue;
        seen.add(current);
        ids.push(current);
        queue.push(...(children.get(current) ?? []));
    }
    return ids;
}

const itemBaseSelect = {
    id: true,
    name: true,
    category_id: true,
    description: true,
    total_stock: true,
    available_stock: true,
    status: true,
} satisfies Prisma.ItemSelect;

const itemSelect = {
    ...itemBaseSelect,
    category: { select: { name: true } },
} satisfies Prisma.ItemSelect;

// GET /api/equipments?page=1&pageSize=20&name=万用表&category_id=5
router.get('/', async (req: Request, res: Response) => {
    const { page, pageSize } = parsePagination(req.query, 20, 100);

    const filter = await parseEquipmentFilter(req.query);
    if ('error' in filter) {
        res.status(400).json({ code: 400, msg: filter.error, data: null });
        return;
    }
    const { name, categoryScope } = filter;
    const rawStatus = req.query.status;
    const status = rawStatus === undefined || rawStatus === '' ? null : Number(rawStatus);
    if (status !== null && status !== 0 && status !== 1) {
        res.status(400).json({ code: 400, msg: 'invalid_equipment_status', data: null });
        return;
    }
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    if (state && !['available', 'out', 'disabled'].includes(state)) {
        res.status(400).json({ code: 400, msg: 'invalid_equipment_state', data: null });
        return;
    }
    const stateWhere: Prisma.ItemWhereInput = state === 'available'
        ? { status: 1, available_stock: { gt: 0 } }
        : state === 'out'
            ? { status: 1, available_stock: 0 }
            : state === 'disabled'
                ? { status: 0 }
                : {};

    const where: Prisma.ItemWhereInput = {
        ...(name ? { name: { contains: escapeLike(name), mode: 'insensitive' } } : {}),
        ...(categoryScope ? { category_id: { in: categoryScope } } : {}),
        ...(status !== null ? { status } : {}),
        ...stateWhere,
    };

    const [total, list] = await prisma.$transaction([
        prisma.item.count({ where }),
        prisma.item.findMany({
            where,
            skip: (page - 1) * pageSize,
            take: pageSize,
            orderBy: { id: 'desc' },
            select: itemSelect,
        }),
    ]);

    res.json({ code: 200, msg: 'success', data: { list, page, pageSize, total } });
});

// GET /api/equipments/summary?name=&category_id=
router.get('/summary', async (req: Request, res: Response) => {
    const filter = await parseEquipmentFilter(req.query);
    if ('error' in filter) {
        res.status(400).json({ code: 400, msg: filter.error, data: null });
        return;
    }
    const { name, categoryScope } = filter;
    if (categoryScope && categoryScope.length === 0) {
        res.json({ code: 200, msg: 'success', data: { total: 0, available: 0, out: 0, disabled: 0 } });
        return;
    }
    const conditions: PrismaClient.Sql[] = [];
    if (name) conditions.push(PrismaClient.sql`name ILIKE ${`%${escapeLike(name)}%`}`);
    if (categoryScope) conditions.push(PrismaClient.sql`category_id IN (${PrismaClient.join(categoryScope)})`);
    const whereSql = conditions.length
        ? PrismaClient.sql`WHERE ${PrismaClient.join(conditions, ' AND ')}`
        : PrismaClient.sql`WHERE TRUE`;

    const rows = await prisma.$queryRaw<Array<{ total: number; available: number; out: number; disabled: number }>>(PrismaClient.sql`
        SELECT
            count(*)::int AS total,
            count(*) FILTER (WHERE status = 1 AND available_stock > 0)::int AS available,
            count(*) FILTER (WHERE status = 1 AND available_stock = 0)::int AS out,
            count(*) FILTER (WHERE status = 0)::int AS disabled
        FROM item
        ${whereSql}
    `);

    const summary = rows[0] ?? { total: 0, available: 0, out: 0, disabled: 0 };
    res.json({ code: 200, msg: 'success', data: summary });
});

// GET /api/equipments/:id
router.get('/:id', async (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    if (id === null) {
        res.status(400).json({ code: 400, msg: 'invalid_id', data: null });
        return;
    }

    const item = await prisma.item.findUnique({
        where: { id },
        select: { ...itemSelect, created_at: true, updated_at: true },
    });

    if (!item) {
        res.status(404).json({ code: 404, msg: 'equipment_not_found', data: null });
        return;
    }

    res.json({ code: 200, msg: 'success', data: item });
});

// POST /api/equipments
router.post('/', requireAdmin, async (req: Request, res: Response) => {
    const body = req.body ?? {};
    const { name, category_id, description, total_stock, available_stock, status } = body;

    const nameError = validateItemName(name);
    if (nameError) {
        sendError(res, 400, nameError);
        return;
    }
    if (!Number.isInteger(category_id) || category_id <= 0 || category_id > INT4_MAX) {
        sendError(res, 400, 'category_id_is_required');
        return;
    }
    if (!Number.isInteger(total_stock) || total_stock < 0 || total_stock > INT4_MAX) {
        sendError(res, 400, 'total_stock_must_be_non_negative');
        return;
    }
    if (available_stock !== undefined
        && (!Number.isInteger(available_stock) || available_stock < 0 || available_stock > total_stock || available_stock > INT4_MAX)) {
        sendError(res, 400, 'available_stock_must_be_between_zero_and_total_stock');
        return;
    }
    const statusError = validateStockStatus(status);
    if (statusError) {
        sendError(res, 400, statusError);
        return;
    }
    const descriptionError = validateDescription(description);
    if (descriptionError) {
        sendError(res, 400, descriptionError);
        return;
    }

    const created = await prisma.$transaction(async (tx) => {
        await lockCatalog(tx);
        const category = await tx.itemCategory.findFirst({
            where: { id: category_id, status: 1 },
            select: { id: true },
        });
        if (!category) return null;
        return tx.item.create({
            data: {
                name: name.trim(),
                category_id,
                description: typeof description === 'string' ? description : null,
                total_stock,
                available_stock: Number.isInteger(available_stock) ? available_stock : total_stock,
                status: status === 0 ? 0 : 1,
            },
            select: itemBaseSelect,
        });
    });
    if (!created) {
        res.status(400).json({ code: 400, msg: 'category_not_found', data: null });
        return;
    }

    res.status(201).json({ code: 201, msg: 'success', data: created });
});

// PATCH /api/equipments/:id
router.patch('/:id', requireAdmin, async (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    if (id === null) {
        res.status(400).json({ code: 400, msg: 'invalid_id', data: null });
        return;
    }

    const body = req.body ?? {};
    const { name, category_id, description, total_stock, status } = body;
    const data: Prisma.ItemUpdateInput = {};

    const nameError = name === undefined ? null : validateItemName(name);
    if (nameError) {
        sendError(res, 400, nameError);
        return;
    }
    if (name !== undefined) data.name = name.trim();
    const descriptionError = validateDescription(description);
    if (descriptionError) {
        sendError(res, 400, descriptionError);
        return;
    }
    if (description !== undefined) {
        data.description = description;
    }
    if (category_id !== undefined) {
        if (!Number.isInteger(category_id) || category_id <= 0 || category_id > INT4_MAX) {
            res.status(400).json({ code: 400, msg: 'invalid_category_id', data: null });
            return;
        }
        data.category = { connect: { id: category_id } };
    }

    if (total_stock !== undefined && (!Number.isInteger(total_stock) || total_stock < 0 || total_stock > INT4_MAX)) {
        res.status(400).json({ code: 400, msg: 'total_stock_must_be_non_negative', data: null });
        return;
    }
    const statusError = validateStockStatus(status);
    if (statusError) {
        sendError(res, 400, statusError);
        return;
    }
    if (status !== undefined) {
        data.status = status;
    }
    if (Object.keys(data).length === 0 && total_stock === undefined) {
        res.status(400).json({ code: 400, msg: 'no_fields_to_update', data: null });
        return;
    }

    try {
        const result = await prisma.$transaction(async (tx) => {
            if (category_id !== undefined || status !== undefined) {
                await lockCatalog(tx);
            }
            await lockItem(tx, id);
            const current = await tx.item.findUnique({
                where: { id },
                select: { category_id: true },
            });
            if (!current) return { missing: true as const };

            if (category_id !== undefined || status === 1) {
                const targetCategoryId = category_id !== undefined ? category_id : current.category_id;
                const category = await tx.itemCategory.findFirst({
                    where: { id: targetCategoryId, status: 1 },
                    select: { id: true },
                });
                if (!category) {
                    return {
                        categoryError: category_id !== undefined ? 'category_not_found' as const : 'category_is_disabled' as const,
                    };
                }
            }

            const updateData: Prisma.ItemUpdateInput = { ...data };
            if (total_stock !== undefined) {
                const activeLines = await tx.borrowOrderItem.findMany({
                    where: { item_id: id, order: { status: { in: [1, 2] } } },
                    select: { borrow_qty: true, returned_qty: true },
                });
                const borrowed = activeLines.reduce((sum, line) => sum + (line.borrow_qty - line.returned_qty), 0);
                if (total_stock < borrowed) return { borrowed };
                updateData.total_stock = total_stock;
                updateData.available_stock = total_stock - borrowed;
            }
            const updated = await tx.item.update({ where: { id }, data: updateData, select: itemBaseSelect });
            return { updated };
        });
        if ('missing' in result) {
            res.status(404).json({ code: 404, msg: 'equipment_not_found', data: null });
            return;
        }
        if ('categoryError' in result) {
            res.status(400).json({ code: 400, msg: result.categoryError, data: null });
            return;
        }
        if ('borrowed' in result) {
            res.status(400).json({
                code: 400,
                msg: 'total_stock_cannot_be_less_than_borrowed',
                data: { borrowed: result.borrowed },
            });
            return;
        }
        res.json({ code: 200, msg: 'success', data: result.updated });
    } catch (error) {
        if (error instanceof PrismaClient.PrismaClientKnownRequestError && error.code === 'P2025') {
            res.status(404).json({ code: 404, msg: 'equipment_not_found', data: null });
            return;
        }
        throw error;
    }
});

// PATCH /api/equipments/:id/status
router.patch('/:id/status', requireAdmin, async (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    if (id === null) {
        res.status(400).json({ code: 400, msg: 'invalid_id', data: null });
        return;
    }

    const { status } = req.body ?? {};
    const statusError = validateStockStatus(status);
    if (statusError) {
        sendError(res, 400, statusError);
        return;
    }

    const result = await prisma.$transaction(async (tx) => {
        await lockCatalog(tx);
        const item = await tx.item.findUnique({
            where: { id },
            select: { id: true, category: { select: { status: true } } },
        });
        if (!item) return { missing: true as const };
        if (status === 1 && item.category.status !== 1) return { categoryDisabled: true as const };
        await tx.item.updateMany({ where: { id }, data: { status } });
        return { ok: true as const };
    });
    if ('missing' in result) {
        res.status(404).json({ code: 404, msg: 'equipment_not_found', data: null });
        return;
    }
    if ('categoryDisabled' in result) {
        res.status(400).json({ code: 400, msg: 'category_is_disabled', data: null });
        return;
    }
    res.json({ code: 200, msg: 'success', data: { id, status } });
});

export default router;
