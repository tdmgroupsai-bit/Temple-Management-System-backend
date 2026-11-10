import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { FilePurpose, Prisma, Temple, TempleMemberType, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser, TempleContext } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { RBAC_CHANGED, RbacChangedEvent } from '../../../common/permissions/permission.service';
import { paginate, PaginationQueryDto } from '../../../common/utils/pagination';
import { uniqueSlug } from '../../../common/utils/slug';
import { assertContactFree } from '../../../common/utils/user-contact';
import { displayName, USER_SUMMARY_SELECT } from '../../../common/utils/user-summary';
import { AuditService } from '../../audit/services/audit.service';
import { BCRYPT_ROUNDS } from '../../auth/services/auth.service';
import { FilesService } from '../../files/services/files.service';
import { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INVENTORY_CATEGORIES } from '../temple-defaults';
import {
  AddTempleAdminDto,
  AddTempleImageDto,
  CreateTempleDto,
  ListTemplesQueryDto,
  SetTempleDesignationsDto,
  UpdateTempleDto,
} from '../dto/temple.dto';

const IMAGES_INCLUDE = {
  images: {
    orderBy: { sortOrder: 'asc' },
    select: { id: true, caption: true, sortOrder: true, file: { select: { id: true, url: true } } },
  },
} satisfies Prisma.TempleInclude;

/** Temples, their admins, enabled designations and images (§10.4, §11.8). */
@Injectable()
export class TemplesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly events: EventEmitter2,
  ) {}

  private rbacChanged(organizationId: string): void {
    this.events.emit(RBAC_CHANGED, { organizationId } satisfies RbacChangedEvent);
  }

  private async assertSlugFree(organizationId: string, slug: string, exceptId?: string) {
    const clash = await this.prisma.temple.findFirst({
      where: { organizationId, slug, ...(exceptId ? { id: { not: exceptId } } : {}) },
      select: { id: true },
    });
    if (clash) throw AppException.conflict(ErrorCode.CONFLICT, 'Another temple already uses this slug');
  }

  private async assertTempleLimit(organizationId: string) {
    const [org, active] = await Promise.all([
      this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { maxTemples: true } }),
      this.prisma.temple.count({ where: { organizationId, isActive: true } }),
    ]);
    if (active >= org.maxTemples) {
      throw AppException.forbidden(ErrorCode.PLAN_LIMIT_REACHED, `Your plan allows ${org.maxTemples} active temples`);
    }
  }

  private toTempleData(dto: UpdateTempleDto): Prisma.TempleUncheckedUpdateInput {
    const { darshanTimings, ...rest } = dto;
    return {
      ...rest,
      ...(darshanTimings !== undefined ? { darshanTimings: darshanTimings as unknown as Prisma.InputJsonValue } : {}),
    };
  }

  async create(actor: AuthenticatedUser, dto: CreateTempleDto) {
    const organizationId = actor.organizationId!;
    await this.assertTempleLimit(organizationId);
    if (dto.coverImageFileId)
      await this.files.assertUsable(dto.coverImageFileId, organizationId, [FilePurpose.TEMPLE_IMAGE]);
    let slug = dto.slug;
    if (slug) await this.assertSlugFree(organizationId, slug);
    else {
      slug = await uniqueSlug(
        dto.name,
        async (s) => !!(await this.prisma.temple.findFirst({ where: { organizationId, slug: s } })),
      );
    }
    const designations = await this.prisma.designation.findMany({
      where: { organizationId, isActive: true },
      select: { id: true },
    });

    return this.prisma.$transaction(async (tx) => {
      const temple = await tx.temple.create({
        data: {
          ...(this.toTempleData(dto) as Prisma.TempleUncheckedCreateInput),
          organizationId,
          name: dto.name,
          slug,
          attendanceSetting: { create: {} },
          designations: { create: designations.map((d) => ({ designationId: d.id })) },
          inventoryCategories: { create: DEFAULT_INVENTORY_CATEGORIES.map((name) => ({ name })) },
          expenseCategories: { create: DEFAULT_EXPENSE_CATEGORIES.map((name) => ({ name })) },
        },
        include: IMAGES_INCLUDE,
      });
      await this.audit.log(
        {
          action: 'temple.created',
          entityType: 'Temple',
          entityId: temple.id,
          after: temple,
          actor,
          templeId: temple.id,
        },
        tx,
      );
      return temple;
    });
  }

  /** SUPER_ADMIN: every temple of the org. Others: temples where they hold an active membership. */
  list(actor: AuthenticatedUser, query: ListTemplesQueryDto) {
    const where: Prisma.TempleWhereInput = {
      organizationId: actor.organizationId!,
      ...(actor.role === UserRole.SUPER_ADMIN ? {} : { members: { some: { userId: actor.userId, isActive: true } } }),
      ...(query.city ? { city: { equals: query.city, mode: 'insensitive' } } : {}),
      ...(query.sect ? { sect: query.sect } : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: 'insensitive' } },
              { city: { contains: query.q, mode: 'insensitive' } },
              { mulnayakBhagwan: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    return paginate(
      query,
      (args) => this.prisma.temple.findMany({ where, orderBy: { name: 'asc' }, include: IMAGES_INCLUDE, ...args }),
      () => this.prisma.temple.count({ where }),
    );
  }

  get(ctx: TempleContext) {
    return this.prisma.temple.findUniqueOrThrow({ where: { id: ctx.temple.id }, include: IMAGES_INCLUDE });
  }

  async update(actor: AuthenticatedUser, ctx: TempleContext, dto: UpdateTempleDto) {
    const before = ctx.temple;
    if (dto.slug !== undefined && dto.slug !== before.slug) {
      if (actor.role !== UserRole.SUPER_ADMIN) {
        throw AppException.forbidden(ErrorCode.PERMISSION_DENIED, 'Only a Super Admin can change the slug');
      }
      await this.assertSlugFree(before.organizationId, dto.slug, before.id);
    }
    if (dto.coverImageFileId) {
      await this.files.assertUsable(dto.coverImageFileId, before.organizationId, [FilePurpose.TEMPLE_IMAGE], before.id);
    }
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.temple.update({
        where: { id: before.id },
        data: this.toTempleData(dto),
        include: IMAGES_INCLUDE,
      });
      await this.audit.log(
        {
          action: 'temple.updated',
          entityType: 'Temple',
          entityId: before.id,
          before,
          after,
          actor,
          templeId: before.id,
        },
        tx,
      );
      return after;
    });
  }

  private async setFlag(actor: AuthenticatedUser, temple: Temple, data: Prisma.TempleUpdateInput, action: string) {
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.temple.update({ where: { id: temple.id }, data, include: IMAGES_INCLUDE });
      await this.audit.log(
        {
          action,
          entityType: 'Temple',
          entityId: temple.id,
          before: { isPublished: temple.isPublished, isActive: temple.isActive },
          after: { isPublished: after.isPublished, isActive: after.isActive },
          actor,
          templeId: temple.id,
        },
        tx,
      );
      return after;
    });
  }

  setPublished(actor: AuthenticatedUser, ctx: TempleContext, isPublished: boolean) {
    return this.setFlag(actor, ctx.temple, { isPublished }, isPublished ? 'temple.published' : 'temple.unpublished');
  }

  async setActive(actor: AuthenticatedUser, ctx: TempleContext, isActive: boolean) {
    if (isActive && !ctx.temple.isActive) await this.assertTempleLimit(ctx.temple.organizationId);
    const after = await this.setFlag(
      actor,
      ctx.temple,
      { isActive },
      isActive ? 'temple.reactivated' : 'temple.deactivated',
    );
    this.rbacChanged(ctx.temple.organizationId);
    return after;
  }

  // ---- images ---------------------------------------------------------------

  async addImage(actor: AuthenticatedUser, ctx: TempleContext, dto: AddTempleImageDto) {
    const temple = ctx.temple;
    await this.files.assertUsable(dto.fileId, temple.organizationId, [FilePurpose.TEMPLE_IMAGE], temple.id);
    return this.prisma.$transaction(async (tx) => {
      const image = await tx.templeImage.create({
        data: { templeId: temple.id, fileId: dto.fileId, caption: dto.caption, sortOrder: dto.sortOrder ?? 0 },
        include: { file: { select: { id: true, url: true } } },
      });
      await this.audit.log(
        {
          action: 'temple.image_added',
          entityType: 'TempleImage',
          entityId: image.id,
          after: image,
          actor,
          templeId: temple.id,
        },
        tx,
      );
      return image;
    });
  }

  async removeImage(actor: AuthenticatedUser, ctx: TempleContext, imageId: string) {
    const image = await this.prisma.templeImage.findFirst({ where: { id: imageId, templeId: ctx.temple.id } });
    if (!image) throw AppException.notFound('Image not found');
    await this.prisma.$transaction(async (tx) => {
      await tx.templeImage.delete({ where: { id: imageId } });
      await this.audit.log(
        {
          action: 'temple.image_removed',
          entityType: 'TempleImage',
          entityId: imageId,
          before: image,
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
    });
    return { deleted: true };
  }

  // ---- admins ---------------------------------------------------------------

  listAdmins(ctx: TempleContext, query: PaginationQueryDto) {
    const where: Prisma.TempleMemberWhereInput = {
      templeId: ctx.temple.id,
      memberType: TempleMemberType.ADMIN,
      isActive: true,
    };
    return paginate(
      query,
      (args) =>
        this.prisma.templeMember.findMany({
          where,
          select: { id: true, userId: true, isActive: true, createdAt: true, user: { select: USER_SUMMARY_SELECT } },
          orderBy: { createdAt: 'asc' },
          ...args,
        }),
      () => this.prisma.templeMember.count({ where }),
    );
  }

  async addAdmin(actor: AuthenticatedUser, ctx: TempleContext, dto: AddTempleAdminDto) {
    const temple = ctx.temple;
    const organizationId = temple.organizationId;
    let userId = dto.userId;
    let newUser: Prisma.UserUncheckedCreateInput | null = null;

    if (userId) {
      const existing = await this.prisma.user.findFirst({ where: { id: userId, organizationId, isDeleted: false } });
      if (!existing) throw AppException.notFound('User not found');
      if (existing.role !== UserRole.TEMPLE_ADMIN) {
        throw AppException.badRequest(ErrorCode.BAD_REQUEST, 'Only an existing TEMPLE_ADMIN can be attached');
      }
    } else {
      if (!dto.email || !dto.firstName || !dto.password) {
        throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, [
          'Send userId, or email, firstName and password for a new temple admin',
        ]);
      }
      await assertContactFree(this.prisma, organizationId, { email: dto.email, phone: dto.phone });
      newUser = {
        organizationId,
        role: UserRole.TEMPLE_ADMIN,
        email: dto.email,
        phone: dto.phone,
        firstName: dto.firstName,
        lastName: dto.lastName,
        passwordHash: await bcrypt.hash(dto.password, BCRYPT_ROUNDS),
        createdById: actor.userId,
      };
    }

    const member = await this.prisma.$transaction(async (tx) => {
      if (newUser) {
        const created = await tx.user.create({ data: newUser });
        userId = created.id;
        await this.audit.log(
          { action: 'user.created', entityType: 'User', entityId: created.id, after: created, actor },
          tx,
        );
      }
      const existingMember = await tx.templeMember.findUnique({
        where: { templeId_userId: { templeId: temple.id, userId: userId! } },
      });
      if (existingMember?.isActive && existingMember.memberType === TempleMemberType.ADMIN) {
        throw AppException.conflict(ErrorCode.CONFLICT, 'This user is already an admin of the temple');
      }
      const row = existingMember
        ? await tx.templeMember.update({
            where: { id: existingMember.id },
            data: { memberType: TempleMemberType.ADMIN, designationId: null, isActive: true },
          })
        : await tx.templeMember.create({
            data: { organizationId, templeId: temple.id, userId: userId!, memberType: TempleMemberType.ADMIN },
          });
      await this.audit.log(
        {
          action: 'temple.admin_added',
          entityType: 'TempleMember',
          entityId: row.id,
          after: row,
          actor,
          templeId: temple.id,
        },
        tx,
      );
      return tx.templeMember.findUniqueOrThrow({
        where: { id: row.id },
        select: { id: true, userId: true, isActive: true, createdAt: true, user: { select: USER_SUMMARY_SELECT } },
      });
    });
    this.rbacChanged(organizationId);
    return member;
  }

  /** Deactivates the ADMIN membership; never the last active admin (409 LAST_TEMPLE_ADMIN). */
  async removeAdmin(actor: AuthenticatedUser, ctx: TempleContext, userId: string) {
    const temple = ctx.temple;
    const member = await this.prisma.templeMember.findFirst({
      where: { templeId: temple.id, userId, memberType: TempleMemberType.ADMIN, isActive: true },
    });
    if (!member) throw AppException.notFound('Admin not found');
    const activeAdmins = await this.prisma.templeMember.count({
      where: { templeId: temple.id, memberType: TempleMemberType.ADMIN, isActive: true },
    });
    if (activeAdmins <= 1) {
      throw AppException.conflict(ErrorCode.LAST_TEMPLE_ADMIN, 'A temple must keep at least one active admin');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.templeMember.update({ where: { id: member.id }, data: { isActive: false } });
      await this.audit.log(
        {
          action: 'temple.admin_removed',
          entityType: 'TempleMember',
          entityId: member.id,
          before: { isActive: true, userId },
          after: { isActive: false, userId },
          actor,
          templeId: temple.id,
        },
        tx,
      );
    });
    this.rbacChanged(temple.organizationId);
    return { removed: true };
  }

  // ---- enabled designations -------------------------------------------------

  listDesignations(ctx: TempleContext, query: PaginationQueryDto) {
    const where: Prisma.TempleDesignationWhereInput = { templeId: ctx.temple.id };
    return paginate(
      query,
      (args) =>
        this.prisma.templeDesignation.findMany({
          where,
          select: {
            enabledAt: true,
            designation: {
              select: { id: true, name: true, slug: true, description: true, isActive: true, sortOrder: true },
            },
          },
          orderBy: { designation: { sortOrder: 'asc' } },
          ...args,
        }),
      () => this.prisma.templeDesignation.count({ where }),
      (row) => ({ ...row.designation, enabledAt: row.enabledAt }),
    );
  }

  /** Replaces the enabled set; refuses to drop one that active staff here hold (§6.6). */
  async setDesignations(actor: AuthenticatedUser, ctx: TempleContext, dto: SetTempleDesignationsDto) {
    const temple = ctx.temple;
    const wanted = new Set(dto.designationIds);
    const found = await this.prisma.designation.findMany({
      where: { id: { in: dto.designationIds }, organizationId: temple.organizationId },
      select: { id: true, isActive: true },
    });
    if (found.length !== wanted.size) throw AppException.badRequest(ErrorCode.BAD_REQUEST, 'Unknown designation id');
    if (found.some((d) => !d.isActive)) {
      throw AppException.badRequest(ErrorCode.BAD_REQUEST, 'Only active designations can be enabled');
    }

    const current = await this.prisma.templeDesignation.findMany({
      where: { templeId: temple.id },
      select: { designationId: true },
    });
    const removed = current.map((c) => c.designationId).filter((id) => !wanted.has(id));
    const added = [...wanted].filter((id) => !current.some((c) => c.designationId === id));

    if (removed.length) {
      const inUse = await this.prisma.templeMember.findMany({
        where: {
          templeId: temple.id,
          isActive: true,
          memberType: TempleMemberType.STAFF,
          designationId: { in: removed },
        },
        select: {
          id: true,
          user: { select: { firstName: true, lastName: true } },
          designation: { select: { name: true } },
        },
      });
      if (inUse.length) {
        const list = inUse.map((m) => `${displayName(m.user)} (${m.designation?.name})`).join(', ');
        throw AppException.conflict(ErrorCode.DESIGNATION_IN_USE, `Still held by active staff here: ${list}`);
      }
    }

    await this.prisma.$transaction(async (tx) => {
      if (removed.length)
        await tx.templeDesignation.deleteMany({ where: { templeId: temple.id, designationId: { in: removed } } });
      if (added.length) {
        await tx.templeDesignation.createMany({
          data: added.map((designationId) => ({ templeId: temple.id, designationId })),
        });
      }
      await this.audit.log(
        {
          action: 'temple.designations_updated',
          entityType: 'Temple',
          entityId: temple.id,
          before: { designationIds: current.map((c) => c.designationId) },
          after: { designationIds: [...wanted] },
          actor,
          templeId: temple.id,
        },
        tx,
      );
    });
    this.rbacChanged(temple.organizationId);
    return this.listDesignations(ctx, { page: 1, pageSize: 100 });
  }
}
