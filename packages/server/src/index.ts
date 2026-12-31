import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import { Prisma } from '@prisma/client';
import apiRouter from './routes/index.js';
import { prisma } from './db.js';
import { assertTokenSecret } from './auth/token.js';
import { requireAdmin, requireAuth } from './auth/require-auth.js';

assertTokenSecret();

const app = express();
const PORT = process.env.PORT || 3000;
const startedAt = new Date().toISOString();

app.disable('x-powered-by');

const trustProxy = process.env.TRUST_PROXY?.trim();
if (trustProxy && trustProxy !== '0' && trustProxy !== 'false') {
  app.set('trust proxy', /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy === 'true' ? 1 : trustProxy);
}
const trustProxyEnabled = Boolean(app.get('trust proxy'));
let warnedProxyHeaders = false;
app.use((req, _res, next) => {
  if (!trustProxyEnabled && !warnedProxyHeaders
    && (req.header('x-forwarded-for') || req.header('cf-connecting-ip'))) {
    warnedProxyHeaders = true;
    console.warn('[rate-limit] 检测到反向代理转发头但未配置 TRUST_PROXY，限流将按代理地址计数；请在 .env 中按实际代理层数设置 TRUST_PROXY');
  }
  next();
});

process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});
const webDist = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../web/dist',
);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' https://static.cloudflareinsights.com; font-src 'self' data:; connect-src 'self' https://cloudflareinsights.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
  );
  next();
});

const corsOrigin = process.env.CORS_ORIGIN?.trim();
if (corsOrigin) {
  const origins = corsOrigin.split(',').map((value) => value.trim()).filter(Boolean);
  app.use(cors({
    origin: origins,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 86400,
  }));
}
app.use(express.json());

function hasNulByte(value: unknown): boolean {
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const current = stack.pop();
    if (typeof current === 'string') {
      if (current.includes('\u0000')) return true;
    } else if (Array.isArray(current)) {
      for (const item of current) stack.push(item);
    } else if (current && typeof current === 'object') {
      for (const item of Object.values(current)) stack.push(item);
    }
  }
  return false;
}

app.use((req, res, next) => {
  if (req.originalUrl.includes('%00') || hasNulByte(req.query) || hasNulByte(req.body) || hasNulByte(req.params)) {
    res.status(400).json({ code: 400, msg: 'invalid_characters', data: null });
    return;
  }
  next();
});

app.get('/api/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ code: 200, msg: 'success', data: { status: 'ok' } });
  } catch {
    res.status(503).json({ code: 503, msg: 'database_unavailable', data: { status: 'degraded' } });
  }
});

app.get('/api/health/details', requireAuth, requireAdmin, async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ code: 200, msg: 'success', data: { status: 'ok', dbConnected: true, startedAt } });
  } catch {
    res.status(503).json({ code: 503, msg: 'database_unavailable', data: { status: 'degraded', dbConnected: false, startedAt } });
  }
});

app.use('/api', apiRouter);
app.use('/api', (_req, res) => {
  res.status(404).json({ code: 404, msg: 'not_found', data: null });
});

app.use(
  express.static(webDist, {
    index: false,
    setHeaders(res, filePath) {
      if (filePath.startsWith(path.join(webDist, 'assets') + path.sep)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    },
  }),
);

const SPA_ROUTES = new Set([
  '/', '/login', '/account', '/users', '/item', '/my-borrows',
  '/borrows', '/borrows/new', '/categories',
]);

function isSpaRoute(pathname: string): boolean {
  if (SPA_ROUTES.has(pathname)) return true;
  if (pathname.length > 1 && pathname.endsWith('/')) {
    return SPA_ROUTES.has(pathname.replace(/\/+$/, '') || '/');
  }
  return false;
}

app.get(/^(?!\/api(?:\/|$)).*/, (req, res) => {
  if (!isSpaRoute(req.path)) {
    res.status(404).json({ code: 404, msg: 'not_found', data: null });
    return;
  }
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(webDist, 'index.html'), { dotfiles: 'allow' });
});

app.use((error: Error & { status?: number; code?: string }, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error.status === 400 || error.status === 413 || error.status === 415) {
    const status = error.status;
    const msg = status === 400 ? 'invalid_json' : status === 413 ? 'payload_too_large' : 'unsupported_media_type';
    res.status(status).json({ code: status, msg, data: null });
    return;
  }
  if (error instanceof Prisma.PrismaClientValidationError
    || (error instanceof Prisma.PrismaClientKnownRequestError && ['P2000', 'P2020', 'P2201'].includes(error.code))) {
    res.status(400).json({ code: 400, msg: 'invalid_request', data: null });
    return;
  }
  console.error(`[error] ${req.method} ${req.originalUrl}`, error);
  res.status(500).json({ code: 500, msg: 'internal_error', data: null });
});

app.listen(PORT, () => {
  console.log(`Server running on http://127.0.0.1:${PORT}`);
});
