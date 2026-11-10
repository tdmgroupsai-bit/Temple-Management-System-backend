import { Injectable } from '@nestjs/common';
import { AttendanceMethod, AttendanceStatus, LeaveStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser, TempleContext } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { PermissionService } from '../../../common/permissions/permission.service';
import { diffDays, eachDate, fromDateOnly, toDateOnly, todayStr } from '../../../common/utils/dates';
import { paginate } from '../../../common/utils/pagination';
import { displayName } from '../../../common/utils/user-summary';
import { AuditService } from '../../audit/services/audit.service';
import { NotificationsService } from '../../notifications/services/notifications.service';
import { CreateLeaveDto, ListLeavesQueryDto, ReviewLeaveDto } from '../dto/attendance.dto';

const LEAVE_SELECT = {
  id: true,
  templeId: true,
  templeMemberId: true,
  fromDate: true,
  toDate: true,
  type: true,
  reason: true,
  status: true,
  reviewedById: true,
  reviewedAt: true,
  reviewNote: true,
  createdAt: true,
  updatedAt: true,
  member: {
    select: { id: true, userId: true, user: { select: { id: true, firstName: true, lastName: true } } },
  },
} satisfies Prisma.LeaveRequestSelect;

const MAX_LEAVE_DAYS = 366;

/** Leave requests (§10.6, §11.1). */
@Injectable()
export class LeavesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly permissions: PermissionService,
    private readonly notifications: NotificationsService,
  ) {}

  private async myMembership(user: AuthenticatedUser, templeId: string) {
    return this.prisma.templeMember.findFirst({ where: { templeId, userId: user.userId, isActive: true } });
  }

  private async getLeave(templeId: string, leaveId: string) {
    const leave = await this.prisma.leaveRequest.findFirst({ where: { id: leaveId, templeId }, select: LEAVE_SELECT });
    if (!leave) throw AppException.notFound('Leave request not found');
    return leave;
  }

  async create(actor: AuthenticatedUser, ctx: TempleContext, dto: CreateLeaveDto) {
    const temple = ctx.temple;
    const member = await this.myMembership(actor, temple.id);
    if (!member)
      throw AppException.forbidden(ErrorCode.PERMISSION_DENIED, 'Only members of this temple can request leave');
    if (dto.toDate < dto.fromDate)
      throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, ['toDate must not be before fromDate']);
    if (diffDays(dto.fromDate, dto.toDate) >= MAX_LEAVE_DAYS) {
      throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, ['A leave request can cover at most one year']);
    }
    const overlap = await this.prisma.leaveRequest.findFirst({
      where: {
        templeMemberId: member.id,
        status: { in: [LeaveStatus.PENDING, LeaveStatus.APPROVED] },
        fromDate: { lte: toDateOnly(dto.toDate) },
        toDate: { gte: toDateOnly(dto.fromDate) },
      },
    });
    if (overlap)
      throw AppException.conflict(ErrorCode.LEAVE_OVERLAP, 'This overlaps one of your pending or approved leaves');

    const approvers = (await this.permissions.usersWithPermission(temple.id, 'leave.approve')).filter(
      (id) => id !== actor.userId,
    );
    const requester = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.userId } });
    return this.prisma.$transaction(async (tx) => {
      const leave = await tx.leaveRequest.create({
        data: {
          organizationId: temple.organizationId,
          templeId: temple.id,
          templeMemberId: member.id,
          fromDate: toDateOnly(dto.fromDate),
          toDate: toDateOnly(dto.toDate),
          type: dto.type,
          reason: dto.reason,
        },
        select: LEAVE_SELECT,
      });
      await this.audit.log(
        {
          action: 'leave.requested',
          entityType: 'LeaveRequest',
          entityId: leave.id,
          after: leave,
          actor,
          templeId: temple.id,
        },
        tx,
      );
      await this.notifications.notifyUsers(
        'leave.requested',
        temple.organizationId,
        approvers,
        {
          memberName: displayName(requester),
          type: dto.type,
          fromDate: dto.fromDate,
          toDate: dto.toDate,
          templeName: temple.name,
        },
        tx,
      );
      return leave;
    });
  }

  /** leave.approve sees everyone's leaves; others see their own. */
  async list(actor: AuthenticatedUser, ctx: TempleContext, query: ListLeavesQueryDto) {
    const where: Prisma.LeaveRequestWhereInput = {
      templeId: ctx.temple.id,
      ...(query.status ? { status: query.status } : {}),
      ...(query.memberId ? { templeMemberId: query.memberId } : {}),
      ...(ctx.permissions.has('leave.approve') ? {} : { member: { userId: actor.userId } }),
    };
    return paginate(
      query,
      (args) =>
        this.prisma.leaveRequest.findMany({ where, select: LEAVE_SELECT, orderBy: { createdAt: 'desc' }, ...args }),
      () => this.prisma.leaveRequest.count({ where }),
    );
  }

  private assertReviewable(actor: AuthenticatedUser, leave: { status: LeaveStatus; member: { userId: string } }) {
    if (leave.member.userId === actor.userId) {
      throw AppException.forbidden(ErrorCode.SELF_APPROVAL_NOT_ALLOWED, 'You cannot review your own leave');
    }
    if (leave.status !== LeaveStatus.PENDING) {
      throw AppException.conflict(ErrorCode.INVALID_STATUS_TRANSITION, `This leave is already ${leave.status}`);
    }
  }

  /** Approving writes ON_LEAVE records for each day, skipping days that already have one (§11.1). */
  async approve(actor: AuthenticatedUser, ctx: TempleContext, leaveId: string, dto: ReviewLeaveDto) {
    const temple = ctx.temple;
    const leave = await this.getLeave(temple.id, leaveId);
    this.assertReviewable(actor, leave);
    const from = fromDateOnly(leave.fromDate);
    const to = fromDateOnly(leave.toDate);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.leaveRequest.update({
        where: { id: leaveId },
        data: {
          status: LeaveStatus.APPROVED,
          reviewedById: actor.userId,
          reviewedAt: new Date(),
          reviewNote: dto.reviewNote,
        },
        select: LEAVE_SELECT,
      });
      await tx.attendanceRecord.createMany({
        data: eachDate(from, to).map((date) => ({
          organizationId: temple.organizationId,
          templeId: temple.id,
          templeMemberId: leave.templeMemberId,
          date: toDateOnly(date),
          status: AttendanceStatus.ON_LEAVE,
          method: AttendanceMethod.MANUAL,
          markedById: actor.userId,
          note: 'Approved leave',
        })),
        skipDuplicates: true,
      });
      await this.audit.log(
        {
          action: 'leave.approved',
          entityType: 'LeaveRequest',
          entityId: leaveId,
          before: leave,
          after: updated,
          actor,
          templeId: temple.id,
        },
        tx,
      );
      await this.notifications.notifyUsers(
        'leave.approved',
        temple.organizationId,
        [leave.member.userId],
        { fromDate: from, toDate: to },
        tx,
      );
      return updated;
    });
  }

  async reject(actor: AuthenticatedUser, ctx: TempleContext, leaveId: string, dto: ReviewLeaveDto) {
    if (!dto.reviewNote?.trim())
      throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, ['reviewNote is required to reject']);
    const temple = ctx.temple;
    const leave = await this.getLeave(temple.id, leaveId);
    this.assertReviewable(actor, leave);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.leaveRequest.update({
        where: { id: leaveId },
        data: {
          status: LeaveStatus.REJECTED,
          reviewedById: actor.userId,
          reviewedAt: new Date(),
          reviewNote: dto.reviewNote,
        },
        select: LEAVE_SELECT,
      });
      await this.audit.log(
        {
          action: 'leave.rejected',
          entityType: 'LeaveRequest',
          entityId: leaveId,
          before: leave,
          after: updated,
          actor,
          templeId: temple.id,
        },
        tx,
      );
      await this.notifications.notifyUsers(
        'leave.rejected',
        temple.organizationId,
        [leave.member.userId],
        { fromDate: fromDateOnly(leave.fromDate), toDate: fromDateOnly(leave.toDate), reviewNote: dto.reviewNote },
        tx,
      );
      return updated;
    });
  }

  /** Own leave: PENDING, or APPROVED starting in the future (its future ON_LEAVE records are removed). */
  async cancel(actor: AuthenticatedUser, ctx: TempleContext, leaveId: string) {
    const temple = ctx.temple;
    const leave = await this.getLeave(temple.id, leaveId);
    if (leave.member.userId !== actor.userId) {
      throw AppException.forbidden(ErrorCode.PERMISSION_DENIED, 'You can only cancel your own leave');
    }
    const today = todayStr();
    const cancellable =
      leave.status === LeaveStatus.PENDING ||
      (leave.status === LeaveStatus.APPROVED && fromDateOnly(leave.fromDate) > today);
    if (!cancellable) {
      throw AppException.conflict(
        ErrorCode.INVALID_STATUS_TRANSITION,
        'Only pending leave, or approved leave that has not started, can be cancelled',
      );
    }
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.leaveRequest.update({
        where: { id: leaveId },
        data: { status: LeaveStatus.CANCELLED },
        select: LEAVE_SELECT,
      });
      if (leave.status === LeaveStatus.APPROVED) {
        await tx.attendanceRecord.deleteMany({
          where: {
            templeMemberId: leave.templeMemberId,
            status: AttendanceStatus.ON_LEAVE,
            date: { gt: toDateOnly(today), gte: leave.fromDate, lte: leave.toDate },
          },
        });
      }
      await this.audit.log(
        {
          action: 'leave.cancelled',
          entityType: 'LeaveRequest',
          entityId: leaveId,
          before: leave,
          after: updated,
          actor,
          templeId: temple.id,
        },
        tx,
      );
      return updated;
    });
  }
}
