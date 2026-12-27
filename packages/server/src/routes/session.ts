import { Router } from 'express';
import type { Request, Response } from 'express';
import { prisma } from '../db.js';
import { hashPassword, needsPasswordRehash, verifyPassword } from '../auth/password.js';
import { revokeToken, signToken } from '../auth/token.js';
import type { AuthenticatedRequest } from '../auth/require-auth.js';

const router: Router = Router();

const DUMMY_PASSWORD_HASH = 'scrypt$f3ab2e1388c9b7dccbd0112fdb85bd5c$45f3819b6848d75013e8556c5b0a5c8ac3225b44f86579c21244ed77845dc473fac8c10a3b479393da78cfd4d17ab6175f6c0522032ec62c616f334d195380c8';

router.post('/', async (req: Request, res: Response) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!username || !password) {
    res.status(400).json({ code: 400, msg: '请输入用户名和密码', data: null });
    return;
  }
  if (username.length > 50 || password.length > 100) {
    res.status(401).json({ code: 401, msg: '用户名或密码错误', data: null });
    return;
  }

  const user = await prisma.user.findUnique({ where: { username } });
  const passwordOk = await verifyPassword(password, user?.password_hash ?? DUMMY_PASSWORD_HASH);
  if (!user || user.status !== 1 || !passwordOk) {
    res.status(401).json({ code: 401, msg: '用户名或密码错误', data: null });
    return;
  }

  let passwordHash = user.password_hash;
  if (needsPasswordRehash(passwordHash)) {
    const nextHash = await hashPassword(password);
    const rehashed = await prisma.user.updateMany({
      where: { id: user.id, password_hash: passwordHash },
      data: { password_hash: nextHash },
    });
    if (rehashed.count > 0) {
      passwordHash = nextHash;
    } else {
      const latest = await prisma.user.findUnique({ where: { id: user.id }, select: { password_hash: true } });
      if (!latest) {
        res.status(401).json({ code: 401, msg: '用户名或密码错误', data: null });
        return;
      }
      passwordHash = latest.password_hash;
    }
  }

  res.json({
    code: 200,
    msg: 'success',
    data: { token: signToken(user.id, user.role, passwordHash), role: user.role },
  });
});

export async function logoutCurrentSession(req: Request, res: Response) {
  const authenticatedRequest = req as AuthenticatedRequest;
  revokeToken(authenticatedRequest.user, authenticatedRequest.authToken);
  res.json({ code: 200, msg: 'success', data: null });
}

export default router;
