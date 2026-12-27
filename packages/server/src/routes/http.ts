import type { Response } from 'express';

export const INT4_MAX = 2147483647;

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
