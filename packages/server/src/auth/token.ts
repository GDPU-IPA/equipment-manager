import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { prisma } from '../db.js';

export interface SessionClaims {
  sub: string;
  role: string;
  exp: number;
  jti?: string;
  pwd: string;
  ver?: number;
}

export function fingerprintPassword(passwordHash: string): string {
  return createHash('sha256').update(passwordHash).digest('base64url').slice(0, 22);
}

// 进程内缓存，实际吊销状态以 revoked_token 表为准。
const revokedTokens = new Map<string, number>();

export function assertTokenSecret(): string {
  const value = process.env.JWT_SECRET;
  if (!value || Buffer.byteLength(value) < 32) {
    throw new Error('JWT_SECRET must be configured with at least 32 bytes');
  }
  return value;
}

function revocationKey(claims: SessionClaims, token: string): string {
  return claims.jti ?? createHash('sha256').update(token).digest('hex');
}

export function signToken(userId: number, role: string, passwordHash: string, tokenVersion = 0): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    sub: String(userId),
    role,
    exp: Math.floor(Date.now() / 1000) + 8 * 60 * 60,
    jti: randomUUID(),
    pwd: fingerprintPassword(passwordHash),
    ver: tokenVersion,
  })).toString('base64url');
  const unsigned = `${header}.${payload}`;
  const signature = createHmac('sha256', assertTokenSecret()).update(unsigned).digest('base64url');
  return `${unsigned}.${signature}`;
}

export async function revokeToken(claims: SessionClaims, token: string): Promise<void> {
  const key = revocationKey(claims, token);
  revokedTokens.set(key, claims.exp);
  const expiresAt = new Date(claims.exp * 1000);
  await prisma.revokedToken.upsert({
    where: { jti: key },
    create: { jti: key, expires_at: expiresAt },
    update: { expires_at: expiresAt },
  });
  await prisma.revokedToken.deleteMany({ where: { expires_at: { lt: new Date() } } }).catch(() => {});
}

export async function verifyToken(token: string): Promise<SessionClaims | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  let claims: SessionClaims;
  try {
    const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];
    const header = JSON.parse(Buffer.from(headerPart, 'base64url').toString()) as { alg?: string };
    if (header.alg !== 'HS256') return null;

    const expected = createHmac('sha256', assertTokenSecret()).update(`${headerPart}.${payloadPart}`).digest();
    const actual = Buffer.from(signaturePart, 'base64url');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

    const payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString()) as Partial<SessionClaims>;
    if (typeof payload.sub !== 'string' || !/^\d+$/.test(payload.sub)) return null;
    if (typeof payload.role !== 'string' || typeof payload.exp !== 'number' || payload.exp <= Date.now() / 1000) return null;
    if (payload.jti !== undefined && typeof payload.jti !== 'string') return null;
    if (typeof payload.pwd !== 'string' || !payload.pwd) return null;
    if (payload.ver !== undefined && (typeof payload.ver !== 'number' || !Number.isInteger(payload.ver))) return null;
    claims = payload as SessionClaims;
  } catch {
    return null;
  }

  const nowSeconds = Date.now() / 1000;
  for (const [jti, expiresAt] of revokedTokens) {
    if (expiresAt <= nowSeconds) revokedTokens.delete(jti);
  }
  const key = revocationKey(claims, token);
  if (revokedTokens.has(key)) return null;
  const persisted = await prisma.revokedToken.findUnique({ where: { jti: key }, select: { jti: true } });
  if (persisted) {
    revokedTokens.set(key, claims.exp);
    return null;
  }
  return claims;
}
