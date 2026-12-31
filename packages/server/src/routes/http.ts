import type { Request, Response } from 'express';

export const INT4_MAX = 2147483647;

export const escapeLike = (value: string) => value.replace(/[\\%_]/g, '\\$&');

export function clientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function parseId(raw: unknown): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 && id <= INT4_MAX ? id : null;
}

export function parsePagination(
  query: Record<string, unknown>,
  defaultPageSize: number,
  maxPageSize: number,
) {
  const page = Math.min(Math.max(Math.floor(Number(query.page)) || 1, 1), 1_000_000);
  const pageSize = Math.min(
    Math.max(Math.floor(Number(query.pageSize)) || defaultPageSize, 1),
    maxPageSize,
  );
  return { page, pageSize };
}

export function sendError(res: Response, status: number, msg: string, data: unknown = null) {
  res.status(status).json({ code: status, msg, data });
}

export function profileName(profile: unknown): string {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return '';
  const name = (profile as Record<string, unknown>).name;
  return typeof name === 'string' ? name.trim() : '';
}

function isValidDateInput(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return false;
  const pad = (count: number) => String(count).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` === value;
}

export function parseDateRange(query: Record<string, unknown>):
  | { ok: true; start: Date | null; end: Date | null }
  | { ok: false; error: 'invalid_date_range' } {
  const startRaw = query.start;
  const endRaw = query.end;
  if ((startRaw !== undefined && startRaw !== '' && typeof startRaw !== 'string')
    || (endRaw !== undefined && endRaw !== '' && typeof endRaw !== 'string')) {
    return { ok: false, error: 'invalid_date_range' };
  }
  const startText = typeof startRaw === 'string' && startRaw !== '' ? startRaw : null;
  const endText = typeof endRaw === 'string' && endRaw !== '' ? endRaw : null;
  if ((startText !== null && !isValidDateInput(startText))
    || (endText !== null && !isValidDateInput(endText))) {
    return { ok: false, error: 'invalid_date_range' };
  }
  const start = startText ? new Date(`${startText}T00:00:00`) : null;
  const end = endText ? new Date(`${endText}T23:59:59.999`) : null;
  if (start && end && start.getTime() > end.getTime()) {
    return { ok: false, error: 'invalid_date_range' };
  }
  return { ok: true, start, end };
}
