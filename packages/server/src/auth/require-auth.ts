import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../db.js';
import { fingerprintPassword, verifyToken, type SessionClaims } from './token.js';

export interface AuthUser {
  id: number;
  username: string;
  role: string;
  profile: unknown;
  status: number;
  created_at: Date;
  updated_at: Date;
}

export type AuthenticatedRequest = Request & { user: SessionClaims; authUser: AuthUser; authToken: string };

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = /^Bearer\s+(.+)$/i.exec(req.header('authorization') ?? '');
  const token = authHeader?.[1];
  const claims = token ? await verifyToken(token) : null;

  if (!token || !claims) {
    res.status(401).json({ code: 401, msg: 'login_required', data: null });
    return;
  }

  const user = await prisma.user.findUnique({
    where: { id: Number(claims.sub) },
    select: {
      id: true,
      username: true,
      role: true,
      profile: true,
      status: true,
      created_at: true,
      updated_at: true,
      password_hash: true,
      token_version: true,
    },
  });
  if (!user || user.status !== 1) {
    res.status(401).json({ code: 401, msg: 'user_not_active', data: null });
    return;
  }
  if (claims.pwd !== fingerprintPassword(user.password_hash)
    || (claims.ver ?? 0) !== user.token_version) {
    res.status(401).json({ code: 401, msg: 'session_expired', data: null });
    return;
  }

  const { password_hash: _passwordHash, token_version: _tokenVersion, ...authUser } = user;
  (req as AuthenticatedRequest).user = { ...claims, role: user.role };
  (req as AuthenticatedRequest).authUser = authUser;
  (req as AuthenticatedRequest).authToken = token;
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const user = (req as AuthenticatedRequest).user;
  if (user?.role !== 'admin') {
    res.status(403).json({ code: 403, msg: 'admin_required', data: null });
    return;
  }
  next();
}
