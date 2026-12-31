import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import type { Prisma as PrismaTypes } from '../db.js';
import { prisma } from '../db.js';
import { requireAdmin } from '../auth/require-auth.js';
import type { AuthenticatedRequest } from '../auth/require-auth.js';
import { hashPassword, isStrongPassword, verifyPassword } from '../auth/password.js';
import { signToken } from '../auth/token.js';
import { WindowLimiter } from '../rate-limit.js';
import { clientIp, parseId, parsePagination } from './http.js';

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
const phonePattern = /^(?:(?:\+?86)?1[3-9]\d{9}|0\d{2,3}-?\d{7,8})$/;
const usernamePattern = /^[0-9A-Za-z]{4,50}$/;
const escapeLike = (value: string) => value.replace(/[\\%_]/g, '\\$&');

// 只统计成功注册的次数，避免重名、格式错误或共享出口误伤正常注册。
const registerLimiter = new WindowLimiter(30, 60 * 60 * 1000);

export function registerRateLimit(req: Request, res: Response, next: NextFunction): void {
  const result = registerLimiter.consume(clientIp(req));
  if (!result.allowed) {
    res.setHeader('Retry-After', String(result.retryAfterSeconds));
    res.status(429).json({ code: 429, msg: 'too_many_requests', data: null });
    return;
  }
  next();
}

function isProfile(value: unknown): value is Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const profile = value as Record<string, unknown>;
  return typeof profile.name === 'string'
    && profile.name.trim().length > 0
    && Object.values(profile).every((field) => typeof field === 'string');
}

function profilePhoneOf(profile: unknown): string {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return '';
  const phone = (profile as Record<string, unknown>).phone;
  return typeof phone === 'string' ? phone.trim() : '';
}

// 存量账号可能保存了旧规则下的联系电话；未改动时放行，避免改姓名/邮箱也被拦住。
function validateProfile(profile: unknown, existingPhone = ''): string | null {
  if (!isProfile(profile)) return 'profile_with_name_is_required';
  if ((profile.name ?? '').trim().length > 50
    || Object.values(profile).some((field) => field.length > 255)) {
    return 'profile_field_too_long';
  }
  if (typeof profile.email === 'string' && profile.email.trim() && !emailPattern.test(profile.email.trim())) {
    return 'invalid_email';
  }
  if (typeof profile.phone === 'string' && profile.phone.trim()
    && !phonePattern.test(profile.phone.trim()) && profile.phone.trim() !== existingPhone) {
    return 'invalid_phone';
  }
  return null;
}

export async function registerUser(req: Request, res: Response) {
  const ip = clientIp(req);
  let created = false;
  try {
    const { username, password, profile } = req.body ?? {};
    const normalizedUsername = typeof username === 'string' ? username.trim().toLowerCase() : '';

    if (!usernamePattern.test(normalizedUsername)) {
      res.status(400).json({ code: 400, msg: 'invalid_username', data: null });
      return;
    }
    if (!isStrongPassword(password)) {
      res.status(400).json({ code: 400, msg: 'password_rule', data: null });
      return;
    }
    const profileError = validateProfile(profile);
    if (profileError) {
      res.status(400).json({ code: 400, msg: profileError, data: null });
      return;
    }

    const existing = await prisma.user.findFirst({
      where: { username: { equals: normalizedUsername, mode: 'insensitive' } },
      select: { id: true },
    });
    if (existing) {
      res.status(409).json({ code: 409, msg: 'username_already_exists', data: null });
      return;
    }
    const user = await prisma.user.create({
      data: {
        username: normalizedUsername,
        password_hash: await hashPassword(password),
        role: 'user',
        profile: profile as Prisma.InputJsonValue,
      },
      select: userSelect,
    });
    created = true;
    res.status(201).json({ code: 201, msg: 'success', data: user });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      res.status(409).json({ code: 409, msg: 'username_already_exists', data: null });
      return;
    }
    throw error;
  } finally {
    // 名额在中间件已同步预占；校验失败、重名或创建异常时归还，保证只统计成功注册。
    if (!created) registerLimiter.refund(ip);
  }
}

router.get('/me', (req: Request, res: Response) => {
  res.json({ code: 200, msg: 'success', data: (req as AuthenticatedRequest).authUser });
});

router.patch('/me', async (req: Request, res: Response) => {
  const userId = Number((req as AuthenticatedRequest).user.sub);
  // 学号/工号为身份标识，PATCH /me 不接受修改 username（传入也会被忽略）。
  const { name, email, phone } = req.body ?? {};
  const normalizedName = typeof name === 'string' ? name.trim() : '';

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
  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: { status: true, profile: true },
  });
  if (!existing || existing.status !== 1) {
    res.status(401).json({ code: 401, msg: 'user_not_active', data: null });
    return;
  }

  if (phone != null && (typeof phone !== 'string' || phone.length > 30)) {
    res.status(400).json({ code: 400, msg: 'invalid_phone', data: null });
    return;
  }
  if (typeof phone === 'string' && phone.trim() && !phonePattern.test(phone.trim())
    && phone.trim() !== profilePhoneOf(existing.profile)) {
    res.status(400).json({ code: 400, msg: 'invalid_phone', data: null });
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

  const user = await prisma.user.update({
    where: { id: userId },
    data: {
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
});

router.post('/me/password', async (req: Request, res: Response) => {
  const userId = Number((req as AuthenticatedRequest).user.sub);
  const { old_pwd: oldPassword, new_pwd: newPassword } = req.body ?? {};
  if (!isStrongPassword(newPassword)) {
    res.status(400).json({ code: 400, msg: 'password_rule', data: null });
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
  if (newPassword === oldPassword) {
    res.status(400).json({ code: 400, msg: 'new_password_cannot_be_the_same_as_old', data: null });
    return;
  }

  const nextHash = await hashPassword(newPassword);
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { password_hash: nextHash, token_version: { increment: 1 } },
    select: { role: true, token_version: true },
  });
  res.json({
    code: 200,
    msg: 'success',
    data: { token: signToken(userId, updated.role, nextHash, updated.token_version) },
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
    res.status(400).json({ code: 400, msg: 'password_rule', data: null });
    return;
  }

  const nextHash = await hashPassword(newPassword);
  const result = await prisma.user.updateMany({
    where: { id },
    data: { password_hash: nextHash, token_version: { increment: 1 } },
  });
  if (result.count === 0) {
    res.status(404).json({ code: 404, msg: 'user_not_found', data: null });
    return;
  }
  const self = (req as AuthenticatedRequest).user;
  let data: { token: string } | null = null;
  if (id === Number(self.sub)) {
    const updated = await prisma.user.findUnique({
      where: { id },
      select: { role: true, token_version: true },
    });
    if (updated) data = { token: signToken(id, updated.role, nextHash, updated.token_version) };
  }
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

  const result = await prisma.user.updateMany({
    where: { id },
    data: {
      status,
      ...(status === 0 ? { token_version: { increment: 1 } } : {}),
    },
  });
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
  const current = await prisma.user.findUnique({
    where: { id },
    select: { profile: true },
  });
  if (!current) {
    res.status(404).json({ code: 404, msg: 'user_not_found', data: null });
    return;
  }
  const profileError = validateProfile(profile, profilePhoneOf(current.profile));
  if (profileError) {
    res.status(400).json({ code: 400, msg: profileError, data: null });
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
  const query = (typeof req.query.q === 'string' ? req.query.q.trim() : '').slice(0, 50);
  if (query) {
    const like = `%${escapeLike(query)}%`;
    const matched = await prisma.$queryRaw<Array<{ id: number }>>`
      SELECT id FROM sys_user
      WHERE username ILIKE ${like}
         OR COALESCE(profile->>'name', '') ILIKE ${like}
    `;
    where.id = { in: matched.map((row) => Number(row.id)) };
  }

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
