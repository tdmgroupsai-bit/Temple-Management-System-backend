import { Injectable } from '@nestjs/common';
import {
  CampaignStatus,
  FollowSource,
  PledgeStatus,
  Prisma,
  Temple,
  UserRole,
  VolunteerApplicationStatus,
  VolunteerStatus,
} from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser, TempleContext } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { paginate } from '../../../common/utils/pagination';
import { AuditService } from '../../audit/services/audit.service';
import { ensureFollow } from '../../devotees/follow.util';
import { NotificationsService } from '../../notifications/services/notifications.service';
import {
  AddVolunteerDto,
  CampaignApplicationDto,
  ListDevoteesQueryDto,
  ListVolunteersQueryDto,
  MyVolunteerProfileDto,
  ReviewApplicationDto,
  UpdateVolunteerStatusDto,
} from '../dto/volunteer.dto';

const VOLUNTEER_SELECT = {
  id: true,
  templeId: true,
  status: true,
  joinedAt: true,
  createdAt: true,
  updatedAt: true,
  addedBy: { select: { id: true, firstName: true, lastName: true } },
  volunteer: {
    select: {
      skills: true,
      availability: true,
      isActive: true,
      user: { select: { id: true, firstName: true, lastName: true, phone: true } },
    },
  },
} satisfies Prisma.TempleVolunteerSelect;

/** Allowed temple-side status changes (§10.13, §11.7). */
const VOLUNTEER_MOVES: Record<VolunteerStatus, VolunteerStatus[]> = {
  PENDING: [VolunteerStatus.ACTIVE, VolunteerStatus.REJECTED],
  ACTIVE: [VolunteerStatus.INACTIVE],
  INACTIVE: [VolunteerStatus.ACTIVE],
  REJECTED: [VolunteerStatus.ACTIVE],
};

/** Volunteers, campaign volunteer applications and the follower list (§10.13, §10.14, §11.7). */
@Injectable()
export class VolunteersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  // ---- temple side ----------------------------------------------------------

  list(ctx: TempleContext, query: ListVolunteersQueryDto) {
    const volunteer: Prisma.VolunteerProfileWhereInput = {
      ...(query.skill ? { skills: { has: query.skill } } : {}),
      ...(query.q
        ? {
            user: {
              OR: [
                { firstName: { contains: query.q, mode: 'insensitive' } },
                { lastName: { contains: query.q, mode: 'insensitive' } },
                { phone: { contains: query.q } },
              ],
            },
          }
        : {}),
    };
    const where: Prisma.TempleVolunteerWhereInput = {
      templeId: ctx.temple.id,
      ...(query.status ? { status: query.status } : {}),
      ...(Object.keys(volunteer).length ? { volunteer } : {}),
    };
    return paginate(
      query,
      (args) =>
        this.prisma.templeVolunteer.findMany({
          where,
          select: VOLUNTEER_SELECT,
          orderBy: { createdAt: 'desc' },
          ...args,
        }),
      () => this.prisma.templeVolunteer.count({ where }),
    );
  }

  /**
   * Temple adds a volunteer by phone: finds or creates a DEVOTEE (unverified), creates the
   * VolunteerProfile if missing, an ACTIVE TempleVolunteer and a follow (ADDED_BY_TEMPLE).
   */
  async add(actor: AuthenticatedUser, ctx: TempleContext, dto: AddVolunteerDto) {
    const temple = ctx.temple;
    const organizationId = temple.organizationId;
    const id = await this.prisma.$transaction(async (tx) => {
      const user =
        (await tx.user.findFirst({ where: { organizationId, phone: dto.phone, isDeleted: false } })) ??
        (await tx.user.create({
          data: {
            organizationId,
            role: UserRole.DEVOTEE,
            phone: dto.phone,
            firstName: dto.firstName,
            lastName: dto.lastName,
            createdById: actor.userId,
          },
        }));
      await tx.volunteerProfile.upsert({
        where: { userId: user.id },
        update: { isActive: true },
        create: { userId: user.id, skills: dto.skills ?? [], availability: dto.availability },
      });
      const row = await tx.templeVolunteer.upsert({
        where: { templeId_volunteerProfileId: { templeId: temple.id, volunteerProfileId: user.id } },
        update: { status: VolunteerStatus.ACTIVE, addedById: actor.userId, joinedAt: new Date() },
        create: {
          templeId: temple.id,
          volunteerProfileId: user.id,
          status: VolunteerStatus.ACTIVE,
          addedById: actor.userId,
          joinedAt: new Date(),
        },
      });
      await ensureFollow(tx, user.id, temple.id, FollowSource.ADDED_BY_TEMPLE);
      await this.audit.log(
        {
          action: 'volunteer.added',
          entityType: 'TempleVolunteer',
          entityId: row.id,
          after: row,
          actor,
          templeId: temple.id,
        },
        tx,
      );
      await this.notifications.notifyPhone(
        'volunteer.added',
        organizationId,
        dto.phone,
        { name: user.firstName, templeName: temple.name },
        user.id,
        tx,
      );
      return row.id;
    });
    return this.prisma.templeVolunteer.findUniqueOrThrow({ where: { id }, select: VOLUNTEER_SELECT });
  }

  async setStatus(actor: AuthenticatedUser, ctx: TempleContext, id: string, dto: UpdateVolunteerStatusDto) {
    const before = await this.prisma.templeVolunteer.findFirst({ where: { id, templeId: ctx.temple.id } });
    if (!before) throw AppException.notFound('Volunteer not found');
    if (!VOLUNTEER_MOVES[before.status].includes(dto.status)) {
      throw AppException.conflict(
        ErrorCode.INVALID_STATUS_TRANSITION,
        `Cannot move a ${before.status} volunteer to ${dto.status}`,
      );
    }
    await this.prisma.$transaction(async (tx) => {
      const after = await tx.templeVolunteer.update({
        where: { id },
        data: {
          status: dto.status,
          ...(dto.status === VolunteerStatus.ACTIVE && !before.joinedAt ? { joinedAt: new Date() } : {}),
        },
      });
      await this.audit.log(
        {
          action: 'volunteer.status_changed',
          entityType: 'TempleVolunteer',
          entityId: id,
          before: { status: before.status },
          after: { status: after.status },
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      if (before.status === VolunteerStatus.PENDING) {
        await this.notifications.notifyUsers(
          dto.status === VolunteerStatus.ACTIVE ? 'volunteer.approved' : 'volunteer.rejected',
          ctx.temple.organizationId,
          [before.volunteerProfileId],
          { templeName: ctx.temple.name },
          tx,
        );
      }
    });
    return this.prisma.templeVolunteer.findUniqueOrThrow({ where: { id }, select: VOLUNTEER_SELECT });
  }

  private async templeCampaign(ctx: TempleContext, campaignId: string) {
    const campaign = await this.prisma.campaign.findFirst({ where: { id: campaignId, templeId: ctx.temple.id } });
    if (!campaign) throw AppException.notFound('Campaign not found');
    return campaign;
  }

  async campaignVolunteers(ctx: TempleContext, campaignId: string, query: ListVolunteersQueryDto) {
    await this.templeCampaign(ctx, campaignId);
    const where: Prisma.CampaignVolunteerWhereInput = { campaignId };
    return paginate(
      query,
      (args) =>
        this.prisma.campaignVolunteer.findMany({
          where,
          include: {
            volunteer: {
              select: {
                skills: true,
                availability: true,
                user: { select: { id: true, firstName: true, lastName: true, phone: true } },
              },
            },
          },
          orderBy: { createdAt: 'asc' },
          ...args,
        }),
      () => this.prisma.campaignVolunteer.count({ where }),
    );
  }

  /** Approving also creates or activates the temple volunteer (§11.7). */
  async reviewApplication(
    actor: AuthenticatedUser,
    ctx: TempleContext,
    campaignId: string,
    applicationId: string,
    dto: ReviewApplicationDto,
  ) {
    const campaign = await this.templeCampaign(ctx, campaignId);
    const application = await this.prisma.campaignVolunteer.findFirst({ where: { id: applicationId, campaignId } });
    if (!application) throw AppException.notFound('Application not found');
    if (application.status !== VolunteerApplicationStatus.APPLIED) {
      throw AppException.conflict(ErrorCode.INVALID_STATUS_TRANSITION, `This application is ${application.status}`);
    }
    const approve = dto.status === 'APPROVED';
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.campaignVolunteer.update({
        where: { id: applicationId },
        data: {
          status: approve ? VolunteerApplicationStatus.APPROVED : VolunteerApplicationStatus.REJECTED,
          reviewedById: actor.userId,
          reviewedAt: new Date(),
        },
      });
      if (approve) {
        await tx.templeVolunteer.upsert({
          where: {
            templeId_volunteerProfileId: {
              templeId: ctx.temple.id,
              volunteerProfileId: application.volunteerProfileId,
            },
          },
          update: { status: VolunteerStatus.ACTIVE, joinedAt: new Date() },
          create: {
            templeId: ctx.temple.id,
            volunteerProfileId: application.volunteerProfileId,
            status: VolunteerStatus.ACTIVE,
            addedById: actor.userId,
            joinedAt: new Date(),
          },
        });
      }
      await this.audit.log(
        {
          action: approve ? 'volunteer.application_approved' : 'volunteer.application_rejected',
          entityType: 'CampaignVolunteer',
          entityId: applicationId,
          before: { status: application.status },
          after: { status: after.status },
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      await this.notifications.notifyUsers(
        approve ? 'volunteer.campaign_approved' : 'volunteer.rejected',
        ctx.temple.organizationId,
        [application.volunteerProfileId],
        { campaignTitle: campaign.title, templeName: ctx.temple.name },
        tx,
      );
      return after;
    });
  }

  /** Followers with source, follow date, pledge count and pledged total here, and phone (devotee.view). */
  async devotees(ctx: TempleContext, query: ListDevoteesQueryDto) {
    const where: Prisma.TempleFollowWhereInput = {
      templeId: ctx.temple.id,
      ...(query.source ? { source: query.source } : {}),
      ...(query.q
        ? {
            user: {
              OR: [
                { firstName: { contains: query.q, mode: 'insensitive' } },
                { lastName: { contains: query.q, mode: 'insensitive' } },
                { phone: { contains: query.q } },
              ],
            },
          }
        : {}),
    };
    const page = await paginate(
      query,
      (args) =>
        this.prisma.templeFollow.findMany({
          where,
          select: {
            source: true,
            createdAt: true,
            user: { select: { id: true, firstName: true, lastName: true, phone: true } },
          },
          orderBy: { createdAt: 'desc' },
          ...args,
        }),
      () => this.prisma.templeFollow.count({ where }),
    );
    const totals = await this.prisma.pledge.groupBy({
      by: ['userId'],
      where: {
        templeId: ctx.temple.id,
        userId: { in: page.items.map((f) => f.user.id) },
        status: { not: PledgeStatus.CANCELLED },
      },
      _count: { _all: true },
      _sum: { amount: true },
    });
    const byUser = new Map(totals.map((t) => [t.userId, t]));
    return {
      ...page,
      items: page.items.map((f) => ({
        ...f.user,
        source: f.source,
        followedAt: f.createdAt,
        pledgeCount: byUser.get(f.user.id)?._count._all ?? 0,
        pledgedTotal: byUser.get(f.user.id)?._sum.amount ?? new Prisma.Decimal(0),
      })),
    };
  }

  // ---- devotee side (/me/volunteer) ----------------------------------------

  async myProfile(actor: AuthenticatedUser) {
    const profile = await this.prisma.volunteerProfile.findUnique({
      where: { userId: actor.userId },
      include: {
        temples: {
          select: { id: true, status: true, joinedAt: true, temple: { select: { id: true, name: true, slug: true } } },
        },
        applications: {
          select: {
            id: true,
            status: true,
            roleNote: true,
            campaign: { select: { id: true, title: true, slug: true } },
          },
        },
      },
    });
    return { profile };
  }

  async upsertMyProfile(actor: AuthenticatedUser, dto: MyVolunteerProfileDto) {
    await this.prisma.volunteerProfile.upsert({
      where: { userId: actor.userId },
      update: { skills: dto.skills, availability: dto.availability, isActive: true },
      create: { userId: actor.userId, skills: dto.skills, availability: dto.availability },
    });
    return this.myProfile(actor);
  }

  private async requireProfile(userId: string) {
    const profile = await this.prisma.volunteerProfile.findUnique({ where: { userId } });
    if (!profile || !profile.isActive) {
      throw AppException.badRequest(ErrorCode.BAD_REQUEST, 'Create your volunteer profile first (PUT /me/volunteer)');
    }
    return profile;
  }

  private async publicTemple(actor: AuthenticatedUser, templeId: string): Promise<Temple> {
    const temple = await this.prisma.temple.findFirst({
      where: { id: templeId, organizationId: actor.organizationId!, isPublished: true, isActive: true },
    });
    if (!temple) throw AppException.notFound('Temple not found');
    return temple;
  }

  /** Apply to volunteer at a temple → PENDING (§11.7). */
  async applyToTemple(actor: AuthenticatedUser, templeId: string) {
    await this.requireProfile(actor.userId);
    const temple = await this.publicTemple(actor, templeId);
    const existing = await this.prisma.templeVolunteer.findUnique({
      where: { templeId_volunteerProfileId: { templeId, volunteerProfileId: actor.userId } },
    });
    if (existing && (existing.status === VolunteerStatus.PENDING || existing.status === VolunteerStatus.ACTIVE)) {
      throw AppException.conflict(
        ErrorCode.CONFLICT,
        `You are already ${existing.status.toLowerCase()} at this temple`,
      );
    }
    return this.prisma.$transaction(async (tx) => {
      const row = existing
        ? await tx.templeVolunteer.update({ where: { id: existing.id }, data: { status: VolunteerStatus.PENDING } })
        : await tx.templeVolunteer.create({ data: { templeId, volunteerProfileId: actor.userId } });
      await ensureFollow(tx, actor.userId, temple.id, FollowSource.VOLUNTEER);
      await this.audit.log(
        { action: 'volunteer.applied', entityType: 'TempleVolunteer', entityId: row.id, after: row, actor, templeId },
        tx,
      );
      return row;
    });
  }

  /** Apply to help a LIVE or SCHEDULED campaign → APPLIED. */
  async applyToCampaign(actor: AuthenticatedUser, campaignId: string, dto: CampaignApplicationDto) {
    await this.requireProfile(actor.userId);
    const campaign = await this.prisma.campaign.findFirst({
      where: {
        id: campaignId,
        organizationId: actor.organizationId!,
        status: { in: [CampaignStatus.LIVE, CampaignStatus.SCHEDULED] },
        temple: { isPublished: true, isActive: true },
      },
    });
    if (!campaign) throw AppException.notFound('Campaign not found or not open for volunteers');
    const existing = await this.prisma.campaignVolunteer.findUnique({
      where: { campaignId_volunteerProfileId: { campaignId, volunteerProfileId: actor.userId } },
    });
    const open: VolunteerApplicationStatus[] = [
      VolunteerApplicationStatus.APPLIED,
      VolunteerApplicationStatus.APPROVED,
    ];
    if (existing && open.includes(existing.status)) {
      throw AppException.conflict(
        ErrorCode.CONFLICT,
        `You have already ${existing.status.toLowerCase()} for this campaign`,
      );
    }
    return this.prisma.$transaction(async (tx) => {
      const row = existing
        ? await tx.campaignVolunteer.update({
            where: { id: existing.id },
            data: {
              status: VolunteerApplicationStatus.APPLIED,
              roleNote: dto.roleNote,
              reviewedById: null,
              reviewedAt: null,
            },
          })
        : await tx.campaignVolunteer.create({
            data: { campaignId, volunteerProfileId: actor.userId, roleNote: dto.roleNote },
          });
      await ensureFollow(tx, actor.userId, campaign.templeId, FollowSource.VOLUNTEER);
      await this.audit.log(
        {
          action: 'volunteer.campaign_applied',
          entityType: 'CampaignVolunteer',
          entityId: row.id,
          after: row,
          actor,
          templeId: campaign.templeId,
        },
        tx,
      );
      return row;
    });
  }

  async withdrawFromCampaign(actor: AuthenticatedUser, campaignId: string) {
    const existing = await this.prisma.campaignVolunteer.findUnique({
      where: { campaignId_volunteerProfileId: { campaignId, volunteerProfileId: actor.userId } },
      include: { campaign: { select: { templeId: true } } },
    });
    if (!existing) throw AppException.notFound('Application not found');
    if (
      existing.status !== VolunteerApplicationStatus.APPLIED &&
      existing.status !== VolunteerApplicationStatus.APPROVED
    ) {
      throw AppException.conflict(ErrorCode.INVALID_STATUS_TRANSITION, `This application is ${existing.status}`);
    }
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.campaignVolunteer.update({
        where: { id: existing.id },
        data: { status: VolunteerApplicationStatus.WITHDRAWN },
      });
      await this.audit.log(
        {
          action: 'volunteer.campaign_withdrawn',
          entityType: 'CampaignVolunteer',
          entityId: row.id,
          before: { status: existing.status },
          after: { status: row.status },
          actor,
          templeId: existing.campaign.templeId,
        },
        tx,
      );
      return row;
    });
  }

  /** For event registrations: a logged-in volunteer must have a profile (§11.7). */
  async hasProfile(userId: string): Promise<boolean> {
    const profile = await this.prisma.volunteerProfile.findUnique({ where: { userId } });
    return !!profile?.isActive;
  }
}
