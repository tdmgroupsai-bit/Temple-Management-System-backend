import { Injectable } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser, TempleContext } from '../decorators/current-user.decorator';
import { AppException } from '../errors/app.exception';
import { PermissionService } from './permission.service';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resolves a temple the caller may address (§3.2). Another organisation's temple is 404. With
 * `requireAccess` (the default) a temple where the caller holds no permission at all is also 404,
 * so staff of one temple cannot confirm the IDs of the others (§14 e2e 4); holding some permissions
 * but not the required ones is a 403 decided by the caller.
 */
@Injectable()
export class TempleAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
  ) {}

  async resolve(user: AuthenticatedUser, templeId: string, { requireAccess = true } = {}): Promise<TempleContext> {
    if (!UUID_REGEX.test(templeId)) throw AppException.notFound('Temple not found');
    const temple = await this.prisma.temple.findUnique({ where: { id: templeId } });
    if (!temple || (user.role !== UserRole.PLATFORM_OWNER && temple.organizationId !== user.organizationId)) {
      throw AppException.notFound('Temple not found');
    }
    const permissions = await this.permissions.getEffective(user, templeId);
    if (requireAccess && permissions.size === 0) throw AppException.notFound('Temple not found');
    return { temple, permissions };
  }
}
