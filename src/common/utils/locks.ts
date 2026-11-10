import { Prisma } from '@prisma/client';

/**
 * Transaction-scoped Postgres advisory lock on a text key: concurrent transactions using the same
 * key run one after another, and the lock is released at commit or rollback.
 */
export async function advisoryXactLock(tx: Prisma.TransactionClient, key: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
}
