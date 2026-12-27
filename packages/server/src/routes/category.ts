import express, { Router } from 'express';
import type { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import type { Prisma as PrismaTypes } from '../db.js';
import { prisma } from '../db.js';
import { requireAdmin } from '../auth/require-auth.js';
import type { AuthenticatedRequest } from '../auth/require-auth.js';
import { INT4_MAX, parseId, sendError } from './http.js';
import { lockCatalog, lockCategory } from '../locks.js';

const router: Router = express.Router();

class CategoryStatusError extends Error {
  constructor(readonly statusCode: number, message: string, readonly details: unknown = null) {
    super(message);
  }
}

function validateCategoryName(name: unknown): string | null {
  return typeof name !== 'string' || !name.trim() || name.trim().length > 50
    ? 'name_is_required_or_too_long'
    : null;
}

function validateSortOrder(sortOrder: unknown): string | null {
  return !Number.isInteger(sortOrder) || Math.abs(sortOrder as number) > INT4_MAX
    ? 'sort_order_must_be_an_integer'
    : null;
}

function validateIcon(icon: unknown): string | null {
  if (icon === undefined || icon === null) return null;
  if (typeof icon !== 'string') return 'icon_must_be_a_string_or_null';
  return icon.length > 255 ? 'icon_too_long' : null;
}

const categorySelect = {
  id: true,
  parent_id: true,
  name: true,
  sort_order: true,
  icon: true,
  status: true,
} satisfies PrismaTypes.ItemCategorySelect;

async function validateParent(
  parentId: number,
  categoryId?: number,
  client: PrismaTypes.TransactionClient | typeof prisma = prisma,
): Promise<boolean> {
  if (parentId === 0) return true;
  const seen = new Set<number>();
  let currentId: number | null = parentId;
  while (currentId !== null) {
    if (currentId === categoryId || seen.has(currentId)) return false;
    seen.add(currentId);
    const parent: { parent_id: number } | null = await client.itemCategory.findFirst({
      where: { id: currentId, status: 1 },
      select: { parent_id: true },
    });
    if (!parent) return false;
    currentId = parent.parent_id === 0 ? null : parent.parent_id;
  }
  return true;
}

// GET /api/categories?all=1（管理员可同时看到停用分类）
router.get('/', async (req: Request, res: Response) => {
  const includeDisabled = req.query.all === '1'
    && (req as AuthenticatedRequest).user.role === 'admin';
  const categories = await prisma.itemCategory.findMany({
    where: includeDisabled ? {} : { status: 1 },
    orderBy: [{ parent_id: 'asc' }, { sort_order: 'asc' }, { id: 'asc' }],
    select: categorySelect,
  });
  res.json({ code: 200, msg: 'success', data: categories });
});

// GET /api/categories/:id
router.get('/:id', async (req: Request, res: Response) => {
  const id = parseId(req.params.id);
  if (id === null) {
    res.status(400).json({ code: 400, msg: 'invalid_id', data: null });
    return;
  }
  const category = await prisma.itemCategory.findUnique({ where: { id }, select: categorySelect });
  if (!category) {
    res.status(404).json({ code: 404, msg: 'category_not_found', data: null });
    return;
  }
  res.json({ code: 200, msg: 'success', data: category });
});

router.post('/', requireAdmin, async (req: Request, res: Response) => {
  const { parent_id: parentId, name, sort_order: sortOrder, icon } = req.body ?? {};
  if (!Number.isInteger(parentId) || parentId < 0 || parentId > INT4_MAX) {
    res.status(400).json({ code: 400, msg: 'parent_id_must_be_non_negative', data: null });
    return;
  }
  const nameError = validateCategoryName(name);
  if (nameError) {
    sendError(res, 400, nameError);
    return;
  }
  const sortError = sortOrder === undefined ? null : validateSortOrder(sortOrder);
  if (sortError) {
    sendError(res, 400, sortError);
    return;
  }
  const iconError = validateIcon(icon);
  if (iconError) {
    sendError(res, 400, iconError);
    return;
  }
  try {
    const category = await prisma.$transaction(async (tx) => {
      await lockCatalog(tx);
      if (!(await validateParent(parentId, undefined, tx))) {
        throw new CategoryStatusError(400, 'parent_category_not_found');
      }
      return tx.itemCategory.create({
        data: {
          parent_id: parentId,
          name: name.trim(),
          ...(sortOrder !== undefined ? { sort_order: sortOrder } : {}),
          ...(icon !== undefined ? { icon } : {}),
        },
        select: categorySelect,
      });
    });
    res.status(201).json({ code: 201, msg: 'success', data: category });
  } catch (error) {
    if (error instanceof CategoryStatusError) {
      sendError(res, error.statusCode, error.message, error.details);
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      res.status(409).json({ code: 409, msg: 'category_name_already_exists_under_parent', data: null });
      return;
    }
    throw error;
  }
});

router.patch('/:id/status', requireAdmin, async (req: Request, res: Response) => {
  const id = parseId(req.params.id);
  const { status } = req.body ?? {};
  if (id === null) {
    res.status(400).json({ code: 400, msg: 'invalid_id', data: null });
    return;
  }
  if (status !== 0 && status !== 1) {
    res.status(400).json({ code: 400, msg: 'status_must_be_0_or_1', data: null });
    return;
  }
  try {
    await prisma.$transaction(async (tx) => {
      await lockCatalog(tx);
      await lockCategory(tx, id);
      const current = await tx.itemCategory.findUnique({
        where: { id },
        select: { parent_id: true },
      });
      if (!current) throw new CategoryStatusError(404, 'category_not_found');
      if (status === 1 && current.parent_id !== 0 && !(await validateParent(current.parent_id, id, tx))) {
        throw new CategoryStatusError(409, 'parent_category_is_disabled');
      }
      if (status === 0) {
        const [activeItems, activeChildren] = await Promise.all([
          tx.item.count({ where: { category_id: id, status: 1 } }),
          tx.itemCategory.count({ where: { parent_id: id, status: 1 } }),
        ]);
        if (activeItems > 0 || activeChildren > 0) {
          throw new CategoryStatusError(409, 'category_has_active_items_or_children', {
            items: activeItems,
            children: activeChildren,
          });
        }
      }
      const changed = await tx.itemCategory.updateMany({ where: { id }, data: { status } });
      if (changed.count === 0) throw new CategoryStatusError(404, 'category_not_found');
    });
    res.json({ code: 200, msg: 'success', data: { id, status } });
  } catch (error) {
    if (error instanceof CategoryStatusError) {
      sendError(res, error.statusCode, error.message, error.details);
      return;
    }
    throw error;
  }
});

router.patch('/:id', requireAdmin, async (req: Request, res: Response) => {
  const id = parseId(req.params.id);
  const { parent_id: parentId, name, sort_order: sortOrder, icon } = req.body ?? {};
  if (id === null) {
    res.status(400).json({ code: 400, msg: 'invalid_id', data: null });
    return;
  }
  const data: PrismaTypes.ItemCategoryUpdateInput = {};
  const nameError = name === undefined ? null : validateCategoryName(name);
  if (nameError) {
    sendError(res, 400, nameError);
    return;
  }
  if (name !== undefined) data.name = name.trim();
  const sortError = sortOrder === undefined ? null : validateSortOrder(sortOrder);
  if (sortError) {
    sendError(res, 400, sortError);
    return;
  }
  if (sortOrder !== undefined) data.sort_order = sortOrder;
  const iconError = validateIcon(icon);
  if (iconError) {
    sendError(res, 400, iconError);
    return;
  }
  if (icon !== undefined) data.icon = icon;

  try {
    const category = await prisma.$transaction(async (tx) => {
      await lockCatalog(tx);
      const current = await tx.itemCategory.findUnique({ where: { id }, select: { id: true } });
      if (!current) throw new CategoryStatusError(404, 'category_not_found');
      if (parentId !== undefined) {
        if (!Number.isInteger(parentId) || parentId < 0 || parentId > INT4_MAX
          || !(await validateParent(parentId, id, tx))) {
          throw new CategoryStatusError(400, 'invalid_parent_category');
        }
        data.parent_id = parentId;
      }
      if (Object.keys(data).length === 0) {
        throw new CategoryStatusError(400, 'no_fields_to_update');
      }
      return tx.itemCategory.update({ where: { id }, data, select: categorySelect });
    });
    res.json({ code: 200, msg: 'success', data: category });
  } catch (error) {
    if (error instanceof CategoryStatusError) {
      sendError(res, error.statusCode, error.message, error.details);
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      res.status(409).json({ code: 409, msg: 'category_name_already_exists_under_parent', data: null });
      return;
    }
    throw error;
  }
});

export default router;
