import { Injectable } from '@nestjs/common';
import { CampaignStatus, FilePurpose, FollowSource, HallBookingStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { toDateOnly } from '../../../common/utils/dates';
import { paginate, PaginationQueryDto } from '../../../common/utils/pagination';
import { sanitizeUser } from '../../../common/utils/sanitize-user';
import { FilesService } from '../../files/services/files.service';
import { UpdateMyProfileDto } from '../dto/devotee.dto';
import { ensureFollow } from '../follow.util';

/** Devotee self-service (§10.14): profile, My Temples, follows, event registrations. */
@Injectable()
export class DevoteesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
  ) {}

  /** The DevoteeProfile is created lazily on first use (§5.1). */
  private async ensureProfile(userId: string) {
    return this.prisma.devoteeProfile.upsert({ where: { userId }, update: {}, create: { userId } });
  }

  async getProfile(actor: AuthenticatedUser) {
    const profile = await this.ensureProfile(actor.userId);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.userId } });
    return { user: sanitizeUser(user), profile };
  }

  async updateProfile(actor: AuthenticatedUser, dto: UpdateMyProfileDto) {
    if (dto.avatarFileId) await this.files.assertUsable(dto.avatarFileId, actor.organizationId!, [FilePurpose.AVATAR]);
    await this.ensureProfile(actor.userId);
    const { firstName, lastName, avatarFileId, dateOfBirth, anniversaryDate, ...profile } = dto;
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: actor.userId }, data: { firstName, lastName, avatarFileId } }),
      this.prisma.devoteeProfile.update({
        where: { userId: actor.userId },
        data: {
          ...profile,
          dateOfBirth: dateOfBirth ? toDateOnly(dateOfBirth) : undefined,
          anniversaryDate: anniversaryDate ? toDateOnly(anniversaryDate) : undefined,
        },
      }),
    ]);
    return this.getProfile(actor);
  }

  /** Followed temples with the source, my live campaigns there and my pending bookings there. */
  async myTemples(actor: AuthenticatedUser, query: PaginationQueryDto) {
    const where: Prisma.TempleFollowWhereInput = { userId: actor.userId };
    const page = await paginate(
      query,
      (args) =>
        this.prisma.templeFollow.findMany({
          where,
          select: {
            source: true,
            createdAt: true,
            temple: {
              select: {
                id: true,
                name: true,
                slug: true,
                city: true,
                sect: true,
                coverImageFileId: true,
                isPublished: true,
              },
            },
          },
          orderBy: { createdAt: 'desc' },
          ...args,
        }),
      () => this.prisma.templeFollow.count({ where }),
    );
    const templeIds = page.items.map((f) => f.temple.id);
    const [campaigns, bookings] = await Promise.all([
      this.prisma.campaign.findMany({
        where: { createdById: actor.userId, templeId: { in: templeIds }, status: CampaignStatus.LIVE },
        select: {
          id: true,
          templeId: true,
          title: true,
          slug: true,
          pledgedAmount: true,
          pledgeCount: true,
          goalAmount: true,
        },
      }),
      this.prisma.hallBooking.findMany({
        where: { requestedById: actor.userId, templeId: { in: templeIds }, status: HallBookingStatus.PENDING },
        select: {
          id: true,
          templeId: true,
          bookingDate: true,
          hall: { select: { id: true, name: true } },
          slot: { select: { id: true, name: true } },
        },
      }),
    ]);
    return {
      ...page,
      items: page.items.map((f) => ({
        temple: f.temple,
        source: f.source,
        followedAt: f.createdAt,
        myLiveCampaigns: campaigns.filter((c) => c.templeId === f.temple.id),
        myPendingBookings: bookings.filter((b) => b.templeId === f.temple.id),
      })),
    };
  }

  /** Only published, active temples of my organisation. */
  async follow(actor: AuthenticatedUser, templeId: string) {
    const temple = await this.prisma.temple.findFirst({
      where: { id: templeId, organizationId: actor.organizationId!, isPublished: true, isActive: true },
    });
    if (!temple) throw AppException.notFound('Temple not found');
    await ensureFollow(this.prisma, actor.userId, templeId, FollowSource.FOLLOWED);
    return this.prisma.templeFollow.findUniqueOrThrow({
      where: { userId_templeId: { userId: actor.userId, templeId } },
    });
  }

  async unfollow(actor: AuthenticatedUser, templeId: string) {
    const result = await this.prisma.templeFollow.deleteMany({ where: { userId: actor.userId, templeId } });
    if (result.count === 0) throw AppException.notFound('You do not follow this temple');
    return { unfollowed: true };
  }

  myEventRegistrations(actor: AuthenticatedUser, query: PaginationQueryDto) {
    const where: Prisma.EventRegistrationWhereInput = { userId: actor.userId };
    return paginate(
      query,
      (args) =>
        this.prisma.eventRegistration.findMany({
          where,
          include: {
            event: {
              select: {
                id: true,
                title: true,
                slug: true,
                startsAt: true,
                endsAt: true,
                venue: true,
                temple: { select: { id: true, name: true, slug: true } },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
          ...args,
        }),
      () => this.prisma.eventRegistration.count({ where }),
    );
  }
}
