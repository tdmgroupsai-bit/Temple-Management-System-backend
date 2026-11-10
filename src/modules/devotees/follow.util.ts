import { FollowSource, Prisma } from '@prisma/client';

/**
 * Adds a temple to a user's "My Temples" (§10.14). An existing follow keeps its original source,
 * so a devotee who followed first and pledged later stays FOLLOWED.
 */
export async function ensureFollow(
  tx: Prisma.TransactionClient,
  userId: string,
  templeId: string,
  source: FollowSource,
): Promise<void> {
  await tx.templeFollow.upsert({
    where: { userId_templeId: { userId, templeId } },
    update: {},
    create: { userId, templeId, source },
  });
}
