import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import apiRouter from './routes/index.js';
import { prisma } from './db.js';

const app = express();
const PORT = process.env.PORT || 3000;
const webDist = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../web/dist',
);

app.use(cors());
app.use(express.json());

app.get('/api/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ code: 200, msg: 'success', data: { status: 'ok', dbConnected: true } });
  } catch {
    res.status(503).json({ code: 503, msg: 'database_unavailable', data: { status: 'degraded', dbConnected: false } });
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
  res.sendFile(path.join(webDist, 'index.html'));
});

app.use((error: Error & { status?: number }, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  const status = error.status === 400 || error.status === 413 ? error.status : 500;
  const msg = status === 400 ? 'invalid_json' : status === 413 ? 'payload_too_large' : 'internal_error';
  res.status(status).json({ code: status, msg, data: null });
});

app.listen(PORT, () => {
  console.log(`Server running on http://127.0.0.1:${PORT}`);
});
