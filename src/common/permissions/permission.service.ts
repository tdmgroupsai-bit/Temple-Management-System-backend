import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { OrganizationStatus, TempleMemberType, UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../decorators/current-user.decorator';
import { ALL_PERMISSION_KEYS, PermissionKey } from './permission-catalog';

export const RBAC_CHANGED = 'rbac.changed';
export interface RbacChangedEvent {
  organizationId: string;
}

const CACHE_TTL_MS = 60_000;

interface CacheEntry {
  organizationId: string;
  permissions: Set<string>;
  expiresAt: number;
}

/**
 * Effective permissions of a user at a temple (§6.3), cached per `userId:templeId` for 60 s.
 * The whole organisation's cache is cleared on `rbac.changed`, so designation and membership
 * changes apply on the next request without logging in again (§6.4).
 */
@Injectable()
export class PermissionService {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(private readonly prisma: PrismaService) {}

  @OnEvent(RBAC_CHANGED)
  handleRbacChanged(event: RbacChangedEvent): void {
    for (const [key, entry] of this.cache) {
      if (entry.organizationId === event.organizationId) this.cache.delete(key);
    }
  }

  clearAll(): void {
    this.cache.clear();
  }

  async getEffective(user: AuthenticatedUser, templeId: string): Promise<Set<string>> {
    const cacheKey = `${user.userId}:${templeId}`;
    const hit = this.cache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) return hit.permissions;

    const { organizationId, permissions } = await this.resolve(user, templeId);
    if (organizationId) {
      this.cache.set(cacheKey, { organizationId, permissions, expiresAt: Date.now() + CACHE_TTL_MS });
    }
    return permissions;
  }

  async has(user: AuthenticatedUser, templeId: string, key: PermissionKey): Promise<boolean> {
    return (await this.getEffective(user, templeId)).has(key);
  }

  private async resolve(
    user: AuthenticatedUser,
    templeId: string,
  ): Promise<{ organizationId: string | null; permissions: Set<string> }> {
    const none = new Set<string>();
    const temple = await this.prisma.temple.findUnique({
      where: { id: templeId },
      select: { organizationId: true, isActive: true, organization: { select: { status: true } } },
    });
    if (!temple) return { organizationId: null, permissions: none };
    const result = (permissions: Set<string>) => ({ organizationId: temple.organizationId, permissions });

    if (user.role === UserRole.PLATFORM_OWNER) return result(new Set(ALL_PERMISSION_KEYS));
    if (user.organizationId !== temple.organizationId) return result(none);
    if (!temple.isActive || temple.organization.status !== OrganizationStatus.ACTIVE) return result(none);

    const account = await this.prisma.user.findUnique({
      where: { id: user.userId },
      select: { isActive: true, isDeleted: true },
    });
    if (!account || !account.isActive || account.isDeleted) return result(none);

    switch (user.role) {
      case UserRole.SUPER_ADMIN:
        return result(new Set(ALL_PERMISSION_KEYS));
      case UserRole.TEMPLE_ADMIN: {
        const membership = await this.prisma.templeMember.findFirst({
          where: { templeId, userId: user.userId, memberType: TempleMemberType.ADMIN, isActive: true },
          select: { id: true },
        });
        return result(membership ? new Set(ALL_PERMISSION_KEYS) : none);
      }
      case UserRole.STAFF: {
        const membership = await this.prisma.templeMember.findFirst({
          where: {
            templeId,
            userId: user.userId,
            memberType: TempleMemberType.STAFF,
            isActive: true,
            designation: { isActive: true, temples: { some: { templeId } } },
          },
          select: { designation: { select: { permissions: { select: { permission: { select: { key: true } } } } } } },
        });
        const keys = membership?.designation?.permissions.map((p) => p.permission.key) ?? [];
        return result(new Set(keys));
      }
      default:
        return result(none);
    }
  }

  /**
   * Active users who hold `key` at a temple: the org's Super Admins, the temple's active admins,
   * and staff whose active, enabled designation grants it. Used to pick notification recipients.
   */
  async usersWithPermission(templeId: string, key: PermissionKey): Promise<string[]> {
    const temple = await this.prisma.temple.findUnique({ where: { id: templeId }, select: { organizationId: true } });
    if (!temple) return [];
    const activeUser = { isActive: true, isDeleted: false };
    const [superAdmins, members] = await Promise.all([
      this.prisma.user.findMany({
        where: { organizationId: temple.organizationId, role: UserRole.SUPER_ADMIN, ...activeUser },
        select: { id: true },
      }),
      this.prisma.templeMember.findMany({
        where: {
          templeId,
          isActive: true,
          OR: [
            { memberType: TempleMemberType.ADMIN, user: { role: UserRole.TEMPLE_ADMIN, ...activeUser } },
            {
              memberType: TempleMemberType.STAFF,
              user: { role: UserRole.STAFF, ...activeUser },
              designation: {
                isActive: true,
                temples: { some: { templeId } },
                permissions: { some: { permission: { key } } },
              },
            },
          ],
        },
        select: { userId: true },
      }),
    ]);
    return [...new Set([...superAdmins.map((u) => u.id), ...members.map((m) => m.userId)])];
  }
}
