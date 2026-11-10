import { Injectable } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser, TempleContext } from '../decorators/current-user.decorator';
import { AppException } from '../errors/app.exception';
import { PermissionService } from './permission.service';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Resolves a temple the caller may address: same organisation (or PLATFORM_OWNER), else 404 (§3.2). */
@Injectable()
export class TempleAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
  ) {}

  async resolve(user: AuthenticatedUser, templeId: string): Promise<TempleContext> {
    if (!UUID_REGEX.test(templeId)) throw AppException.notFound('Temple not found');
    const temple = await this.prisma.temple.findUnique({ where: { id: templeId } });
    if (!temple || (user.role !== UserRole.PLATFORM_OWNER && temple.organizationId !== user.organizationId)) {
      throw AppException.notFound('Temple not found');
    }
    return { temple, permissions: await this.permissions.getEffective(user, templeId) };
  }
}
