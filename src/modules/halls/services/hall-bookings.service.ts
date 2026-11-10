import { Injectable } from '@nestjs/common';
import { CampaignType, FollowSource, HallBooking, HallBookingStatus, Prisma, Temple } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser, TempleContext } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { PermissionService } from '../../../common/permissions/permission.service';
import { addDays, currentMonth, fromDateOnly, monthRange, toDateOnly, todayStr } from '../../../common/utils/dates';
import { toDecimal } from '../../../common/utils/money';
import { paginate, PaginationQueryDto } from '../../../common/utils/pagination';
import { dateOnlyRange } from '../../../common/utils/query';
import { displayName } from '../../../common/utils/user-summary';
import { AuditService } from '../../audit/services/audit.service';
import { ensureFollow } from '../../devotees/follow.util';
import { NotificationsService } from '../../notifications/services/notifications.service';
import {
  BookingReasonDto,
  DirectHallBookingDto,
  HallBookingRequestDto,
  ListHallBookingsQueryDto,
  OptionalNoteDto,
} from '../dto/hall.dto';

const BOOKING_INCLUDE = {
  hall: { select: { id: true, name: true } },
  slot: { select: { id: true, name: true, startTime: true, endTime: true } },
  requestedBy: { select: { id: true, firstName: true, lastName: true } },
  reviewedBy: { select: { id: true, firstName: true, lastName: true } },
  linkedCampaign: { select: { id: true, title: true, slug: true } },
} satisfies Prisma.HallBookingInclude;

const SLOT_TAKEN_MESSAGE = 'This hall is already booked for the selected slot and date';
const AUTO_REJECT_NOTE = 'Slot already booked';
const MAX_DAYS_AHEAD = 365;

function slotTaken() {
  return AppException.conflict(ErrorCode.HALL_SLOT_TAKEN, SLOT_TAKEN_MESSAGE);
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/** Hall booking requests (§10.12, §10.14, §11.6). Payments arrive in Phase 2. */
@Injectable()
export class HallBookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly permissions: PermissionService,
    private readonly notifications: NotificationsService,
  ) {}

  // ---- availability ---------------------------------------------------------

  /** Per date per active slot: AVAILABLE / BOOKED, plus `pendingCount` for temple users. */
  async availability(hallId: string, month: string | undefined, includePending: boolean) {
    const hall = await this.prisma.hall.findUniqueOrThrow({
      where: { id: hallId },
      include: { slots: { where: { isActive: true }, orderBy: { startTime: 'asc' } } },
    });
    const m = month ?? currentMonth();
    const { from, to, days } = monthRange(m);
    const bookings = await this.prisma.hallBooking.findMany({
      where: {
        hallId,
        bookingDate: dateOnlyRange(from, to),
        status: { in: [HallBookingStatus.APPROVED, HallBookingStatus.PENDING] },
      },
      select: { slotId: true, bookingDate: true, status: true },
    });
    const booked = new Set<string>();
    const pending = new Map<string, number>();
    for (const b of bookings) {
      const key = `${fromDateOnly(b.bookingDate)}|${b.slotId}`;
      if (b.status === HallBookingStatus.APPROVED) booked.add(key);
      else pending.set(key, (pending.get(key) ?? 0) + 1);
    }
    return {
      hallId,
      month: m,
      slots: hall.slots.map((s) => ({ id: s.id, name: s.name, startTime: s.startTime, endTime: s.endTime })),
      days: days.map((date) => ({
        date,
        slots: hall.slots.map((s) => {
          const key = `${date}|${s.id}`;
          return {
            slotId: s.id,
            status: booked.has(key) ? 'BOOKED' : 'AVAILABLE',
            ...(includePending ? { pendingCount: pending.get(key) ?? 0 } : {}),
          };
        }),
      })),
    };
  }

  // ---- shared validation ----------------------------------------------------

  private async validateRequest(
    temple: Temple,
    dto: { hallId: string; slotId: string; bookingDate: string; guestCount?: number },
    earliest: string,
  ) {
    const hall = await this.prisma.hall.findFirst({ where: { id: dto.hallId, templeId: temple.id } });
    if (!hall || !hall.isActive || !hall.isBookable)
      throw AppException.badRequest(ErrorCode.BAD_REQUEST, 'This hall cannot be booked');
    const slot = await this.prisma.hallSlot.findFirst({ where: { id: dto.slotId, hallId: hall.id, isActive: true } });
    if (!slot) throw AppException.badRequest(ErrorCode.BAD_REQUEST, 'slotId is not an active slot of this hall');
    const latest = addDays(todayStr(), MAX_DAYS_AHEAD);
    if (dto.bookingDate < earliest || dto.bookingDate > latest) {
      throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, [
        `bookingDate must be between ${earliest} and ${latest}`,
      ]);
    }
    if (dto.guestCount && hall.capacity && dto.guestCount > hall.capacity) {
      throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, [
        `guestCount exceeds the hall capacity of ${hall.capacity}`,
      ]);
    }
    const taken = await this.prisma.hallBooking.findFirst({
      where: {
        hallId: hall.id,
        slotId: slot.id,
        bookingDate: toDateOnly(dto.bookingDate),
        status: HallBookingStatus.APPROVED,
      },
    });
    if (taken) throw slotTaken();
    return { hall, slot };
  }

  private notifyData(temple: Temple, hallName: string, slotName: string, booking: { bookingDate: Date }, extra = {}) {
    return { hallName, slotName, bookingDate: fromDateOnly(booking.bookingDate), templeName: temple.name, ...extra };
  }

  /**
   * Approves inside `tx`: re-checks for an APPROVED booking (the partial unique index is the final
   * guard), then rejects every other PENDING request for that hall + slot + date and notifies them.
   */
  private async approveInTx(
    tx: Prisma.TransactionClient,
    temple: Temple,
    booking: HallBooking & { hall: { name: string }; slot: { name: string } },
    actor: AuthenticatedUser,
  ) {
    const same = {
      hallId: booking.hallId,
      slotId: booking.slotId,
      bookingDate: booking.bookingDate,
      id: { not: booking.id },
    };
    if (await tx.hallBooking.findFirst({ where: { ...same, status: HallBookingStatus.APPROVED } })) throw slotTaken();
    const now = new Date();
    await tx.hallBooking.update({
      where: { id: booking.id },
      data: { status: HallBookingStatus.APPROVED, reviewedById: actor.userId, reviewedAt: now },
    });
    const losers = await tx.hallBooking.findMany({ where: { ...same, status: HallBookingStatus.PENDING } });
    if (losers.length) {
      await tx.hallBooking.updateMany({
        where: { id: { in: losers.map((l) => l.id) } },
        data: {
          status: HallBookingStatus.REJECTED,
          reviewNote: AUTO_REJECT_NOTE,
          reviewedById: actor.userId,
          reviewedAt: now,
        },
      });
      await this.notifications.notifyUsers(
        'booking.rejected',
        temple.organizationId,
        losers.map((l) => l.requestedById),
        this.notifyData(temple, booking.hall.name, booking.slot.name, booking, { reason: AUTO_REJECT_NOTE }),
        tx,
      );
    }
    await this.notifications.notifyUsers(
      'booking.approved',
      temple.organizationId,
      [booking.requestedById],
      this.notifyData(temple, booking.hall.name, booking.slot.name, booking),
      tx,
    );
    return losers.map((l) => l.id);
  }

  private async getBooking(templeId: string, bookingId: string) {
    const booking = await this.prisma.hallBooking.findFirst({
      where: { id: bookingId, templeId },
      include: BOOKING_INCLUDE,
    });
    if (!booking) throw AppException.notFound('Booking not found');
    return booking;
  }

  // ---- temple side ----------------------------------------------------------

  /** Each PENDING row has `hasConflict`: another PENDING or APPROVED booking wants the same hall + slot + date. */
  async list(ctx: TempleContext, query: ListHallBookingsQueryDto) {
    const where: Prisma.HallBookingWhereInput = {
      templeId: ctx.temple.id,
      ...(query.status ? { status: query.status } : {}),
      ...(query.hallId ? { hallId: query.hallId } : {}),
      bookingDate: dateOnlyRange(query.from, query.to),
    };
    const page = await paginate(
      query,
      (args) =>
        this.prisma.hallBooking.findMany({
          where,
          include: BOOKING_INCLUDE,
          orderBy: [{ bookingDate: 'asc' }, { createdAt: 'asc' }],
          ...args,
        }),
      () => this.prisma.hallBooking.count({ where }),
    );
    const pendingDates = [
      ...new Set(page.items.filter((b) => b.status === HallBookingStatus.PENDING).map((b) => b.bookingDate)),
    ];
    const counts = pendingDates.length
      ? await this.prisma.hallBooking.groupBy({
          by: ['hallId', 'slotId', 'bookingDate'],
          where: {
            templeId: ctx.temple.id,
            bookingDate: { in: pendingDates },
            status: { in: [HallBookingStatus.PENDING, HallBookingStatus.APPROVED] },
          },
          _count: { _all: true },
        })
      : [];
    const key = (b: { hallId: string; slotId: string; bookingDate: Date }) =>
      `${b.hallId}|${b.slotId}|${fromDateOnly(b.bookingDate)}`;
    const countByKey = new Map(counts.map((c) => [key(c), c._count._all]));
    return {
      ...page,
      items: page.items.map((b) => ({
        ...b,
        ...(b.status === HallBookingStatus.PENDING ? { hasConflict: (countByKey.get(key(b)) ?? 0) > 1 } : {}),
      })),
    };
  }

  /** Walk-in booking by the temple: APPROVED at once (other PENDING requests for the slot are rejected). */
  async createDirect(actor: AuthenticatedUser, ctx: TempleContext, dto: DirectHallBookingDto) {
    const temple = ctx.temple;
    await this.validateRequest(temple, dto, todayStr());
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const created = await tx.hallBooking.create({
          data: {
            organizationId: temple.organizationId,
            templeId: temple.id,
            hallId: dto.hallId,
            slotId: dto.slotId,
            bookingDate: toDateOnly(dto.bookingDate),
            occasion: dto.occasion,
            purpose: dto.purpose,
            guestCount: dto.guestCount,
            requestedById: actor.userId,
            contactName: dto.contactName,
            contactPhone: dto.contactPhone,
            offeredDonationAmount:
              dto.offeredDonationAmount !== undefined ? toDecimal(dto.offeredDonationAmount) : undefined,
          },
          include: { hall: { select: { name: true } }, slot: { select: { name: true } } },
        });
        const rejected = await this.approveInTx(tx, temple, created, actor);
        await this.audit.log(
          {
            action: 'hall_booking.direct_created',
            entityType: 'HallBooking',
            entityId: created.id,
            after: { ...created, status: HallBookingStatus.APPROVED, autoRejectedIds: rejected },
            actor,
            templeId: temple.id,
          },
          tx,
        );
        return created.id;
      });
      return this.getBooking(temple.id, id);
    } catch (error) {
      if (isUniqueViolation(error)) throw slotTaken();
      throw error;
    }
  }

  async approve(actor: AuthenticatedUser, ctx: TempleContext, bookingId: string, dto: OptionalNoteDto) {
    const booking = await this.getBooking(ctx.temple.id, bookingId);
    if (booking.status !== HallBookingStatus.PENDING) {
      throw AppException.conflict(ErrorCode.INVALID_STATUS_TRANSITION, `This booking is ${booking.status}`);
    }
    try {
      await this.prisma.$transaction(async (tx) => {
        if (dto.note) await tx.hallBooking.update({ where: { id: bookingId }, data: { reviewNote: dto.note } });
        const rejected = await this.approveInTx(tx, ctx.temple, booking, actor);
        await this.audit.log(
          {
            action: 'hall_booking.approved',
            entityType: 'HallBooking',
            entityId: bookingId,
            before: { status: booking.status },
            after: { status: HallBookingStatus.APPROVED, autoRejectedIds: rejected },
            actor,
            templeId: ctx.temple.id,
          },
          tx,
        );
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw slotTaken();
      throw error;
    }
    return this.getBooking(ctx.temple.id, bookingId);
  }

  async reject(actor: AuthenticatedUser, ctx: TempleContext, bookingId: string, dto: BookingReasonDto) {
    const booking = await this.getBooking(ctx.temple.id, bookingId);
    if (booking.status !== HallBookingStatus.PENDING) {
      throw AppException.conflict(ErrorCode.INVALID_STATUS_TRANSITION, `This booking is ${booking.status}`);
    }
    return this.decide(
      actor,
      ctx,
      booking,
      HallBookingStatus.REJECTED,
      dto.reason,
      'hall_booking.rejected',
      'booking.rejected',
    );
  }

  async cancelByTemple(actor: AuthenticatedUser, ctx: TempleContext, bookingId: string, dto: BookingReasonDto) {
    const booking = await this.getBooking(ctx.temple.id, bookingId);
    if (booking.status !== HallBookingStatus.PENDING && booking.status !== HallBookingStatus.APPROVED) {
      throw AppException.conflict(ErrorCode.INVALID_STATUS_TRANSITION, `This booking is ${booking.status}`);
    }
    return this.decide(
      actor,
      ctx,
      booking,
      HallBookingStatus.CANCELLED,
      dto.reason,
      'hall_booking.cancelled',
      'booking.cancelled',
    );
  }

  private async decide(
    actor: AuthenticatedUser,
    ctx: TempleContext,
    booking: Prisma.HallBookingGetPayload<{ include: typeof BOOKING_INCLUDE }>,
    status: HallBookingStatus,
    reason: string,
    action: string,
    templateKey: string,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await tx.hallBooking.update({
        where: { id: booking.id },
        data: { status, reviewNote: reason, reviewedById: actor.userId, reviewedAt: new Date() },
      });
      await this.audit.log(
        {
          action,
          entityType: 'HallBooking',
          entityId: booking.id,
          before: { status: booking.status },
          after: { status, reason },
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      await this.notifications.notifyUsers(
        templateKey,
        ctx.temple.organizationId,
        [booking.requestedById],
        this.notifyData(ctx.temple, booking.hall.name, booking.slot.name, booking, { reason }),
        tx,
      );
    });
    return this.getBooking(ctx.temple.id, booking.id);
  }

  // ---- devotee side (/me/hall-bookings) ------------------------------------

  async request(actor: AuthenticatedUser, dto: HallBookingRequestDto) {
    const hall = await this.prisma.hall.findFirst({
      where: { id: dto.hallId, temple: { organizationId: actor.organizationId!, isPublished: true, isActive: true } },
      include: { temple: true },
    });
    if (!hall) throw AppException.notFound('Hall not found');
    const temple = hall.temple;
    const { slot } = await this.validateRequest(temple, dto, addDays(todayStr(), 1));
    const bookingDate = toDateOnly(dto.bookingDate);

    const mine = await this.prisma.hallBooking.findFirst({
      where: {
        hallId: hall.id,
        slotId: slot.id,
        bookingDate,
        requestedById: actor.userId,
        status: HallBookingStatus.PENDING,
      },
    });
    if (mine)
      throw AppException.conflict(ErrorCode.CONFLICT, 'You already have a pending request for this slot and date');
    if (dto.linkedCampaignId) {
      const campaign = await this.prisma.campaign.findFirst({
        where: {
          id: dto.linkedCampaignId,
          createdById: actor.userId,
          templeId: temple.id,
          type: CampaignType.PERSONAL,
        },
      });
      if (!campaign)
        throw AppException.badRequest(
          ErrorCode.BAD_REQUEST,
          'linkedCampaignId must be your own campaign at this temple',
        );
    }
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.userId } });
    const contactName = dto.contactName ?? displayName(me);
    const contactPhone = dto.contactPhone ?? me.phone;
    if (!contactPhone) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, ['contactPhone is required']);

    const reviewers = await this.permissions.usersWithPermission(temple.id, 'hall.booking.review');
    const id = await this.prisma.$transaction(async (tx) => {
      const booking = await tx.hallBooking.create({
        data: {
          organizationId: temple.organizationId,
          templeId: temple.id,
          hallId: hall.id,
          slotId: slot.id,
          bookingDate,
          occasion: dto.occasion,
          purpose: dto.purpose,
          guestCount: dto.guestCount,
          requestedById: actor.userId,
          contactName,
          contactPhone,
          offeredDonationAmount:
            dto.offeredDonationAmount !== undefined ? toDecimal(dto.offeredDonationAmount) : undefined,
          linkedCampaignId: dto.linkedCampaignId,
        },
      });
      await ensureFollow(tx, actor.userId, temple.id, FollowSource.BOOKING);
      await this.audit.log(
        {
          action: 'hall_booking.requested',
          entityType: 'HallBooking',
          entityId: booking.id,
          after: booking,
          actor,
          templeId: temple.id,
        },
        tx,
      );
      await this.notifications.notifyUsers(
        'booking.requested',
        temple.organizationId,
        reviewers,
        this.notifyData(temple, hall.name, slot.name, booking, { requesterName: contactName }),
        tx,
      );
      return booking.id;
    });
    return this.prisma.hallBooking.findUniqueOrThrow({ where: { id }, include: BOOKING_INCLUDE });
  }

  myList(actor: AuthenticatedUser, query: PaginationQueryDto) {
    const where: Prisma.HallBookingWhereInput = { requestedById: actor.userId };
    return paginate(
      query,
      (args) =>
        this.prisma.hallBooking.findMany({
          where,
          include: { ...BOOKING_INCLUDE, temple: { select: { id: true, name: true, slug: true } } },
          orderBy: { bookingDate: 'desc' },
          ...args,
        }),
      () => this.prisma.hallBooking.count({ where }),
    );
  }

  /** PENDING, or APPROVED with the date still in the future. */
  async myCancel(actor: AuthenticatedUser, bookingId: string) {
    const booking = await this.prisma.hallBooking.findFirst({ where: { id: bookingId, requestedById: actor.userId } });
    if (!booking) throw AppException.notFound('Booking not found');
    const future = fromDateOnly(booking.bookingDate) > todayStr();
    if (!(booking.status === HallBookingStatus.PENDING || (booking.status === HallBookingStatus.APPROVED && future))) {
      throw AppException.conflict(
        ErrorCode.INVALID_STATUS_TRANSITION,
        'Only pending or upcoming approved bookings can be cancelled',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.hallBooking.update({ where: { id: bookingId }, data: { status: HallBookingStatus.CANCELLED } });
      await this.audit.log(
        {
          action: 'hall_booking.cancelled',
          entityType: 'HallBooking',
          entityId: bookingId,
          before: { status: booking.status },
          after: { status: HallBookingStatus.CANCELLED },
          actor,
          templeId: booking.templeId,
        },
        tx,
      );
    });
    return this.prisma.hallBooking.findUniqueOrThrow({ where: { id: bookingId }, include: BOOKING_INCLUDE });
  }
}
