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

assertTokenSecret();

const app = express();
const PORT = process.env.PORT || 3000;
const startedAt = new Date().toISOString();

process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});
const webDist = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../web/dist',
);

app.use(cors());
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

app.get(/^(?!\/api(?:\/|$)).*/, (req, res) => {
  if (req.path.startsWith('/assets/') || path.extname(req.path)) {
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
