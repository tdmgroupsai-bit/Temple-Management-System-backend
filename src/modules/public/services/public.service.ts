import { Injectable } from '@nestjs/common';
import {
  CampaignStatus,
  CampaignType,
  EventRegistrationStatus,
  FollowSource,
  OrganizationStatus,
  PledgeStatus,
  Prisma,
  UserRole,
} from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { advisoryXactLock } from '../../../common/utils/locks';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { diffDays, fromDateOnly, relativeTime, todayStr } from '../../../common/utils/dates';
import { paginate, paginateArray, PaginationQueryDto } from '../../../common/utils/pagination';
import { shortDisplayName } from '../../../common/utils/user-summary';
import { PUBLIC_STATUSES } from '../../campaigns/campaign-state';
import { CreatePledgeDto } from '../../campaigns/dto/campaign.dto';
import { CampaignsService } from '../../campaigns/services/campaigns.service';
import { PledgesService } from '../../campaigns/services/pledges.service';
import { ensureFollow } from '../../devotees/follow.util';
import { AvailabilityQueryDto } from '../../halls/dto/hall.dto';
import { HallBookingsService } from '../../halls/services/hall-bookings.service';
import { VolunteersService } from '../../volunteers/services/volunteers.service';
import {
  EventRegistrationDto,
  PublicCampaignsQueryDto,
  PublicEventsQueryDto,
  PublicTemplesQueryDto,
} from '../dto/public.dto';

const DONOR_WALL_SIZE = 50;
const OG_DESCRIPTION_LENGTH = 160;

const TEMPLE_CARD_SELECT = {
  id: true,
  name: true,
  slug: true,
  sect: true,
  mulnayakBhagwan: true,
  city: true,
  state: true,
  description: true,
  coverImageFileId: true,
} satisfies Prisma.TempleSelect;

const CAMPAIGN_CARD_SELECT = {
  id: true,
  slug: true,
  title: true,
  type: true,
  occasion: true,
  status: true,
  goalAmount: true,
  pledgedAmount: true,
  pledgeCount: true,
  startDate: true,
  endDate: true,
  isFeatured: true,
  coverImage: { select: { url: true } },
  category: { select: { name: true } },
  createdBy: { select: { firstName: true, lastName: true } },
} satisfies Prisma.CampaignSelect;

const EVENT_PUBLIC_SELECT = {
  id: true,
  slug: true,
  title: true,
  description: true,
  type: true,
  startsAt: true,
  endsAt: true,
  venue: true,
  registrationEnabled: true,
  maxRegistrations: true,
  coverImage: { select: { url: true } },
} satisfies Prisma.EventSelect;

type CampaignCard = Prisma.CampaignGetPayload<{ select: typeof CAMPAIGN_CARD_SELECT }>;

/**
 * Public website APIs (§10.15): only active organisations, published active temples,
 * LIVE / SCHEDULED / CLOSED campaigns and published events. Never user phones, emails or IDs.
 */
@Injectable()
export class PublicService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly campaigns: CampaignsService,
    private readonly pledges: PledgesService,
    private readonly bookings: HallBookingsService,
    private readonly volunteers: VolunteersService,
  ) {}

  // ---- lookups --------------------------------------------------------------

  private async org(orgSlug: string) {
    const org = await this.prisma.organization.findUnique({ where: { slug: orgSlug } });
    if (!org || org.status !== OrganizationStatus.ACTIVE) throw AppException.notFound('Organisation not found');
    return org;
  }

  private async temple(orgSlug: string, templeSlug: string) {
    const org = await this.org(orgSlug);
    const temple = await this.prisma.temple.findFirst({
      where: { organizationId: org.id, slug: templeSlug, isPublished: true, isActive: true },
    });
    if (!temple) throw AppException.notFound('Temple not found');
    return { org, temple };
  }

  private async fileUrls(ids: (string | null)[]): Promise<Map<string, string>> {
    const wanted = ids.filter((id): id is string => !!id);
    if (!wanted.length) return new Map();
    const files = await this.prisma.fileAsset.findMany({
      where: { id: { in: wanted }, isPublic: true },
      select: { id: true, url: true },
    });
    return new Map(files.map((f) => [f.id, f.url]));
  }

  private campaignCard(row: CampaignCard) {
    const { createdBy, coverImage, category, ...rest } = row;
    const goal = row.goalAmount ? Number(row.goalAmount) : null;
    const today = todayStr();
    return {
      ...rest,
      category: category?.name ?? null,
      coverImageUrl: coverImage?.url ?? null,
      progressPercent: goal ? Math.min(100, Math.round((Number(row.pledgedAmount) / goal) * 1000) / 10) : null,
      daysLeft: row.endDate ? Math.max(0, diffDays(today, fromDateOnly(row.endDate))) : null,
      startedBy: row.type === CampaignType.PERSONAL ? `Started by ${shortDisplayName(createdBy)}` : null,
    };
  }

  // ---- organisation + temples ----------------------------------------------

  async organization(orgSlug: string) {
    const org = await this.org(orgSlug);
    const urls = await this.fileUrls([org.logoFileId]);
    return {
      name: org.name,
      slug: org.slug,
      logoUrl: org.logoFileId ? (urls.get(org.logoFileId) ?? null) : null,
      city: org.city,
      state: org.state,
    };
  }

  async temples(orgSlug: string, query: PublicTemplesQueryDto) {
    const org = await this.org(orgSlug);
    const where: Prisma.TempleWhereInput = {
      organizationId: org.id,
      isPublished: true,
      isActive: true,
      ...(query.city ? { city: { equals: query.city, mode: 'insensitive' } } : {}),
      ...(query.sect ? { sect: query.sect } : {}),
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
    const page = await paginate(
      query,
      (args) => this.prisma.temple.findMany({ where, select: TEMPLE_CARD_SELECT, orderBy: { name: 'asc' }, ...args }),
      () => this.prisma.temple.count({ where }),
    );
    const urls = await this.fileUrls(page.items.map((t) => t.coverImageFileId));
    return {
      ...page,
      items: page.items.map(({ coverImageFileId, description, ...t }) => ({
        ...t,
        shortDescription: description ? description.slice(0, 200) : null,
        coverImageUrl: coverImageFileId ? (urls.get(coverImageFileId) ?? null) : null,
      })),
    };
  }

  async templeProfile(orgSlug: string, templeSlug: string) {
    const { temple } = await this.temple(orgSlug, templeSlug);
    const now = new Date();
    const [images, liveCampaigns, upcomingEvents, halls, urls] = await Promise.all([
      this.prisma.templeImage.findMany({
        where: { templeId: temple.id },
        orderBy: { sortOrder: 'asc' },
        select: { caption: true, sortOrder: true, file: { select: { url: true } } },
      }),
      this.prisma.campaign.findMany({
        where: { templeId: temple.id, status: CampaignStatus.LIVE },
        select: CAMPAIGN_CARD_SELECT,
        orderBy: [{ isFeatured: 'desc' }, { pledgedAmount: 'desc' }],
        take: 5,
      }),
      this.prisma.event.findMany({
        where: { templeId: temple.id, isPublished: true, OR: [{ startsAt: { gte: now } }, { endsAt: { gte: now } }] },
        select: EVENT_PUBLIC_SELECT,
        orderBy: { startsAt: 'asc' },
        take: 5,
      }),
      this.publicHalls(temple.id),
      this.fileUrls([temple.coverImageFileId]),
    ]);
    return {
      id: temple.id,
      name: temple.name,
      slug: temple.slug,
      sect: temple.sect,
      mulnayakBhagwan: temple.mulnayakBhagwan,
      description: temple.description,
      trustName: temple.trustName,
      addressLine: temple.addressLine,
      city: temple.city,
      state: temple.state,
      pincode: temple.pincode,
      latitude: temple.latitude,
      longitude: temple.longitude,
      mapUrl: temple.mapUrl,
      phone: temple.phone,
      email: temple.email,
      darshanTimings: temple.darshanTimings,
      coverImageUrl: temple.coverImageFileId ? (urls.get(temple.coverImageFileId) ?? null) : null,
      images: images.map((i) => ({ url: i.file.url, caption: i.caption, sortOrder: i.sortOrder })),
      allowPersonalCampaigns: temple.allowPersonalCampaigns,
      liveCampaigns: liveCampaigns.map((c) => this.campaignCard(c)),
      upcomingEvents: upcomingEvents.map(({ coverImage, ...e }) => ({ ...e, coverImageUrl: coverImage?.url ?? null })),
      halls,
    };
  }

  // ---- campaigns ------------------------------------------------------------

  async campaignList(orgSlug: string, templeSlug: string, query: PublicCampaignsQueryDto) {
    const { temple } = await this.temple(orgSlug, templeSlug);
    const where: Prisma.CampaignWhereInput = {
      templeId: temple.id,
      status: query.status ? (query.status as CampaignStatus) : { in: PUBLIC_STATUSES },
      ...(query.type ? { type: query.type } : {}),
    };
    return paginate(
      query,
      (args) =>
        this.prisma.campaign.findMany({
          where,
          select: CAMPAIGN_CARD_SELECT,
          orderBy: [{ isFeatured: 'desc' }, { startDate: 'desc' }],
          ...args,
        }),
      () => this.prisma.campaign.count({ where }),
      (row) => this.campaignCard(row),
    );
  }

  private async publicCampaign(orgSlug: string, templeSlug: string, campaignSlug: string, statuses = PUBLIC_STATUSES) {
    const { org, temple } = await this.temple(orgSlug, templeSlug);
    const campaign = await this.prisma.campaign.findFirst({
      where: { templeId: temple.id, slug: campaignSlug, status: { in: statuses } },
    });
    if (!campaign) throw AppException.notFound('Campaign not found');
    return { org, temple, campaign };
  }

  /** Story, images, totals, progress, days left, donor wall (§11.5) and share links. */
  async campaignDetail(orgSlug: string, templeSlug: string, campaignSlug: string) {
    const { org, temple, campaign } = await this.publicCampaign(orgSlug, templeSlug, campaignSlug);
    const [card, images, donors] = await Promise.all([
      this.prisma.campaign.findUniqueOrThrow({ where: { id: campaign.id }, select: CAMPAIGN_CARD_SELECT }),
      this.prisma.campaignImage.findMany({
        where: { campaignId: campaign.id },
        orderBy: { sortOrder: 'asc' },
        select: { sortOrder: true, file: { select: { url: true } } },
      }),
      campaign.showDonorWall
        ? this.prisma.pledge.findMany({
            where: { campaignId: campaign.id, status: { not: PledgeStatus.CANCELLED } },
            orderBy: { createdAt: 'desc' },
            take: DONOR_WALL_SIZE,
            select: { name: true, isAnonymous: true, amount: true, message: true, createdAt: true },
          })
        : Promise.resolve([]),
    ]);
    const url = this.campaigns.shareUrl(org.slug, temple.slug, campaign.slug);
    const presented = this.campaignCard(card);
    return {
      ...presented,
      story: campaign.story,
      suggestedAmounts: campaign.suggestedAmounts,
      allowAnonymous: campaign.allowAnonymous,
      showDonorWall: campaign.showDonorWall,
      temple: { name: temple.name, slug: temple.slug },
      images: images.map((i) => ({ url: i.file.url, sortOrder: i.sortOrder })),
      donorWall: donors.map((d) => ({
        name: d.isAnonymous ? 'Anonymous' : d.name,
        amount: d.amount,
        message: d.message,
        when: relativeTime(d.createdAt),
      })),
      share: {
        url,
        whatsappUrl: `https://wa.me/?text=${encodeURIComponent(`${campaign.title} ${url}`)}`,
        ogTitle: campaign.title,
        ogDescription: campaign.story.slice(0, OG_DESCRIPTION_LENGTH),
        ogImage: presented.coverImageUrl,
      },
    };
  }

  async pledge(
    orgSlug: string,
    templeSlug: string,
    campaignSlug: string,
    dto: CreatePledgeDto,
    user?: AuthenticatedUser,
  ) {
    // A paused campaign is hidden from reads but answers pledges with 409 CAMPAIGN_NOT_LIVE, not 404.
    const { campaign } = await this.publicCampaign(orgSlug, templeSlug, campaignSlug, [
      ...PUBLIC_STATUSES,
      CampaignStatus.PAUSED,
    ]);
    return this.pledges.create(campaign, dto, user);
  }

  // ---- events ---------------------------------------------------------------

  async eventList(orgSlug: string, templeSlug: string, query: PublicEventsQueryDto) {
    const { temple } = await this.temple(orgSlug, templeSlug);
    const now = new Date();
    const past = query.when === 'past';
    const where: Prisma.EventWhereInput = {
      templeId: temple.id,
      isPublished: true,
      ...(past
        ? { startsAt: { lt: now }, OR: [{ endsAt: null }, { endsAt: { lt: now } }] }
        : { OR: [{ startsAt: { gte: now } }, { endsAt: { gte: now } }] }),
    };
    return paginate(
      query,
      (args) =>
        this.prisma.event.findMany({
          where,
          select: EVENT_PUBLIC_SELECT,
          orderBy: { startsAt: past ? 'desc' : 'asc' },
          ...args,
        }),
      () => this.prisma.event.count({ where }),
      ({ coverImage, ...e }) => ({ ...e, coverImageUrl: coverImage?.url ?? null }),
    );
  }

  private async publicEvent(orgSlug: string, templeSlug: string, eventSlug: string) {
    const { temple } = await this.temple(orgSlug, templeSlug);
    const event = await this.prisma.event.findFirst({
      where: { templeId: temple.id, slug: eventSlug, isPublished: true },
    });
    if (!event) throw AppException.notFound('Event not found');
    return { temple, event };
  }

  async eventDetail(orgSlug: string, templeSlug: string, eventSlug: string) {
    const { event } = await this.publicEvent(orgSlug, templeSlug, eventSlug);
    const [row, registered] = await Promise.all([
      this.prisma.event.findUniqueOrThrow({ where: { id: event.id }, select: EVENT_PUBLIC_SELECT }),
      this.prisma.eventRegistration.count({
        where: { eventId: event.id, status: { not: EventRegistrationStatus.CANCELLED } },
      }),
    ]);
    const { coverImage, ...rest } = row;
    return {
      ...rest,
      coverImageUrl: coverImage?.url ?? null,
      spotsLeft: event.maxRegistrations ? Math.max(0, event.maxRegistrations - registered) : null,
    };
  }

  /** Registration (§10.15, §11.7): EVENT_FULL at maxRegistrations, duplicate phone 409. */
  async registerForEvent(
    orgSlug: string,
    templeSlug: string,
    eventSlug: string,
    dto: EventRegistrationDto,
    user?: AuthenticatedUser,
  ) {
    const { temple, event } = await this.publicEvent(orgSlug, templeSlug, eventSlug);
    const ended = (event.endsAt ?? event.startsAt) < new Date();
    if (!event.registrationEnabled || ended)
      throw AppException.badRequest(ErrorCode.BAD_REQUEST, 'Registration is closed for this event');
    const userId =
      user && user.role !== UserRole.PLATFORM_OWNER && user.organizationId === temple.organizationId
        ? user.userId
        : null;
    if (dto.asVolunteer && userId && !(await this.volunteers.hasProfile(userId))) {
      throw AppException.badRequest(ErrorCode.BAD_REQUEST, 'Create your volunteer profile first (PUT /me/volunteer)');
    }
    const registration = await this.prisma.$transaction(async (tx) => {
      // One registration at a time per event, so maxRegistrations cannot be overshot.
      await advisoryXactLock(tx, `event:${event.id}`);
      const existing = await tx.eventRegistration.findUnique({
        where: { eventId_phone: { eventId: event.id, phone: dto.phone } },
      });
      if (existing && existing.status !== EventRegistrationStatus.CANCELLED) {
        throw AppException.conflict(ErrorCode.CONFLICT, 'This phone number is already registered for the event');
      }
      if (event.maxRegistrations) {
        const count = await tx.eventRegistration.count({
          where: { eventId: event.id, status: { not: EventRegistrationStatus.CANCELLED } },
        });
        if (count >= event.maxRegistrations) throw AppException.conflict(ErrorCode.EVENT_FULL, 'This event is full');
      }
      const data = {
        name: dto.name,
        attendees: dto.attendees,
        asVolunteer: dto.asVolunteer ?? false,
        userId,
        status: EventRegistrationStatus.REGISTERED,
      };
      const row = existing
        ? await tx.eventRegistration.update({ where: { id: existing.id }, data })
        : await tx.eventRegistration.create({ data: { ...data, eventId: event.id, phone: dto.phone } });
      if (userId) await ensureFollow(tx, userId, temple.id, FollowSource.EVENT);
      return row;
    });
    return {
      id: registration.id,
      name: registration.name,
      attendees: registration.attendees,
      asVolunteer: registration.asVolunteer,
      status: registration.status,
      createdAt: registration.createdAt,
    };
  }

  // ---- halls ----------------------------------------------------------------

  private async publicHalls(templeId: string) {
    const halls = await this.prisma.hall.findMany({
      where: { templeId, isActive: true, isBookable: true },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        type: true,
        capacity: true,
        description: true,
        amenities: true,
        suggestedDonation: true,
        coverImage: { select: { url: true } },
        slots: {
          where: { isActive: true },
          orderBy: { startTime: 'asc' },
          select: { id: true, name: true, startTime: true, endTime: true },
        },
      },
    });
    return halls.map(({ coverImage, ...h }) => ({ ...h, coverImageUrl: coverImage?.url ?? null }));
  }

  async halls(orgSlug: string, templeSlug: string, query: PaginationQueryDto) {
    const { temple } = await this.temple(orgSlug, templeSlug);
    return paginateArray(query, await this.publicHalls(temple.id));
  }

  /** AVAILABLE / BOOKED only; pending requests are not shown publicly. */
  async hallAvailability(orgSlug: string, templeSlug: string, hallId: string, query: AvailabilityQueryDto) {
    const { temple } = await this.temple(orgSlug, templeSlug);
    const hall = await this.prisma.hall.findFirst({
      where: { id: hallId, templeId: temple.id, isActive: true, isBookable: true },
    });
    if (!hall) throw AppException.notFound('Hall not found');
    return this.bookings.availability(hall.id, query.month, false);
  }
}
