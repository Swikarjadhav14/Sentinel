import { PrismaClient } from '@prisma/client';
import { env } from '../config/env';

// Reuse a single PrismaClient instance across the process (and across
// ts-node-dev hot reloads in development) so we don't exhaust the Postgres
// connection pool by creating a fresh client on every reload/import.
declare global {
  // eslint-disable-next-line no-var
  var __prisma: PrismaClient | undefined;
}

export const prisma =
  global.__prisma ??
  new PrismaClient({
    log: env.nodeEnv === 'development' ? ['warn', 'error'] : ['error'],
  });

if (env.nodeEnv === 'development') {
  global.__prisma = prisma;
}

export async function disconnectPrisma(): Promise<void> {
  await prisma.$disconnect();
}
