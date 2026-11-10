import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Prisma, TempleMemberType } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { isPermissionKey } from '../../../common/permissions/permission-catalog';
import { RBAC_CHANGED, RbacChangedEvent } from '../../../common/permissions/permission.service';
import { paginate } from '../../../common/utils/pagination';
import { uniqueSlug } from '../../../common/utils/slug';
import { displayName } from '../../../common/utils/user-summary';
import { AuditService } from '../../audit/services/audit.service';
import {
  CreateDesignationDto,
  ListDesignationsQueryDto,
  SetDesignationPermissionsDto,
  UpdateDesignationDto,
} from '../dto/designation.dto';

const DESIGNATION_INCLUDE = {
  permissions: { select: { permission: { select: { key: true } } } },
  _count: {
    select: {
      temples: true,
      members: { where: { isActive: true, memberType: TempleMemberType.STAFF } },
    },
  },
} satisfies Prisma.DesignationInclude;

type DesignationRow = Prisma.DesignationGetPayload<{ include: typeof DESIGNATION_INCLUDE }>;

function toResponse(row: DesignationRow) {
  const { permissions, _count, ...rest } = row;
  return {
    ...rest,
    permissionKeys: permissions.map((p) => p.permission.key).sort(),
    memberCount: _count.members,
    templeCount: _count.temples,
  };
}

/** Staff titles defined by the Super Admin (§5.2, §6.6, §10.3). */
@Injectable()
export class DesignationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
  ) {}

  private rbacChanged(organizationId: string): void {
    this.events.emit(RBAC_CHANGED, { organizationId } satisfies RbacChangedEvent);
  }

  private assertKeys(keys: string[]): void {
    const unknown = keys.filter((k) => !isPermissionKey(k));
    if (unknown.length) {
      throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, [`Unknown permission keys: ${unknown.join(', ')}`]);
    }
  }

  private async permissionIds(keys: string[]): Promise<string[]> {
    const rows = await this.prisma.permission.findMany({ where: { key: { in: keys } }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  private async getRow(organizationId: string, id: string) {
    const row = await this.prisma.designation.findFirst({
      where: { id, organizationId },
      include: DESIGNATION_INCLUDE,
    });
    if (!row) throw AppException.notFound('Designation not found');
    return row;
  }

  private async assertNameFree(organizationId: string, name: string, exceptId?: string) {
    const clash = await this.prisma.designation.findFirst({
      where: {
        organizationId,
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (clash) throw AppException.conflict(ErrorCode.CONFLICT, 'A designation with this name already exists');
  }

  list(actor: AuthenticatedUser, query: ListDesignationsQueryDto) {
    const where: Prisma.DesignationWhereInput = {
      organizationId: actor.organizationId!,
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(query.q ? { name: { contains: query.q, mode: 'insensitive' } } : {}),
    };
    return paginate(
      query,
      (args) =>
        this.prisma.designation.findMany({
          where,
          include: DESIGNATION_INCLUDE,
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          ...args,
        }),
      () => this.prisma.designation.count({ where }),
      toResponse,
    );
  }

  async get(actor: AuthenticatedUser, id: string) {
    return toResponse(await this.getRow(actor.organizationId!, id));
  }

  async create(actor: AuthenticatedUser, dto: CreateDesignationDto) {
    const organizationId = actor.organizationId!;
    const keys = dto.permissionKeys ?? [];
    this.assertKeys(keys);
    await this.assertNameFree(organizationId, dto.name);
    const slug = await uniqueSlug(
      dto.name,
      async (s) =>
        !!(await this.prisma.designation.findFirst({ where: { organizationId, slug: s }, select: { id: true } })),
    );
    const permissionIds = await this.permissionIds(keys);
    const maxSort = await this.prisma.designation.aggregate({ where: { organizationId }, _max: { sortOrder: true } });

    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.designation.create({
        data: {
          organizationId,
          name: dto.name,
          slug,
          description: dto.description,
          sortOrder: (maxSort._max.sortOrder ?? 0) + 1,
          permissions: { create: permissionIds.map((permissionId) => ({ permissionId })) },
        },
        include: DESIGNATION_INCLUDE,
      });
      await this.audit.log(
        { action: 'designation.created', entityType: 'Designation', entityId: row.id, after: toResponse(row), actor },
        tx,
      );
      return row;
    });
    return toResponse(created);
  }

  async update(actor: AuthenticatedUser, id: string, dto: UpdateDesignationDto) {
    const organizationId = actor.organizationId!;
    const before = await this.getRow(organizationId, id);
    const data: Prisma.DesignationUpdateInput = { description: dto.description, sortOrder: dto.sortOrder };
    if (dto.name && dto.name !== before.name) {
      await this.assertNameFree(organizationId, dto.name, id);
      data.name = dto.name;
      data.slug = await uniqueSlug(
        dto.name,
        async (s) =>
          !!(await this.prisma.designation.findFirst({
            where: { organizationId, slug: s, id: { not: id } },
            select: { id: true },
          })),
      );
    }
    const after = await this.prisma.$transaction(async (tx) => {
      const row = await tx.designation.update({ where: { id }, data, include: DESIGNATION_INCLUDE });
      await this.audit.log(
        {
          action: 'designation.updated',
          entityType: 'Designation',
          entityId: id,
          before: toResponse(before),
          after: toResponse(row),
          actor,
        },
        tx,
      );
      return row;
    });
    return toResponse(after);
  }

  /** Replaces the whole permission set; changes apply to holders on their next request (§6.6). */
  async setPermissions(actor: AuthenticatedUser, id: string, dto: SetDesignationPermissionsDto) {
    const organizationId = actor.organizationId!;
    this.assertKeys(dto.permissionKeys);
    const before = await this.getRow(organizationId, id);
    const permissionIds = await this.permissionIds(dto.permissionKeys);
    const after = await this.prisma.$transaction(async (tx) => {
      await tx.designationPermission.deleteMany({ where: { designationId: id } });
      await tx.designationPermission.createMany({
        data: permissionIds.map((permissionId) => ({ designationId: id, permissionId })),
      });
      const row = await tx.designation.findUniqueOrThrow({ where: { id }, include: DESIGNATION_INCLUDE });
      await this.audit.log(
        {
          action: 'designation.permissions_updated',
          entityType: 'Designation',
          entityId: id,
          before: { permissionKeys: toResponse(before).permissionKeys },
          after: { permissionKeys: toResponse(row).permissionKeys },
          actor,
        },
        tx,
      );
      return row;
    });
    this.rbacChanged(organizationId);
    return toResponse(after);
  }

  /**
   * 409 DESIGNATION_IN_USE while active staff hold it, unless `reassignTo` names another active
   * designation enabled at every temple involved; then those members move in the same transaction.
   */
  async deactivate(actor: AuthenticatedUser, id: string, reassignTo?: string) {
    const organizationId = actor.organizationId!;
    const before = await this.getRow(organizationId, id);
    const holders = await this.prisma.templeMember.findMany({
      where: { designationId: id, isActive: true, memberType: TempleMemberType.STAFF },
      select: { id: true, templeId: true, user: { select: { firstName: true, lastName: true } } },
    });

    if (holders.length && !reassignTo) {
      throw AppException.conflict(
        ErrorCode.DESIGNATION_IN_USE,
        `Held by ${holders.length} active staff (${holders.map((h) => displayName(h.user)).join(', ')}); pass ?reassignTo=<designationId>`,
      );
    }
    if (holders.length && reassignTo) {
      if (reassignTo === id)
        throw AppException.badRequest(ErrorCode.BAD_REQUEST, 'reassignTo must be a different designation');
      const target = await this.prisma.designation.findFirst({
        where: { id: reassignTo, organizationId, isActive: true },
        include: { temples: { select: { templeId: true } } },
      });
      if (!target)
        throw AppException.badRequest(
          ErrorCode.BAD_REQUEST,
          'reassignTo must be an active designation of this organisation',
        );
      const enabledAt = new Set(target.temples.map((t) => t.templeId));
      if (holders.some((h) => !enabledAt.has(h.templeId))) {
        throw AppException.badRequest(
          ErrorCode.DESIGNATION_NOT_ENABLED,
          'reassignTo is not enabled at every temple where this designation is held',
        );
      }
    }

    const after = await this.prisma.$transaction(async (tx) => {
      if (holders.length && reassignTo) {
        await tx.templeMember.updateMany({
          where: { id: { in: holders.map((h) => h.id) } },
          data: { designationId: reassignTo },
        });
      }
      const row = await tx.designation.update({
        where: { id },
        data: { isActive: false },
        include: DESIGNATION_INCLUDE,
      });
      await this.audit.log(
        {
          action: 'designation.deactivated',
          entityType: 'Designation',
          entityId: id,
          before: { isActive: before.isActive },
          after: { isActive: false, reassignedTo: reassignTo ?? null, reassignedMemberIds: holders.map((h) => h.id) },
          actor,
        },
        tx,
      );
      return row;
    });
    this.rbacChanged(organizationId);
    return toResponse(after);
  }

  async reactivate(actor: AuthenticatedUser, id: string) {
    const organizationId = actor.organizationId!;
    const before = await this.getRow(organizationId, id);
    const after = await this.prisma.$transaction(async (tx) => {
      const row = await tx.designation.update({
        where: { id },
        data: { isActive: true },
        include: DESIGNATION_INCLUDE,
      });
      await this.audit.log(
        {
          action: 'designation.reactivated',
          entityType: 'Designation',
          entityId: id,
          before: { isActive: before.isActive },
          after: { isActive: true },
          actor,
        },
        tx,
      );
      return row;
    });
    this.rbacChanged(organizationId);
    return toResponse(after);
  }
}
