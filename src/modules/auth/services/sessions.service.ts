import { Injectable } from '@nestjs/common';
import { OrganizationStatus, Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';

const USER_CACHE_TTL_MS = 30_000;

export interface SessionUser {
  id: string;
  role: UserRole;
  organizationId: string | null;
  isActive: boolean;
  isDeleted: boolean;
  tokenVersion: number;
  organizationStatus: OrganizationStatus | null;
}

/**
 * Session state for JwtStrategy (§6.4): a 30 s cache of the facts that decide whether an access
 * token is still good, and the one way to end sessions: bump `tokenVersion` and revoke refresh
 * tokens. Callers clear the cache after their transaction commits, so the very next request with
 * an old token gets 401 TOKEN_REVOKED.
 */
@Injectable()
export class SessionsService {
  private readonly cache = new Map<string, { user: SessionUser | null; expiresAt: number }>();

  constructor(private readonly prisma: PrismaService) {}

  async getUser(userId: string): Promise<SessionUser | null> {
    const hit = this.cache.get(userId);
    if (hit && hit.expiresAt > Date.now()) return hit.user;
    const row = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        organizationId: true,
        isActive: true,
        isDeleted: true,
        tokenVersion: true,
        organization: { select: { status: true } },
      },
    });
    const user: SessionUser | null = row
      ? {
          id: row.id,
          role: row.role,
          organizationId: row.organizationId,
          isActive: row.isActive,
          isDeleted: row.isDeleted,
          tokenVersion: row.tokenVersion,
          organizationStatus: row.organization?.status ?? null,
        }
      : null;
    this.cache.set(userId, { user, expiresAt: Date.now() + USER_CACHE_TTL_MS });
    return user;
  }

  /**
   * Ends every session of the matching users: stale tokenVersion, and their refresh tokens removed.
   * (Removed, not flagged: a `revoked` row means one thing only, "this token was exchanged for a
   * new one", which is what lets AuthService.refresh recognise a stolen token being replayed.)
   */
  async revokeSessions(tx: Prisma.TransactionClient, where: Prisma.UserWhereInput): Promise<void> {
    await tx.user.updateMany({ where, data: { tokenVersion: { increment: 1 } } });
    await tx.refreshToken.deleteMany({ where: { user: where } });
  }

  /** Call after any change to users' status, role, tokenVersion or their organisation's status. */
  invalidateCache(): void {
    this.cache.clear();
  }
}
