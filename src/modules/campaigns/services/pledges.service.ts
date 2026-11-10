import { Injectable } from '@nestjs/common';
import {
  Campaign,
  CampaignStatus,
  CampaignType,
  FollowSource,
  NotificationChannel,
  PledgeStatus,
  Prisma,
  UserRole,
} from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { advisoryXactLock } from '../../../common/utils/locks';
import { AuthenticatedUser, TempleContext } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { formatMoney, toDecimal } from '../../../common/utils/money';
import { paginate, PaginationQueryDto } from '../../../common/utils/pagination';
import { AuditService } from '../../audit/services/audit.service';
import { ensureFollow } from '../../devotees/follow.util';
import { NotificationsService } from '../../notifications/services/notifications.service';
import { CreatePledgeDto, UpdatePledgeStatusDto } from '../dto/campaign.dto';

const DUPLICATE_WINDOW_MS = 10 * 60_000;
const OPEN_STATUSES: PledgeStatus[] = [PledgeStatus.PLEDGED, PledgeStatus.REMINDED];

/**
 * Pledges ("Pledge support", no payment in Phase 1, §11.5). Campaign totals change only inside the
 * same transaction that inserts or cancels the pledge (§8.1).
 */
@Injectable()
export class PledgesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Public pledge on a LIVE campaign; `user` is set when the caller sent a valid token. */
  async create(campaign: Campaign, dto: CreatePledgeDto, user?: AuthenticatedUser | null) {
    if (campaign.status !== CampaignStatus.LIVE) {
      throw AppException.conflict(ErrorCode.CAMPAIGN_NOT_LIVE, 'This campaign is not accepting pledges right now');
    }
    if (dto.isAnonymous && !campaign.allowAnonymous) {
      throw AppException.badRequest(ErrorCode.BAD_REQUEST, 'This campaign does not accept anonymous pledges');
    }
    // A logged-in pledger of the same organisation is linked; anyone else pledges as a guest.
    const userId =
      user && user.role !== UserRole.PLATFORM_OWNER && user.organizationId === campaign.organizationId
        ? user.userId
        : null;
    const amount = toDecimal(dto.amount);

    const pledge = await this.prisma.$transaction(async (tx) => {
      // Serialises pledges from one phone to one campaign so the duplicate check below is reliable.
      await advisoryXactLock(tx, `${campaign.id}:${dto.phone}`);
      const recent = await tx.pledge.findFirst({
        where: {
          campaignId: campaign.id,
          phone: dto.phone,
          createdAt: { gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) },
        },
        select: { id: true },
      });
      if (recent)
        throw AppException.conflict(ErrorCode.DUPLICATE_PLEDGE, 'You pledged to this campaign a few minutes ago');

      const row = await tx.pledge.create({
        data: {
          organizationId: campaign.organizationId,
          templeId: campaign.templeId,
          campaignId: campaign.id,
          userId,
          name: dto.name,
          phone: dto.phone,
          email: dto.email,
          amount,
          message: dto.message,
          isAnonymous: dto.isAnonymous ?? false,
        },
      });
      const totals = await tx.campaign.update({
        where: { id: campaign.id },
        data: { pledgedAmount: { increment: amount }, pledgeCount: { increment: 1 } },
        select: { pledgedAmount: true, pledgeCount: true },
      });
      if (userId) await ensureFollow(tx, userId, campaign.templeId, FollowSource.CAMPAIGN);

      const data = { name: dto.name, amount: formatMoney(amount), campaignTitle: campaign.title };
      await this.notifications.notifyPhone('pledge.thank_you', campaign.organizationId, dto.phone, data, userId, tx);
      if (campaign.type === CampaignType.PERSONAL && campaign.createdById !== userId) {
        await this.notifications.enqueue(
          {
            templateKey: 'pledge.received',
            organizationId: campaign.organizationId,
            recipients: [{ userId: campaign.createdById, channel: NotificationChannel.IN_APP }],
            data: {
              donorName: dto.isAnonymous ? 'Anonymous' : dto.name,
              amount: formatMoney(amount),
              campaignTitle: campaign.title,
            },
          },
          tx,
        );
      }
      return { ...row, campaignTotals: totals };
    });
    return {
      id: pledge.id,
      amount: pledge.amount,
      status: pledge.status,
      isAnonymous: pledge.isAnonymous,
      createdAt: pledge.createdAt,
      campaign: {
        id: campaign.id,
        pledgedAmount: pledge.campaignTotals.pledgedAmount,
        pledgeCount: pledge.campaignTotals.pledgeCount,
      },
    };
  }

  /** Cancels an open pledge and takes it out of the campaign totals in one transaction. */
  private async cancelInTx(
    tx: Prisma.TransactionClient,
    pledge: { id: string; campaignId: string; amount: Prisma.Decimal },
  ) {
    const updated = await tx.pledge.updateMany({
      where: { id: pledge.id, status: { in: OPEN_STATUSES } },
      data: { status: PledgeStatus.CANCELLED },
    });
    if (updated.count !== 1)
      throw AppException.conflict(ErrorCode.INVALID_STATUS_TRANSITION, 'This pledge is no longer open');
    await tx.campaign.update({
      where: { id: pledge.campaignId },
      data: { pledgedAmount: { decrement: pledge.amount }, pledgeCount: { decrement: 1 } },
    });
  }

  /** Staff: mark REMINDED or CANCELLED (pledge.manage). */
  async updateStatus(actor: AuthenticatedUser, ctx: TempleContext, pledgeId: string, dto: UpdatePledgeStatusDto) {
    const pledge = await this.prisma.pledge.findFirst({ where: { id: pledgeId, templeId: ctx.temple.id } });
    if (!pledge) throw AppException.notFound('Pledge not found');
    if (!OPEN_STATUSES.includes(pledge.status)) {
      throw AppException.conflict(ErrorCode.INVALID_STATUS_TRANSITION, `This pledge is ${pledge.status}`);
    }
    return this.prisma.$transaction(async (tx) => {
      if (dto.status === 'CANCELLED') await this.cancelInTx(tx, pledge);
      else
        await tx.pledge.update({
          where: { id: pledgeId },
          data: { status: PledgeStatus.REMINDED, remindedAt: new Date() },
        });
      const after = await tx.pledge.findUniqueOrThrow({ where: { id: pledgeId } });
      await this.audit.log(
        {
          action: dto.status === 'CANCELLED' ? 'pledge.cancelled' : 'pledge.reminded',
          entityType: 'Pledge',
          entityId: pledgeId,
          before: { status: pledge.status },
          after: { status: after.status, note: dto.note ?? null },
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      return after;
    });
  }

  myList(actor: AuthenticatedUser, query: PaginationQueryDto) {
    const where: Prisma.PledgeWhereInput = { userId: actor.userId };
    return paginate(
      query,
      (args) =>
        this.prisma.pledge.findMany({
          where,
          include: {
            campaign: { select: { id: true, title: true, slug: true, status: true } },
            temple: { select: { id: true, name: true, slug: true } },
          },
          orderBy: { createdAt: 'desc' },
          ...args,
        }),
      () => this.prisma.pledge.count({ where }),
    );
  }

  async myCancel(actor: AuthenticatedUser, pledgeId: string) {
    const pledge = await this.prisma.pledge.findFirst({ where: { id: pledgeId, userId: actor.userId } });
    if (!pledge) throw AppException.notFound('Pledge not found');
    if (!OPEN_STATUSES.includes(pledge.status)) {
      throw AppException.conflict(ErrorCode.INVALID_STATUS_TRANSITION, `This pledge is ${pledge.status}`);
    }
    await this.prisma.$transaction(async (tx) => {
      await this.cancelInTx(tx, pledge);
      await this.audit.log(
        {
          action: 'pledge.cancelled',
          entityType: 'Pledge',
          entityId: pledgeId,
          before: { status: pledge.status },
          after: { status: PledgeStatus.CANCELLED },
          actor,
          templeId: pledge.templeId,
        },
        tx,
      );
    });
    return this.prisma.pledge.findUniqueOrThrow({ where: { id: pledgeId } });
  }
}
