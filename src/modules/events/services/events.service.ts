import { Injectable } from '@nestjs/common';
import { EventRegistrationStatus, FilePurpose, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser, TempleContext } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { paginate } from '../../../common/utils/pagination';
import { uniqueSlug } from '../../../common/utils/slug';
import { AuditService } from '../../audit/services/audit.service';
import { FilesService } from '../../files/services/files.service';
import {
  CreateEventDto,
  ListEventsQueryDto,
  ListRegistrationsQueryDto,
  UpdateEventDto,
  UpdateRegistrationDto,
} from '../dto/event.dto';

export const EVENT_INCLUDE = {
  coverImage: { select: { id: true, url: true } },
  _count: { select: { registrations: { where: { status: { not: EventRegistrationStatus.CANCELLED } } } } },
} satisfies Prisma.EventInclude;

type EventRow = Prisma.EventGetPayload<{ include: typeof EVENT_INCLUDE }>;

export function presentEvent(row: EventRow) {
  const { _count, ...rest } = row;
  return { ...rest, registrationCount: _count.registrations };
}

/** Temple events (§10.10). */
@Injectable()
export class EventsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
  ) {}

  private async getRow(templeId: string, eventId: string) {
    const row = await this.prisma.event.findFirst({ where: { id: eventId, templeId }, include: EVENT_INCLUDE });
    if (!row) throw AppException.notFound('Event not found');
    return row;
  }

  private assertDates(startsAt?: string | Date, endsAt?: string | Date | null) {
    if (startsAt && endsAt && new Date(endsAt) < new Date(startsAt)) {
      throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, ['endsAt must not be before startsAt']);
    }
  }

  list(ctx: TempleContext, query: ListEventsQueryDto) {
    const now = new Date();
    const where: Prisma.EventWhereInput = {
      templeId: ctx.temple.id,
      ...(query.type ? { type: query.type } : {}),
      ...(query.isPublished !== undefined ? { isPublished: query.isPublished } : {}),
      ...(query.when === 'upcoming' ? { OR: [{ startsAt: { gte: now } }, { endsAt: { gte: now } }] } : {}),
      ...(query.when === 'past' ? { startsAt: { lt: now }, OR: [{ endsAt: null }, { endsAt: { lt: now } }] } : {}),
    };
    return paginate(
      query,
      (args) =>
        this.prisma.event.findMany({
          where,
          include: EVENT_INCLUDE,
          orderBy: { startsAt: query.when === 'past' ? 'desc' : 'asc' },
          ...args,
        }),
      () => this.prisma.event.count({ where }),
      presentEvent,
    );
  }

  async get(ctx: TempleContext, eventId: string) {
    return presentEvent(await this.getRow(ctx.temple.id, eventId));
  }

  /** The slug comes from the title, unique per temple, and stays fixed so shared links keep working. */
  async create(actor: AuthenticatedUser, ctx: TempleContext, dto: CreateEventDto) {
    const temple = ctx.temple;
    this.assertDates(dto.startsAt, dto.endsAt);
    if (dto.coverImageFileId) {
      await this.files.assertUsable(dto.coverImageFileId, temple.organizationId, [FilePurpose.EVENT_IMAGE], temple.id);
    }
    const slug = await uniqueSlug(
      dto.title,
      async (s) => !!(await this.prisma.event.findFirst({ where: { templeId: temple.id, slug: s } })),
    );
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.event.create({
        data: {
          ...dto,
          startsAt: new Date(dto.startsAt),
          endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
          slug,
          organizationId: temple.organizationId,
          templeId: temple.id,
          createdById: actor.userId,
        },
        include: EVENT_INCLUDE,
      });
      await this.audit.log(
        { action: 'event.created', entityType: 'Event', entityId: row.id, after: row, actor, templeId: temple.id },
        tx,
      );
      return presentEvent(row);
    });
  }

  async update(actor: AuthenticatedUser, ctx: TempleContext, eventId: string, dto: UpdateEventDto) {
    const before = await this.getRow(ctx.temple.id, eventId);
    this.assertDates(dto.startsAt ?? before.startsAt, dto.endsAt ?? before.endsAt);
    if (dto.coverImageFileId) {
      await this.files.assertUsable(
        dto.coverImageFileId,
        ctx.temple.organizationId,
        [FilePurpose.EVENT_IMAGE],
        ctx.temple.id,
      );
    }
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.event.update({
        where: { id: eventId },
        data: {
          ...dto,
          startsAt: dto.startsAt ? new Date(dto.startsAt) : undefined,
          endsAt: dto.endsAt ? new Date(dto.endsAt) : undefined,
        },
        include: EVENT_INCLUDE,
      });
      await this.audit.log(
        {
          action: 'event.updated',
          entityType: 'Event',
          entityId: eventId,
          before,
          after,
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      return presentEvent(after);
    });
  }

  async setPublished(actor: AuthenticatedUser, ctx: TempleContext, eventId: string, isPublished: boolean) {
    const before = await this.getRow(ctx.temple.id, eventId);
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.event.update({ where: { id: eventId }, data: { isPublished }, include: EVENT_INCLUDE });
      await this.audit.log(
        {
          action: isPublished ? 'event.published' : 'event.unpublished',
          entityType: 'Event',
          entityId: eventId,
          before: { isPublished: before.isPublished },
          after: { isPublished },
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      return presentEvent(after);
    });
  }

  async registrations(ctx: TempleContext, eventId: string, query: ListRegistrationsQueryDto) {
    await this.getRow(ctx.temple.id, eventId);
    const where: Prisma.EventRegistrationWhereInput = {
      eventId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.asVolunteer !== undefined ? { asVolunteer: query.asVolunteer } : {}),
    };
    return paginate(
      query,
      (args) => this.prisma.eventRegistration.findMany({ where, orderBy: { createdAt: 'asc' }, ...args }),
      () => this.prisma.eventRegistration.count({ where }),
    );
  }

  async updateRegistration(
    actor: AuthenticatedUser,
    ctx: TempleContext,
    eventId: string,
    regId: string,
    dto: UpdateRegistrationDto,
  ) {
    await this.getRow(ctx.temple.id, eventId);
    const before = await this.prisma.eventRegistration.findFirst({ where: { id: regId, eventId } });
    if (!before) throw AppException.notFound('Registration not found');
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.eventRegistration.update({ where: { id: regId }, data: { status: dto.status } });
      await this.audit.log(
        {
          action: 'event.registration_updated',
          entityType: 'EventRegistration',
          entityId: regId,
          before: { status: before.status },
          after: { status: after.status },
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      return after;
    });
  }
}
