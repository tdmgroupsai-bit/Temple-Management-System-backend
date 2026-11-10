import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { OrganizationStatus, Prisma, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { sanitizeUser } from '../../../common/utils/sanitize-user';
import {
  CreateOrganizationDto,
  ListOrganizationsQueryDto,
  ReactivateOrganizationDto,
  SuspendOrganizationDto,
  UpdateOrganizationDto,
} from '../dto/organization.dto';

const SALT_ROUNDS = 10;

@Injectable()
export class PlatformOrganizationsService {
  constructor(private readonly prisma: PrismaService) {}

  private async generateUniqueSlug(name: string): Promise<string> {
    const base =
      name
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)+/g, '') || 'org';
    let slug = base;
    for (let suffix = 2; await this.prisma.organization.findUnique({ where: { slug } }); suffix++) {
      slug = `${base}-${suffix}`;
    }
    return slug;
  }

  private async getOrThrow(id: string) {
    const organization = await this.prisma.organization.findUnique({ where: { id } });
    if (!organization) throw new NotFoundException('Organisation not found');
    return organization;
  }

  async create(actor: AuthenticatedUser, dto: CreateOrganizationDto) {
    const slug = await this.generateUniqueSlug(dto.name);
    const passwordHash = await bcrypt.hash(dto.superAdmin.password, SALT_ROUNDS);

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
          email: dto.superAdmin.email.toLowerCase(),
          phone: dto.superAdmin.phone,
          passwordHash,
          firstName: dto.superAdmin.firstName,
          lastName: dto.superAdmin.lastName,
          createdById: actor.userId,
        },
      });
      return { ...organization, superAdmin: sanitizeUser(superAdmin) };
    });
  }

  async findAll(query: ListOrganizationsQueryDto) {
    const where: Prisma.OrganizationWhereInput = {};
    if (query.status) where.status = query.status;
    if (query.plan) where.plan = query.plan;
    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { contactEmail: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    return this.prisma.organization.findMany({ where, orderBy: { createdAt: 'desc' } });
  }

  findOne(id: string) {
    return this.getOrThrow(id);
  }

  async update(id: string, dto: UpdateOrganizationDto) {
    await this.getOrThrow(id);
    return this.prisma.organization.update({ where: { id }, data: dto });
  }

  async suspend(id: string, dto: SuspendOrganizationDto) {
    const organization = await this.getOrThrow(id);
    if (organization.status === OrganizationStatus.SUSPENDED) {
      throw new ConflictException('Organisation is already suspended');
    }
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.organization.update({
        where: { id },
        data: { status: OrganizationStatus.SUSPENDED, suspendedAt: new Date(), suspendedReason: dto.reason },
      });
      await this.revokeAllSessions(tx, id);
      return updated;
    });
  }

  async reactivate(id: string, _dto: ReactivateOrganizationDto) {
    const organization = await this.getOrThrow(id);
    if (organization.status !== OrganizationStatus.SUSPENDED) {
      throw new ConflictException('Organisation is not suspended');
    }
    return this.prisma.organization.update({
      where: { id },
      data: { status: OrganizationStatus.ACTIVE, suspendedAt: null, suspendedReason: null },
    });
  }

  async archive(id: string) {
    const organization = await this.getOrThrow(id);
    if (organization.isDemo) throw new ForbiddenException('The demo organisation cannot be archived');
    if (organization.status === OrganizationStatus.ARCHIVED) {
      throw new ConflictException('Organisation is already archived');
    }
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.organization.update({ where: { id }, data: { status: OrganizationStatus.ARCHIVED } });
      await this.revokeAllSessions(tx, id);
      return updated;
    });
  }

  /** Kills every session in the org: stale tokenVersion for access tokens, revoked refresh tokens. */
  private async revokeAllSessions(tx: Prisma.TransactionClient, organizationId: string) {
    await tx.user.updateMany({ where: { organizationId }, data: { tokenVersion: { increment: 1 } } });
    await tx.refreshToken.updateMany({
      where: { revoked: false, user: { organizationId } },
      data: { revoked: true },
    });
  }
}
