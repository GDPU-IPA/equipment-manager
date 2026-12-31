import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../db.js';
import { hashPassword, needsPasswordRehash, verifyPassword } from '../auth/password.js';
import { revokeToken, signToken } from '../auth/token.js';
import type { AuthenticatedRequest } from '../auth/require-auth.js';
import { FailureLimiter } from '../rate-limit.js';
import { clientIp } from './http.js';

const router: Router = Router();

const DUMMY_PASSWORD_HASH = 'scrypt$f3ab2e1388c9b7dccbd0112fdb85bd5c$45f3819b6848d75013e8556c5b0a5c8ac3225b44f86579c21244ed77845dc473fac8c10a3b479393da78cfd4d17ab6175f6c0522032ec62c616f334d195380c8';

const loginFailures = new FailureLimiter(5, 15 * 60 * 1000);
// 单 IP 失败总阈值放宽，降低校园网共享出口被个别人拖到 429 的概率。
const loginIpFailures = new FailureLimiter(300, 15 * 60 * 1000);

function accountKey(req: Request, username: string): string {
  return `${clientIp(req)}|${username.trim().toLowerCase().slice(0, 64)}`;
}

export function loginRateLimit(req: Request, res: Response, next: NextFunction): void {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const ip = clientIp(req);
  const account = username ? accountKey(req, username) : '';
  const retryAfter = Math.max(
    loginIpFailures.retryAfterSeconds(ip),
    account ? loginFailures.retryAfterSeconds(account) : 0,
  );
  if (retryAfter > 0) {
    res.setHeader('Retry-After', String(retryAfter));
    res.status(429).json({ code: 429, msg: 'too_many_login_attempts', data: null });
    return;
  }
  // 在进入异步查库/校验密码之前同步预占名额，避免并发请求同时穿过上限。
  if (username && password) {
    if (account) loginFailures.reserve(account);
    loginIpFailures.reserve(ip);
  }
  next();
}

router.post('/', loginRateLimit, async (req: Request, res: Response) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!username || !password) {
    res.status(400).json({ code: 400, msg: 'username_and_password_required', data: null });
    return;
  }
  if (username.length > 50 || password.length > 100) {
    res.status(401).json({ code: 401, msg: 'invalid_credentials', data: null });
    return;
  }

  const user = await prisma.user.findFirst({
    where: { username: { equals: username, mode: 'insensitive' } },
  });
  const passwordOk = await verifyPassword(password, user?.password_hash ?? DUMMY_PASSWORD_HASH);
  if (!user || user.status !== 1 || !passwordOk) {
    res.status(401).json({ code: 401, msg: 'invalid_credentials', data: null });
    return;
  }
  loginFailures.reset(accountKey(req, username));
  loginFailures.reset(accountKey(req, user.username));
  loginIpFailures.refund(clientIp(req));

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
      const latest = await prisma.user.findUnique({
        where: { id: user.id },
        select: { password_hash: true, token_version: true },
      });
      if (!latest) {
        res.status(401).json({ code: 401, msg: 'invalid_credentials', data: null });
        return;
      }
      passwordHash = latest.password_hash;
      user.token_version = latest.token_version;
    }
  }

  res.json({
    code: 200,
    msg: 'success',
    data: { token: signToken(user.id, user.role, passwordHash, user.token_version), role: user.role },
  });
});

export async function logoutCurrentSession(req: Request, res: Response) {
  const authenticatedRequest = req as AuthenticatedRequest;
  await revokeToken(authenticatedRequest.user, authenticatedRequest.authToken);
  res.json({ code: 200, msg: 'success', data: null });
}

export default router;
