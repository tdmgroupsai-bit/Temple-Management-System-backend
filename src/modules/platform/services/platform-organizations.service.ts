import { Injectable } from '@nestjs/common';
import { OrganizationStatus, Prisma, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { createPresetDesignations } from '../../../common/permissions/designation-presets';
import { ErrorCode } from '../../../common/errors/error-codes';
import { paginate } from '../../../common/utils/pagination';
import { sanitizeUser } from '../../../common/utils/sanitize-user';
import { uniqueSlug } from '../../../common/utils/slug';
import { AuditService } from '../../audit/services/audit.service';
import { BCRYPT_ROUNDS } from '../../auth/services/auth.service';
import { SessionsService } from '../../auth/services/sessions.service';
import {
  CreateOrganizationDto,
  ListOrganizationsQueryDto,
  ReactivateOrganizationDto,
  SuspendOrganizationDto,
  UpdateOrganizationDto,
} from '../dto/organization.dto';

/** Organisations, managed by PLATFORM_OWNER (§10.1). */
@Injectable()
export class PlatformOrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
    private readonly audit: AuditService,
  ) {}

  private async getOrThrow(id: string) {
    const organization = await this.prisma.organization.findUnique({ where: { id } });
    if (!organization) throw AppException.notFound('Organisation not found');
    return organization;
  }

  async create(actor: AuthenticatedUser, dto: CreateOrganizationDto) {
    const slug = await uniqueSlug(
      dto.name,
      async (s) => !!(await this.prisma.organization.findUnique({ where: { slug: s } })),
    );
    const passwordHash = await bcrypt.hash(dto.superAdmin.password, BCRYPT_ROUNDS);

    return this.prisma.$transaction(async (tx) => {
      const organization = await tx.organization.create({
        data: {
          name: dto.name,
          slug,
          contactEmail: dto.contactEmail,
          contactPhone: dto.contactPhone,
          plan: dto.plan,
          maxTemples: dto.maxTemples,
          maxStaff: dto.maxStaff,
        },
      });
      const superAdmin = await tx.user.create({
        data: {
          organizationId: organization.id,
          role: UserRole.SUPER_ADMIN,
          email: dto.superAdmin.email,
          phone: dto.superAdmin.phone,
          passwordHash,
          firstName: dto.superAdmin.firstName,
          lastName: dto.superAdmin.lastName,
          createdById: actor.userId,
        },
      });
      await createPresetDesignations(tx, organization.id);
      await this.audit.log(
        {
          action: 'organization.created',
          entityType: 'Organization',
          entityId: organization.id,
          after: { ...organization, superAdminId: superAdmin.id },
          actor,
          organizationId: organization.id,
        },
        tx,
      );
      return { ...organization, superAdmin: sanitizeUser(superAdmin) };
    });
  }

  findAll(query: ListOrganizationsQueryDto) {
    const where: Prisma.OrganizationWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.plan ? { plan: query.plan } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { slug: { contains: query.search, mode: 'insensitive' } },
              { contactEmail: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    return paginate(
      query,
      (args) => this.prisma.organization.findMany({ where, orderBy: { createdAt: 'desc' }, ...args }),
      () => this.prisma.organization.count({ where }),
    );
  }

  findOne(id: string) {
    return this.getOrThrow(id);
  }

  async update(actor: AuthenticatedUser, id: string, dto: UpdateOrganizationDto) {
    const before = await this.getOrThrow(id);
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.organization.update({ where: { id }, data: dto });
      await this.audit.log(
        {
          action: 'organization.updated',
          entityType: 'Organization',
          entityId: id,
          before,
          after,
          actor,
          organizationId: id,
        },
        tx,
      );
      return after;
    });
  }

  async suspend(actor: AuthenticatedUser, id: string, dto: SuspendOrganizationDto) {
    const before = await this.getOrThrow(id);
    if (before.status !== OrganizationStatus.ACTIVE) {
      throw AppException.conflict(ErrorCode.CONFLICT, 'Only an active organisation can be suspended');
    }
    const after = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.organization.update({
        where: { id },
        data: { status: OrganizationStatus.SUSPENDED, suspendedAt: new Date(), suspendedReason: dto.reason },
      });
      await this.sessions.revokeSessions(tx, { organizationId: id });
      await this.audit.log(
        {
          action: 'organization.suspended',
          entityType: 'Organization',
          entityId: id,
          before,
          after: updated,
          actor,
          organizationId: id,
        },
        tx,
      );
      return updated;
    });
    this.sessions.invalidateCache();
    return after;
  }

  /** Does not reactivate users that were deactivated individually (§10.1). */
  async reactivate(actor: AuthenticatedUser, id: string, dto: ReactivateOrganizationDto) {
    const before = await this.getOrThrow(id);
    if (before.status !== OrganizationStatus.SUSPENDED) {
      throw AppException.conflict(ErrorCode.CONFLICT, 'Only a suspended organisation can be reactivated');
    }
    const after = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.organization.update({
        where: { id },
        data: { status: OrganizationStatus.ACTIVE, suspendedAt: null, suspendedReason: null },
      });
      await this.audit.log(
        {
          action: 'organization.reactivated',
          entityType: 'Organization',
          entityId: id,
          before,
          after: { ...updated, reason: dto.reason ?? null },
          actor,
          organizationId: id,
        },
        tx,
      );
      return updated;
    });
    this.sessions.invalidateCache();
    return after;
  }

  async archive(actor: AuthenticatedUser, id: string) {
    const before = await this.getOrThrow(id);
    if (before.isDemo)
      throw AppException.forbidden(ErrorCode.PERMISSION_DENIED, 'The demo organisation cannot be archived');
    if (before.status === OrganizationStatus.ARCHIVED) {
      throw AppException.conflict(ErrorCode.CONFLICT, 'Organisation is already archived');
    }
    const after = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.organization.update({ where: { id }, data: { status: OrganizationStatus.ARCHIVED } });
      await this.sessions.revokeSessions(tx, { organizationId: id });
      await this.audit.log(
        {
          action: 'organization.archived',
          entityType: 'Organization',
          entityId: id,
          before,
          after: updated,
          actor,
          organizationId: id,
        },
        tx,
      );
      return updated;
    });
    this.sessions.invalidateCache();
    return after;
  }
}
