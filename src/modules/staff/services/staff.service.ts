import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { FilePurpose, Prisma, Temple, TempleMemberType, User, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser, TempleContext } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { RBAC_CHANGED, RbacChangedEvent } from '../../../common/permissions/permission.service';
import { toDateOnly } from '../../../common/utils/dates';
import { toDecimal } from '../../../common/utils/money';
import { paginate } from '../../../common/utils/pagination';
import { USER_SUMMARY_SELECT } from '../../../common/utils/user-summary';
import { AuditService } from '../../audit/services/audit.service';
import { BCRYPT_ROUNDS } from '../../auth/services/auth.service';
import { SessionsService } from '../../auth/services/sessions.service';
import { FilesService } from '../../files/services/files.service';
import { NotificationsService } from '../../notifications/services/notifications.service';
import { CreateStaffDto, ListStaffQueryDto, UpdateStaffDto } from '../dto/staff.dto';

export const MEMBER_SELECT = {
  id: true,
  templeId: true,
  userId: true,
  memberType: true,
  employeeCode: true,
  joinedOn: true,
  salaryType: true,
  salaryAmount: true,
  idProofType: true,
  idProofFileId: true,
  emergencyContact: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  designation: { select: { id: true, name: true } },
  defaultShift: { select: { id: true, name: true, startTime: true, endTime: true } },
  user: { select: USER_SUMMARY_SELECT },
} satisfies Prisma.TempleMemberSelect;

type MemberRow = Prisma.TempleMemberGetPayload<{ select: typeof MEMBER_SELECT }>;

/** Temple staff memberships (§10.5). */
@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly sessions: SessionsService,
    private readonly notifications: NotificationsService,
    private readonly events: EventEmitter2,
  ) {}

  private rbacChanged(organizationId: string): void {
    this.events.emit(RBAC_CHANGED, { organizationId } satisfies RbacChangedEvent);
  }

  /** `salaryAmount` is only shown to callers with staff.manage. */
  private present(row: MemberRow, ctx: TempleContext) {
    if (ctx.permissions.has('staff.manage')) return row;
    const { salaryAmount: _hidden, ...rest } = row;
    return rest;
  }

  private async getMember(templeId: string, memberId: string) {
    const row = await this.prisma.templeMember.findFirst({
      where: { id: memberId, templeId, memberType: TempleMemberType.STAFF },
      select: MEMBER_SELECT,
    });
    if (!row) throw AppException.notFound('Staff member not found');
    return row;
  }

  async assertDesignationEnabled(temple: Temple, designationId: string) {
    const designation = await this.prisma.designation.findFirst({
      where: {
        id: designationId,
        organizationId: temple.organizationId,
        isActive: true,
        temples: { some: { templeId: temple.id } },
      },
    });
    if (!designation) {
      throw AppException.badRequest(
        ErrorCode.DESIGNATION_NOT_ENABLED,
        'This designation is not active or not enabled for this temple',
      );
    }
    return designation;
  }

  private async assertStaffLimit(organizationId: string) {
    const [org, active] = await Promise.all([
      this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { maxStaff: true } }),
      this.prisma.templeMember.count({ where: { organizationId, memberType: TempleMemberType.STAFF, isActive: true } }),
    ]);
    if (active >= org.maxStaff) {
      throw AppException.forbidden(ErrorCode.PLAN_LIMIT_REACHED, `Your plan allows ${org.maxStaff} active staff`);
    }
  }

  private async assertRefs(temple: Temple, dto: { defaultShiftId?: string; idProofFileId?: string }) {
    if (dto.defaultShiftId) {
      const shift = await this.prisma.shift.findFirst({
        where: { id: dto.defaultShiftId, templeId: temple.id, isActive: true },
      });
      if (!shift)
        throw AppException.badRequest(ErrorCode.BAD_REQUEST, 'defaultShiftId is not an active shift of this temple');
    }
    if (dto.idProofFileId) {
      await this.files.assertUsable(dto.idProofFileId, temple.organizationId, [FilePurpose.ID_PROOF], temple.id);
    }
  }

  private membershipData(dto: CreateStaffDto | UpdateStaffDto) {
    return {
      employeeCode: dto.employeeCode,
      joinedOn: dto.joinedOn ? toDateOnly(dto.joinedOn) : undefined,
      salaryType: dto.salaryType,
      salaryAmount: dto.salaryAmount !== undefined ? toDecimal(dto.salaryAmount) : undefined,
      defaultShiftId: dto.defaultShiftId,
      emergencyContact: dto.emergencyContact,
      idProofType: dto.idProofType,
      idProofFileId: dto.idProofFileId,
    };
  }

  list(ctx: TempleContext, query: ListStaffQueryDto) {
    const where: Prisma.TempleMemberWhereInput = {
      templeId: ctx.temple.id,
      memberType: TempleMemberType.STAFF,
      ...(query.designationId ? { designationId: query.designationId } : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(query.q
        ? {
            OR: [
              { employeeCode: { contains: query.q, mode: 'insensitive' } },
              { user: { firstName: { contains: query.q, mode: 'insensitive' } } },
              { user: { lastName: { contains: query.q, mode: 'insensitive' } } },
              { user: { email: { contains: query.q, mode: 'insensitive' } } },
              { user: { phone: { contains: query.q } } },
            ],
          }
        : {}),
    };
    return paginate(
      query,
      (args) =>
        this.prisma.templeMember.findMany({
          where,
          select: MEMBER_SELECT,
          orderBy: { user: { firstName: 'asc' } },
          ...args,
        }),
      () => this.prisma.templeMember.count({ where }),
      (row) => this.present(row, ctx),
    );
  }

  async get(ctx: TempleContext, memberId: string) {
    return this.present(await this.getMember(ctx.temple.id, memberId), ctx);
  }

  /**
   * Adds staff. A STAFF user with the same phone (or email) gets a new membership instead of a new
   * account; a DEVOTEE with that phone becomes STAFF (one person = one account per organisation).
   */
  async create(actor: AuthenticatedUser, ctx: TempleContext, dto: CreateStaffDto) {
    const temple = ctx.temple;
    const organizationId = temple.organizationId;
    if (!dto.email && !dto.phone)
      throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, ['email or phone is required']);
    const designation = await this.assertDesignationEnabled(temple, dto.designationId);
    await this.assertStaffLimit(organizationId);
    await this.assertRefs(temple, dto);

    const byPhone = dto.phone
      ? await this.prisma.user.findFirst({ where: { organizationId, phone: dto.phone, isDeleted: false } })
      : null;
    const byEmail = dto.email
      ? await this.prisma.user.findFirst({ where: { organizationId, email: dto.email, isDeleted: false } })
      : null;
    if (byPhone && byEmail && byPhone.id !== byEmail.id) {
      throw AppException.conflict(ErrorCode.CONFLICT, 'This email and phone belong to two different accounts');
    }
    const existing = byPhone ?? byEmail;
    if (existing && existing.role !== UserRole.STAFF && existing.role !== UserRole.DEVOTEE) {
      throw AppException.conflict(ErrorCode.CONFLICT, 'This email or phone belongs to an admin account');
    }
    if (existing) {
      // The person already has an account. It is linked to this temple as it is: its email, phone
      // and password are never set from this request. Otherwise anyone who may add staff could put
      // their own email, phone or password on someone else's account and sign in as them.
      const addsLogin =
        !!dto.password ||
        (!!dto.email && dto.email !== existing.email) ||
        (!!dto.phone && dto.phone !== existing.phone);
      if (addsLogin) {
        throw AppException.conflict(
          ErrorCode.CONFLICT,
          'This person already has an account. Add them with only the phone or email they already use, and no password; they keep their own sign-in.',
        );
      }
      if (existing.orgDeactivatedAt) {
        throw AppException.conflict(
          ErrorCode.CONFLICT,
          'This account was deactivated by the Super Admin; only the Super Admin can reactivate it',
        );
      }
    }
    // A new account with an email and no phone cannot use a one-time code, so it needs a password.
    if (!existing && dto.email && !dto.phone && !dto.password) {
      throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, ['password is required when no phone is given']);
    }
    const passwordHash = dto.password ? await bcrypt.hash(dto.password, BCRYPT_ROUNDS) : undefined;

    let sessionsChanged = false;
    const member = await this.prisma.$transaction(async (tx) => {
      let user: User;
      if (existing) {
        const data: Prisma.UserUpdateInput = { isActive: true };
        if (existing.role === UserRole.DEVOTEE) data.role = UserRole.STAFF;
        user = await tx.user.update({ where: { id: existing.id }, data });
        if (existing.role !== UserRole.STAFF || !existing.isActive) {
          await this.sessions.revokeSessions(tx, { id: existing.id });
          sessionsChanged = true;
        }
      } else {
        user = await tx.user.create({
          data: {
            organizationId,
            role: UserRole.STAFF,
            email: dto.email,
            phone: dto.phone,
            passwordHash,
            firstName: dto.firstName,
            lastName: dto.lastName,
            createdById: actor.userId,
          },
        });
      }

      const prior = await tx.templeMember.findUnique({
        where: { templeId_userId: { templeId: temple.id, userId: user.id } },
      });
      if (prior?.isActive)
        throw AppException.conflict(ErrorCode.CONFLICT, 'This person is already a member of this temple');
      const fields = { ...this.membershipData(dto), designationId: designation.id, memberType: TempleMemberType.STAFF };
      const row = prior
        ? await tx.templeMember.update({ where: { id: prior.id }, data: { ...fields, isActive: true } })
        : await tx.templeMember.create({ data: { ...fields, organizationId, templeId: temple.id, userId: user.id } });
      await this.audit.log(
        {
          action: 'staff.created',
          entityType: 'TempleMember',
          entityId: row.id,
          after: row,
          actor,
          templeId: temple.id,
        },
        tx,
      );

      const data = {
        name: user.firstName,
        designation: designation.name,
        templeName: temple.name,
        loginHint: user.email ? `your email ${user.email}` : `your phone ${user.phone} (one-time code)`,
      };
      await this.notifications.notifyUsers('staff.account_created', organizationId, [user.id], data, tx);
      if (!user.email && user.phone) {
        await this.notifications.notifyPhone('staff.account_created', organizationId, user.phone, data, user.id, tx);
      }
      return row;
    });
    if (sessionsChanged) this.sessions.invalidateCache();
    this.rbacChanged(organizationId);
    return this.present(await this.getMember(temple.id, member.id), ctx);
  }

  async update(actor: AuthenticatedUser, ctx: TempleContext, memberId: string, dto: UpdateStaffDto) {
    const temple = ctx.temple;
    const before = await this.getMember(temple.id, memberId);
    const designationChanged = dto.designationId !== undefined && dto.designationId !== before.designation?.id;
    // Staff may manage other staff, but not give themselves a wider designation or a new salary.
    const ownPayOrRole = designationChanged || dto.salaryAmount !== undefined || dto.salaryType !== undefined;
    if (before.userId === actor.userId && actor.role === UserRole.STAFF && ownPayOrRole) {
      throw AppException.forbidden(
        ErrorCode.PERMISSION_DENIED,
        'You cannot change your own designation or salary; ask a temple admin',
      );
    }
    if (designationChanged) await this.assertDesignationEnabled(temple, dto.designationId!);
    await this.assertRefs(temple, dto);

    const after = await this.prisma.$transaction(async (tx) => {
      if (dto.firstName !== undefined || dto.lastName !== undefined) {
        await tx.user.update({
          where: { id: before.userId },
          data: { firstName: dto.firstName, lastName: dto.lastName },
        });
      }
      await tx.templeMember.update({
        where: { id: memberId },
        data: { ...this.membershipData(dto), ...(designationChanged ? { designationId: dto.designationId } : {}) },
      });
      const row = await tx.templeMember.findUniqueOrThrow({ where: { id: memberId }, select: MEMBER_SELECT });
      await this.audit.log(
        {
          action: 'staff.updated',
          entityType: 'TempleMember',
          entityId: memberId,
          before,
          after: row,
          actor,
          templeId: temple.id,
        },
        tx,
      );
      if (designationChanged) {
        await this.audit.log(
          {
            action: 'staff.designation_changed',
            entityType: 'TempleMember',
            entityId: memberId,
            before: { designation: before.designation },
            after: { designation: row.designation },
            actor,
            templeId: temple.id,
          },
          tx,
        );
      }
      return row;
    });
    if (designationChanged) this.rbacChanged(temple.organizationId);
    return this.present(after, ctx);
  }

  /** Deactivates the membership; with no other active membership the user is deactivated too. */
  async deactivate(actor: AuthenticatedUser, ctx: TempleContext, memberId: string) {
    const temple = ctx.temple;
    const before = await this.getMember(temple.id, memberId);
    if (!before.isActive) return this.present(before, ctx);
    let userDeactivated = false;
    let sessionsEnded = false;
    await this.prisma.$transaction(async (tx) => {
      await tx.templeMember.update({ where: { id: memberId }, data: { isActive: false } });
      const others = await tx.templeMember.count({ where: { userId: before.userId, isActive: true } });
      if (others === 0) {
        // Someone who signed up as a devotee and was later made staff goes back to being a
        // devotee: a temple can end the staff role, but cannot lock a devotee out of their account.
        const signedUpAsDevotee = await tx.devoteeProfile.count({
          where: { userId: before.userId, termsAcceptedAt: { not: null } },
        });
        await tx.user.update({
          where: { id: before.userId },
          data: signedUpAsDevotee ? { role: UserRole.DEVOTEE } : { isActive: false },
        });
        await this.sessions.revokeSessions(tx, { id: before.userId });
        userDeactivated = !signedUpAsDevotee;
        sessionsEnded = true;
      }
      await this.audit.log(
        {
          action: 'staff.deactivated',
          entityType: 'TempleMember',
          entityId: memberId,
          before: { isActive: true },
          after: { isActive: false, userDeactivated },
          actor,
          templeId: temple.id,
        },
        tx,
      );
    });
    if (sessionsEnded) this.sessions.invalidateCache();
    this.rbacChanged(temple.organizationId);
    return this.present(await this.getMember(temple.id, memberId), ctx);
  }

  async reactivate(actor: AuthenticatedUser, ctx: TempleContext, memberId: string) {
    const temple = ctx.temple;
    const before = await this.getMember(temple.id, memberId);
    if (before.isActive) return this.present(before, ctx);
    if (!before.designation)
      throw AppException.badRequest(ErrorCode.DESIGNATION_NOT_ENABLED, 'Assign a designation first');
    await this.assertDesignationEnabled(temple, before.designation.id);
    await this.assertStaffLimit(temple.organizationId);
    const account = await this.prisma.user.findUniqueOrThrow({
      where: { id: before.userId },
      select: { role: true, orgDeactivatedAt: true },
    });
    // An account the Super Admin switched off stays off: a temple cannot undo that from here.
    if (account.orgDeactivatedAt) {
      throw AppException.conflict(
        ErrorCode.CONFLICT,
        'This account was deactivated by the Super Admin; only the Super Admin can reactivate it',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.templeMember.update({ where: { id: memberId }, data: { isActive: true } });
      const backToStaff = account.role === UserRole.DEVOTEE;
      await tx.user.update({
        where: { id: before.userId },
        data: { isActive: true, ...(backToStaff ? { role: UserRole.STAFF } : {}) },
      });
      if (backToStaff) await this.sessions.revokeSessions(tx, { id: before.userId });
      await this.audit.log(
        {
          action: 'staff.reactivated',
          entityType: 'TempleMember',
          entityId: memberId,
          before: { isActive: false },
          after: { isActive: true },
          actor,
          templeId: temple.id,
        },
        tx,
      );
    });
    this.sessions.invalidateCache();
    this.rbacChanged(temple.organizationId);
    return this.present(await this.getMember(temple.id, memberId), ctx);
  }
}
