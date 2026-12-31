import { PrismaClient } from '@prisma/client';

export type { Prisma } from '@prisma/client';

  const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

  export const prisma =
    globalForPrisma.prisma ??
    new PrismaClient({
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
 
  if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

// 统一使用数据库时间，避免应用主机时钟漂移导致逾期判定与前端不一致。
export async function dbNow(): Promise<Date> {
  const rows = await prisma.$queryRaw<Array<{ now: Date | string }>>`SELECT NOW() AS now`;
  const value = rows[0]?.now;
  if (value instanceof Date) return value;
  return value ? new Date(value) : new Date();
}
