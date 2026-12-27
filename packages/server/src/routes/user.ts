import { Router } from 'express';
import type { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import type { Prisma as PrismaTypes } from '../db.js';
import { prisma } from '../db.js';
import { requireAdmin } from '../auth/require-auth.js';
import type { AuthenticatedRequest } from '../auth/require-auth.js';
import { hashPassword, isStrongPassword, passwordRule, verifyPassword } from '../auth/password.js';
import { signToken } from '../auth/token.js';
import { INT4_MAX, parseId, parsePagination } from './http.js';

const router: Router = Router();

const userSelect = {
  id: true,
  username: true,
  role: true,
  profile: true,
  status: true,
  created_at: true,
  updated_at: true,
} satisfies PrismaTypes.UserSelect;

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isProfile(value: unknown): value is Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const profile = value as Record<string, unknown>;
  return typeof profile.name === 'string'
    && profile.name.trim().length > 0
    && Object.values(profile).every((field) => typeof field === 'string');
}

export async function registerUser(req: Request, res: Response) {
  const { username, password, profile } = req.body ?? {};
  const normalizedUsername = typeof username === 'string' ? username.trim() : '';

  if (!normalizedUsername || normalizedUsername.length > 50) {
    res.status(400).json({ code: 400, msg: 'username_is_required_or_too_long', data: null });
    return;
  }
  if (!isStrongPassword(password)) {
    res.status(400).json({ code: 400, msg: passwordRule, data: null });
    return;
  }
  if (!isProfile(profile)) {
    res.status(400).json({ code: 400, msg: 'profile_with_name_is_required', data: null });
    return;
  }
  const profileFields = profile as Record<string, string>;
  if ((profileFields.name ?? '').trim().length > 50
    || Object.values(profileFields).some((field) => field.length > 255)) {
    res.status(400).json({ code: 400, msg: 'profile_field_too_long', data: null });
    return;
  }
  if (typeof profile.email === 'string' && profile.email.trim() && !emailPattern.test(profile.email.trim())) {
    res.status(400).json({ code: 400, msg: 'invalid_email', data: null });
    return;
  }

  try {
    const user = await prisma.user.create({
      data: {
        username: normalizedUsername,
        password_hash: await hashPassword(password),
        role: 'user',
        profile: profile as Prisma.InputJsonValue,
      },
      select: userSelect,
    });
    res.status(201).json({ code: 201, msg: 'success', data: user });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      res.status(409).json({ code: 409, msg: 'username_already_exists', data: null });
      return;
    }
    throw error;
  }
}

router.get('/me', (req: Request, res: Response) => {
  res.json({ code: 200, msg: 'success', data: (req as AuthenticatedRequest).authUser });
});

router.patch('/me', async (req: Request, res: Response) => {
  const userId = Number((req as AuthenticatedRequest).user.sub);
  const { username, name, email, phone } = req.body ?? {};
  const normalizedUsername = typeof username === 'string' ? username.trim() : '';
  const normalizedName = typeof name === 'string' ? name.trim() : '';

  if (!normalizedUsername || normalizedUsername.length > 50) {
    res.status(400).json({ code: 400, msg: 'username_is_required_or_too_long', data: null });
    return;
  }
  if (!normalizedName || normalizedName.length > 50) {
    res.status(400).json({ code: 400, msg: 'name_is_required_or_too_long', data: null });
    return;
  }
  if (email != null && (typeof email !== 'string' || email.length > 254)) {
    res.status(400).json({ code: 400, msg: 'invalid_email', data: null });
    return;
  }
  if (typeof email === 'string' && email.trim() && !emailPattern.test(email.trim())) {
    res.status(400).json({ code: 400, msg: 'invalid_email', data: null });
    return;
  }
  if (phone != null && (typeof phone !== 'string' || phone.length > 30)) {
    res.status(400).json({ code: 400, msg: 'invalid_phone', data: null });
    return;
  }

  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: { status: true, profile: true },
  });
  if (!existing || existing.status !== 1) {
    res.status(401).json({ code: 401, msg: 'user_not_active', data: null });
    return;
  }
  const baseProfile = existing.profile && typeof existing.profile === 'object' && !Array.isArray(existing.profile)
    ? existing.profile as Record<string, unknown>
    : {};
  const nextEmail = typeof email === 'string'
    ? email.trim()
    : (typeof baseProfile.email === 'string' ? baseProfile.email : '');
  const nextPhone = typeof phone === 'string'
    ? phone.trim()
    : (typeof baseProfile.phone === 'string' ? baseProfile.phone : '');

  try {
    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        username: normalizedUsername,
        profile: {
          ...baseProfile,
          name: normalizedName,
          email: nextEmail,
          phone: nextPhone,
        } as Prisma.InputJsonValue,
      },
      select: userSelect,
    });
    res.json({ code: 200, msg: 'success', data: user });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      res.status(409).json({ code: 409, msg: 'username_already_exists', data: null });
      return;
    }
    throw error;
  }
});

router.post('/me/password', async (req: Request, res: Response) => {
  const userId = Number((req as AuthenticatedRequest).user.sub);
  const { old_pwd: oldPassword, new_pwd: newPassword } = req.body ?? {};
  if (!isStrongPassword(newPassword)) {
    res.status(400).json({ code: 400, msg: passwordRule, data: null });
    return;
  }

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.status !== 1) {
    res.status(401).json({ code: 401, msg: 'user_not_active', data: null });
    return;
  }
  if (typeof oldPassword !== 'string' || !(await verifyPassword(oldPassword, user.password_hash))) {
    res.status(400).json({ code: 400, msg: 'old_password_is_incorrect', data: null });
    return;
  }

  const nextHash = await hashPassword(newPassword);
  await prisma.user.update({
    where: { id: userId },
    data: { password_hash: nextHash },
  });
  res.json({
    code: 200,
    msg: 'success',
    data: { token: signToken(userId, user.role, nextHash) },
  });
});

router.post('/:id/password', requireAdmin, async (req: Request, res: Response) => {
  const id = parseId(req.params.id);
  const { new_pwd: newPassword } = req.body ?? {};
  if (id === null) {
    res.status(400).json({ code: 400, msg: 'invalid_id', data: null });
    return;
  }
  if (!isStrongPassword(newPassword)) {
    res.status(400).json({ code: 400, msg: passwordRule, data: null });
    return;
  }

  const nextHash = await hashPassword(newPassword);
  const result = await prisma.user.updateMany({
    where: { id },
    data: { password_hash: nextHash },
  });
  if (result.count === 0) {
    res.status(404).json({ code: 404, msg: 'user_not_found', data: null });
    return;
  }
  const self = (req as AuthenticatedRequest).user;
  const data = id === Number(self.sub) ? { token: signToken(id, self.role, nextHash) } : null;
  res.json({ code: 200, msg: 'success', data });
});

router.patch('/:id/role', requireAdmin, async (req: Request, res: Response) => {
  const id = parseId(req.params.id);
  const role = typeof req.body?.role === 'string' ? req.body.role.trim() : '';
  if (id === null) {
    res.status(400).json({ code: 400, msg: 'invalid_id', data: null });
    return;
  }
  if (role !== 'user' && role !== 'admin') {
    res.status(400).json({ code: 400, msg: 'invalid_role', data: null });
    return;
  }
  if (id === Number((req as AuthenticatedRequest).user.sub) && role !== 'admin') {
    res.status(400).json({ code: 400, msg: 'cannot_demote_yourself', data: null });
    return;
  }

  const result = await prisma.user.updateMany({ where: { id }, data: { role } });
  if (result.count === 0) {
    res.status(404).json({ code: 404, msg: 'user_not_found', data: null });
    return;
  }
  const user = await prisma.user.findUnique({ where: { id }, select: userSelect });
  res.json({ code: 200, msg: 'success', data: user });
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
  if (id === Number((req as AuthenticatedRequest).user.sub) && status === 0) {
    res.status(400).json({ code: 400, msg: 'cannot_disable_yourself', data: null });
    return;
  }

  const result = await prisma.user.updateMany({ where: { id }, data: { status } });
  if (result.count === 0) {
    res.status(404).json({ code: 404, msg: 'user_not_found', data: null });
    return;
  }
  res.json({ code: 200, msg: 'success', data: { id, status } });
});

router.patch('/:id/profile', requireAdmin, async (req: Request, res: Response) => {
  const id = parseId(req.params.id);
  const profile = req.body?.profile;
  if (id === null) {
    res.status(400).json({ code: 400, msg: 'invalid_id', data: null });
    return;
  }
  if (!isProfile(profile)) {
    res.status(400).json({ code: 400, msg: 'profile_with_name_is_required', data: null });
    return;
  }
  if ((profile.name ?? '').trim().length > 50 || Object.values(profile).some((field) => field.length > 255)) {
    res.status(400).json({ code: 400, msg: 'profile_field_too_long', data: null });
    return;
  }
  if (typeof profile.email === 'string' && profile.email.trim() && !emailPattern.test(profile.email.trim())) {
    res.status(400).json({ code: 400, msg: 'invalid_email', data: null });
    return;
  }

  const result = await prisma.user.updateMany({
    where: { id },
    data: { profile: profile as Prisma.InputJsonValue },
  });
  if (result.count === 0) {
    res.status(404).json({ code: 404, msg: 'user_not_found', data: null });
    return;
  }
  const user = await prisma.user.findUnique({ where: { id }, select: userSelect });
  res.json({ code: 200, msg: 'success', data: user });
});

router.get('/', requireAdmin, async (req: Request, res: Response) => {
  const { page, pageSize } = parsePagination(req.query, 20, 100);

  const role = typeof req.query.role === 'string' ? req.query.role.trim() : '';
  if (role && role !== 'user' && role !== 'admin') {
    res.status(400).json({ code: 400, msg: 'invalid_role', data: null });
    return;
  }
  const rawStatus = req.query.status;
  const status = rawStatus === undefined || rawStatus === '' ? undefined : Number(rawStatus);
  if (status !== undefined && status !== 0 && status !== 1) {
    res.status(400).json({ code: 400, msg: 'invalid_status', data: null });
    return;
  }
  const where: PrismaTypes.UserWhereInput = {
    ...(role ? { role } : {}),
    ...(status !== undefined ? { status } : {}),
  };

  const [total, list] = await prisma.$transaction([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy: { id: 'desc' },
      select: userSelect,
    }),
  ]);

  res.json({ code: 200, msg: 'success', data: { list, page, pageSize, total } });
});

export default router;
