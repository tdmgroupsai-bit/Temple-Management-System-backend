import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Campaign,
  CampaignStatus,
  CampaignType,
  FilePurpose,
  FollowSource,
  PledgeStatus,
  Prisma,
  Temple,
} from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser, TempleContext } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { PermissionService } from '../../../common/permissions/permission.service';
import { addDays, fromDateOnly, toDateOnly, todayStr } from '../../../common/utils/dates';
import { toDecimal } from '../../../common/utils/money';
import { paginate, PaginationQueryDto } from '../../../common/utils/pagination';
import { uniqueSlug } from '../../../common/utils/slug';
import { displayName } from '../../../common/utils/user-summary';
import { AuditService } from '../../audit/services/audit.service';
import { ensureFollow } from '../../devotees/follow.util';
import { FilesService } from '../../files/services/files.service';
import { NotificationsService } from '../../notifications/services/notifications.service';
import { CampaignAction, nextCampaignStatus, POST_APPROVAL_EDITABLE } from '../campaign-state';
import {
  AddCampaignImageDto,
  ApproveCampaignDto,
  CampaignBodyDto,
  CampaignStatusActionDto,
  CreatePersonalCampaignDto,
  ListCampaignsQueryDto,
  RejectCampaignDto,
  UpdatePersonalCampaignDto,
  UpdateTempleCampaignDto,
} from '../dto/campaign.dto';
import { DonationCategoriesService } from './donation-categories.service';

const MAX_PENDING_PER_TEMPLE = 3;
const MAX_DURATION_DAYS = 365;

export const CAMPAIGN_LIST_INCLUDE = {
  category: { select: { id: true, name: true } },
  coverImage: { select: { id: true, url: true } },
  createdBy: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.CampaignInclude;

const CAMPAIGN_DETAIL_INCLUDE = {
  ...CAMPAIGN_LIST_INCLUDE,
  reviewedBy: { select: { id: true, firstName: true, lastName: true } },
  images: {
    orderBy: { sortOrder: 'asc' },
    select: { id: true, sortOrder: true, file: { select: { id: true, url: true } } },
  },
  statusHistory: {
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      fromStatus: true,
      toStatus: true,
      note: true,
      createdAt: true,
      changedBy: { select: { id: true, firstName: true, lastName: true } },
    },
  },
  _count: { select: { volunteers: { where: { status: 'APPROVED' } } } },
} satisfies Prisma.CampaignInclude;

type DetailRow = Prisma.CampaignGetPayload<{ include: typeof CAMPAIGN_DETAIL_INCLUDE }>;

function presentDetail(row: DetailRow) {
  const { _count, ...rest } = row;
  return { ...rest, volunteerCount: _count.volunteers };
}

/** Temple and personal campaigns (§10.11, §10.14, §11.4). */
@Injectable()
export class CampaignsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly categories: DonationCategoriesService,
    private readonly permissions: PermissionService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
  ) {}

  // ---- shared helpers -------------------------------------------------------

  shareUrl(orgSlug: string, templeSlug: string, campaignSlug: string): string {
    const base = (this.config.get<string>('PUBLIC_WEB_BASE_URL') || 'http://localhost:5173').replace(/\/$/, '');
    return `${base}/${orgSlug}/temples/${templeSlug}/campaigns/${campaignSlug}`;
  }

  private async getRow(where: Prisma.CampaignWhereInput) {
    const row = await this.prisma.campaign.findFirst({ where, include: CAMPAIGN_DETAIL_INCLUDE });
    if (!row) throw AppException.notFound('Campaign not found');
    return row;
  }

  /** §11.4 body rules. Dates are checked against the values the campaign will end up with. */
  private async validateBody(
    temple: Temple,
    dto: Partial<CampaignBodyDto> & { imageFileIds?: string[] },
    existing?: Campaign,
  ): Promise<void> {
    const today = todayStr();
    const start = dto.startDate ?? (existing ? fromDateOnly(existing.startDate) : undefined);
    const end = dto.endDate ?? (existing?.endDate ? fromDateOnly(existing.endDate) : undefined);
    const errors: string[] = [];
    if (dto.startDate !== undefined && dto.startDate < today) errors.push('startDate must be today or later');
    if (start && end) {
      if (end < start) errors.push('endDate must not be before startDate');
      if (end > addDays(start, MAX_DURATION_DAYS)) errors.push('endDate must be within 365 days of startDate');
    }
    if (errors.length) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, errors);
    if (dto.categoryId) await this.categories.assertUsable(temple.organizationId, temple.id, dto.categoryId);
    const fileIds = [...(dto.coverImageFileId ? [dto.coverImageFileId] : []), ...(dto.imageFileIds ?? [])];
    for (const fileId of fileIds) {
      await this.files.assertUsable(fileId, temple.organizationId, [FilePurpose.CAMPAIGN_IMAGE], temple.id);
    }
  }

  private toData(dto: Partial<CampaignBodyDto>): Prisma.CampaignUncheckedUpdateInput {
    return {
      title: dto.title,
      story: dto.story,
      occasion: dto.occasion,
      categoryId: dto.categoryId,
      goalAmount: dto.goalAmount !== undefined ? toDecimal(dto.goalAmount) : undefined,
      suggestedAmounts:
        dto.suggestedAmounts !== undefined ? (dto.suggestedAmounts as Prisma.InputJsonValue) : undefined,
      startDate: dto.startDate ? toDateOnly(dto.startDate) : undefined,
      endDate: dto.endDate ? toDateOnly(dto.endDate) : undefined,
      coverImageFileId: dto.coverImageFileId,
      allowAnonymous: dto.allowAnonymous,
      showDonorWall: dto.showDonorWall,
    };
  }

  private async replaceImages(tx: Prisma.TransactionClient, campaignId: string, fileIds: string[]) {
    await tx.campaignImage.deleteMany({ where: { campaignId } });
    if (fileIds.length) {
      await tx.campaignImage.createMany({
        data: fileIds.map((fileId, sortOrder) => ({ campaignId, fileId, sortOrder })),
      });
    }
  }

  private async slugFor(templeId: string, title: string) {
    return uniqueSlug(title, async (s) => !!(await this.prisma.campaign.findFirst({ where: { templeId, slug: s } })));
  }

  /** Moves a campaign through the state machine and writes the history row. */
  async transition(
    tx: Prisma.TransactionClient,
    campaign: Pick<Campaign, 'id' | 'type' | 'status' | 'startDate'>,
    action: CampaignAction,
    changedById: string | null,
    note?: string | null,
    extra: Prisma.CampaignUncheckedUpdateInput = {},
  ): Promise<CampaignStatus> {
    const to = nextCampaignStatus(campaign.type, campaign.status, action, fromDateOnly(campaign.startDate), todayStr());
    await tx.campaign.update({ where: { id: campaign.id }, data: { ...extra, status: to } });
    await tx.campaignStatusHistory.create({
      data: { campaignId: campaign.id, fromStatus: campaign.status, toStatus: to, note: note ?? null, changedById },
    });
    return to;
  }

  private async notifyCreator(
    templateKey: string,
    campaign: {
      id: string;
      title: string;
      organizationId: string;
      createdById: string;
      pledgedAmount?: Prisma.Decimal;
    },
    actor: AuthenticatedUser | null,
    data: Record<string, unknown> = {},
    tx?: Prisma.TransactionClient,
  ) {
    if (actor && actor.userId === campaign.createdById) return;
    await this.notifications.notifyUsers(
      templateKey,
      campaign.organizationId,
      [campaign.createdById],
      { title: campaign.title, ...data },
      tx,
    );
  }

  private async notifyReviewers(
    temple: Temple,
    campaign: { title: string },
    creatorName: string,
    tx?: Prisma.TransactionClient,
  ) {
    const reviewers = await this.permissions.usersWithPermission(temple.id, 'campaign.review');
    await this.notifications.notifyUsers(
      'campaign.request_submitted',
      temple.organizationId,
      reviewers,
      { creatorName, title: campaign.title, templeName: temple.name },
      tx,
    );
  }

  // ---- temple side ----------------------------------------------------------

  list(ctx: TempleContext, query: ListCampaignsQueryDto) {
    const where: Prisma.CampaignWhereInput = {
      templeId: ctx.temple.id,
      ...(query.type ? { type: query.type } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.occasion ? { occasion: query.occasion } : {}),
      ...(query.q ? { title: { contains: query.q, mode: 'insensitive' } } : {}),
    };
    return paginate(
      query,
      (args) =>
        this.prisma.campaign.findMany({
          where,
          include: CAMPAIGN_LIST_INCLUDE,
          orderBy: { createdAt: 'desc' },
          ...args,
        }),
      () => this.prisma.campaign.count({ where }),
    );
  }

  /** Personal campaigns waiting for review, oldest first. */
  requests(ctx: TempleContext, query: PaginationQueryDto) {
    const where: Prisma.CampaignWhereInput = {
      templeId: ctx.temple.id,
      type: CampaignType.PERSONAL,
      status: CampaignStatus.PENDING_APPROVAL,
    };
    return paginate(
      query,
      (args) =>
        this.prisma.campaign.findMany({
          where,
          include: CAMPAIGN_LIST_INCLUDE,
          orderBy: { createdAt: 'asc' },
          ...args,
        }),
      () => this.prisma.campaign.count({ where }),
    );
  }

  async get(ctx: TempleContext, campaignId: string) {
    return presentDetail(await this.getRow({ id: campaignId, templeId: ctx.temple.id }));
  }

  async createTemple(actor: AuthenticatedUser, ctx: TempleContext, dto: CampaignBodyDto) {
    const temple = ctx.temple;
    await this.validateBody(temple, dto);
    const slug = await this.slugFor(temple.id, dto.title);
    const id = await this.prisma.$transaction(async (tx) => {
      const campaign = await tx.campaign.create({
        data: {
          ...(this.toData(dto) as Prisma.CampaignUncheckedCreateInput),
          organizationId: temple.organizationId,
          templeId: temple.id,
          type: CampaignType.TEMPLE,
          title: dto.title,
          story: dto.story,
          startDate: toDateOnly(dto.startDate),
          slug,
          status: CampaignStatus.DRAFT,
          createdById: actor.userId,
        },
      });
      await tx.campaignStatusHistory.create({
        data: { campaignId: campaign.id, toStatus: CampaignStatus.DRAFT, changedById: actor.userId, note: 'Created' },
      });
      await this.audit.log(
        {
          action: 'campaign.created',
          entityType: 'Campaign',
          entityId: campaign.id,
          after: campaign,
          actor,
          templeId: temple.id,
        },
        tx,
      );
      return campaign.id;
    });
    return this.get(ctx, id);
  }

  /**
   * TEMPLE campaigns: campaign.manage, while not CLOSED/CANCELLED. PERSONAL campaigns: campaign.review,
   * only while PENDING_APPROVAL (the edit is audited with before/after, §11.4).
   */
  async updateFromTemple(
    actor: AuthenticatedUser,
    ctx: TempleContext,
    campaignId: string,
    dto: UpdatePersonalCampaignDto,
  ) {
    const before = await this.getRow({ id: campaignId, templeId: ctx.temple.id });
    const needed = before.type === CampaignType.TEMPLE ? 'campaign.manage' : 'campaign.review';
    if (!ctx.permissions.has(needed))
      throw AppException.forbidden(ErrorCode.PERMISSION_DENIED, `Missing permission: ${needed}`);
    const editable: CampaignStatus[] =
      before.type === CampaignType.TEMPLE
        ? [CampaignStatus.DRAFT, CampaignStatus.SCHEDULED, CampaignStatus.LIVE, CampaignStatus.PAUSED]
        : [CampaignStatus.PENDING_APPROVAL];
    if (!editable.includes(before.status)) {
      throw AppException.conflict(
        ErrorCode.INVALID_STATUS_TRANSITION,
        `This campaign cannot be edited while ${before.status}`,
      );
    }
    if (before.type === CampaignType.TEMPLE && dto.imageFileIds) {
      throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, ['Use the images endpoints for temple campaigns']);
    }
    await this.validateBody(ctx.temple, dto, before);
    await this.prisma.$transaction(async (tx) => {
      await tx.campaign.update({ where: { id: campaignId }, data: this.toData(dto) });
      if (dto.imageFileIds) await this.replaceImages(tx, campaignId, dto.imageFileIds);
      const after = await tx.campaign.findUniqueOrThrow({ where: { id: campaignId } });
      await this.audit.log(
        {
          action: 'campaign.updated',
          entityType: 'Campaign',
          entityId: campaignId,
          before,
          after,
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
    });
    return this.get(ctx, campaignId);
  }

  /** PUBLISH / PAUSE / RESUME / CLOSE (§11.4). */
  async changeStatus(actor: AuthenticatedUser, ctx: TempleContext, campaignId: string, dto: CampaignStatusActionDto) {
    const campaign = await this.getRow({ id: campaignId, templeId: ctx.temple.id });
    const canManage = campaign.type === CampaignType.TEMPLE && ctx.permissions.has('campaign.manage');
    const canReview = ctx.permissions.has('campaign.review');
    const allowed = dto.action === 'PUBLISH' ? ctx.permissions.has('campaign.manage') : canManage || canReview;
    if (!allowed) {
      throw AppException.forbidden(
        ErrorCode.PERMISSION_DENIED,
        campaign.type === CampaignType.TEMPLE
          ? 'Requires one of: campaign.manage, campaign.review'
          : 'Missing permission: campaign.review',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      const status = await this.transition(tx, campaign, dto.action, actor.userId, dto.note);
      await this.audit.log(
        {
          action: 'campaign.status_changed',
          entityType: 'Campaign',
          entityId: campaignId,
          before: { status: campaign.status },
          after: { status, action: dto.action, note: dto.note ?? null },
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      if (status === CampaignStatus.PAUSED) await this.notifyCreator('campaign.paused', campaign, actor, {}, tx);
      if (status === CampaignStatus.CLOSED) {
        await this.notifyCreator(
          'campaign.closed',
          campaign,
          actor,
          { pledgedAmount: campaign.pledgedAmount.toFixed(2) },
          tx,
        );
      }
      return status;
    });
    return this.get(ctx, campaignId);
  }

  async approve(actor: AuthenticatedUser, ctx: TempleContext, campaignId: string, dto: ApproveCampaignDto) {
    const campaign = await this.getRow({ id: campaignId, templeId: ctx.temple.id });
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: ctx.temple.organizationId } });
    await this.prisma.$transaction(async (tx) => {
      const status = await this.transition(tx, campaign, 'APPROVE', actor.userId, dto.note, {
        reviewedById: actor.userId,
        reviewedAt: new Date(),
        rejectionReason: null,
      });
      await this.audit.log(
        {
          action: 'campaign.approved',
          entityType: 'Campaign',
          entityId: campaignId,
          before: { status: campaign.status },
          after: { status, note: dto.note ?? null },
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      await this.notifyCreator(
        'campaign.approved',
        campaign,
        actor,
        { shareUrl: this.shareUrl(org.slug, ctx.temple.slug, campaign.slug) },
        tx,
      );
    });
    return this.get(ctx, campaignId);
  }

  async reject(actor: AuthenticatedUser, ctx: TempleContext, campaignId: string, dto: RejectCampaignDto) {
    const campaign = await this.getRow({ id: campaignId, templeId: ctx.temple.id });
    await this.prisma.$transaction(async (tx) => {
      const status = await this.transition(tx, campaign, 'REJECT', actor.userId, dto.reason, {
        reviewedById: actor.userId,
        reviewedAt: new Date(),
        rejectionReason: dto.reason,
      });
      await this.audit.log(
        {
          action: 'campaign.rejected',
          entityType: 'Campaign',
          entityId: campaignId,
          before: { status: campaign.status },
          after: { status, reason: dto.reason },
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      await this.notifyCreator('campaign.rejected', campaign, actor, { reason: dto.reason }, tx);
    });
    return this.get(ctx, campaignId);
  }

  async addImage(actor: AuthenticatedUser, ctx: TempleContext, campaignId: string, dto: AddCampaignImageDto) {
    await this.getRow({ id: campaignId, templeId: ctx.temple.id });
    await this.files.assertUsable(dto.fileId, ctx.temple.organizationId, [FilePurpose.CAMPAIGN_IMAGE], ctx.temple.id);
    return this.prisma.$transaction(async (tx) => {
      const image = await tx.campaignImage.create({
        data: { campaignId, fileId: dto.fileId, sortOrder: dto.sortOrder ?? 0 },
        select: { id: true, sortOrder: true, file: { select: { id: true, url: true } } },
      });
      await this.audit.log(
        {
          action: 'campaign.image_added',
          entityType: 'CampaignImage',
          entityId: image.id,
          after: image,
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      return image;
    });
  }

  async removeImage(actor: AuthenticatedUser, ctx: TempleContext, campaignId: string, imageId: string) {
    const image = await this.prisma.campaignImage.findFirst({
      where: { id: imageId, campaignId, campaign: { templeId: ctx.temple.id } },
    });
    if (!image) throw AppException.notFound('Image not found');
    await this.prisma.$transaction(async (tx) => {
      await tx.campaignImage.delete({ where: { id: imageId } });
      await this.audit.log(
        {
          action: 'campaign.image_removed',
          entityType: 'CampaignImage',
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

  /** Full pledge list with contact details (pledge.view). */
  async pledges(ctx: TempleContext, campaignId: string, query: PaginationQueryDto) {
    await this.getRow({ id: campaignId, templeId: ctx.temple.id });
    const where: Prisma.PledgeWhereInput = { campaignId };
    return paginate(
      query,
      (args) => this.prisma.pledge.findMany({ where, orderBy: { createdAt: 'desc' }, ...args }),
      () => this.prisma.pledge.count({ where }),
    );
  }

  // ---- devotee side (/me/campaigns) ----------------------------------------

  async createPersonal(actor: AuthenticatedUser, dto: CreatePersonalCampaignDto) {
    const temple = await this.prisma.temple.findFirst({
      where: { id: dto.templeId, organizationId: actor.organizationId! },
    });
    if (!temple) throw AppException.notFound('Temple not found');
    if (!temple.isPublished || !temple.isActive || !temple.allowPersonalCampaigns) {
      throw AppException.forbidden(
        ErrorCode.PERSONAL_CAMPAIGNS_DISABLED,
        'This temple does not accept personal campaigns',
      );
    }
    await this.assertPendingLimit(actor.userId, temple.id);
    await this.validateBody(temple, dto);
    const { templeId: _t, acceptTerms: _a, imageFileIds, ...body } = dto;
    const slug = await this.slugFor(temple.id, dto.title);
    const creator = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.userId } });

    const id = await this.prisma.$transaction(async (tx) => {
      const campaign = await tx.campaign.create({
        data: {
          ...(this.toData(body) as Prisma.CampaignUncheckedCreateInput),
          organizationId: temple.organizationId,
          templeId: temple.id,
          type: CampaignType.PERSONAL,
          title: dto.title,
          story: dto.story,
          startDate: toDateOnly(dto.startDate),
          slug,
          status: CampaignStatus.PENDING_APPROVAL,
          createdById: actor.userId,
        },
      });
      if (imageFileIds?.length) await this.replaceImages(tx, campaign.id, imageFileIds);
      await tx.campaignStatusHistory.create({
        data: {
          campaignId: campaign.id,
          toStatus: CampaignStatus.PENDING_APPROVAL,
          changedById: actor.userId,
          note: 'Submitted',
        },
      });
      await ensureFollow(tx, actor.userId, temple.id, FollowSource.CAMPAIGN);
      await this.audit.log(
        {
          action: 'campaign.created',
          entityType: 'Campaign',
          entityId: campaign.id,
          after: campaign,
          actor,
          templeId: temple.id,
        },
        tx,
      );
      await this.notifyReviewers(temple, campaign, displayName(creator), tx);
      return campaign.id;
    });
    return this.myGet(actor, id);
  }

  private async assertPendingLimit(userId: string, templeId: string) {
    const pending = await this.prisma.campaign.count({
      where: { createdById: userId, templeId, type: CampaignType.PERSONAL, status: CampaignStatus.PENDING_APPROVAL },
    });
    if (pending >= MAX_PENDING_PER_TEMPLE) {
      throw AppException.tooMany(
        ErrorCode.TOO_MANY_PENDING_REQUESTS,
        `You already have ${MAX_PENDING_PER_TEMPLE} campaign requests waiting at this temple`,
      );
    }
  }

  myList(actor: AuthenticatedUser, query: ListCampaignsQueryDto) {
    const where: Prisma.CampaignWhereInput = {
      createdById: actor.userId,
      type: CampaignType.PERSONAL,
      ...(query.status ? { status: query.status } : {}),
      ...(query.q ? { title: { contains: query.q, mode: 'insensitive' } } : {}),
    };
    return paginate(
      query,
      (args) =>
        this.prisma.campaign.findMany({
          where,
          include: { ...CAMPAIGN_LIST_INCLUDE, temple: { select: { id: true, name: true, slug: true } } },
          orderBy: { createdAt: 'desc' },
          ...args,
        }),
      () => this.prisma.campaign.count({ where }),
    );
  }

  /** My campaign: totals, history, pledges without phone/email ("Anonymous" when anonymous), approved volunteers. */
  async myGet(actor: AuthenticatedUser, campaignId: string) {
    const row = await this.getRow({ id: campaignId, createdById: actor.userId, type: CampaignType.PERSONAL });
    const [pledges, volunteers, temple] = await Promise.all([
      this.prisma.pledge.findMany({
        where: { campaignId, status: { not: PledgeStatus.CANCELLED } },
        orderBy: { createdAt: 'desc' },
        select: { id: true, name: true, isAnonymous: true, amount: true, message: true, status: true, createdAt: true },
      }),
      this.prisma.campaignVolunteer.findMany({
        where: { campaignId, status: 'APPROVED' },
        select: { volunteer: { select: { user: { select: { firstName: true, lastName: true } } } } },
      }),
      this.prisma.temple.findUniqueOrThrow({
        where: { id: row.templeId },
        select: { id: true, name: true, slug: true, organization: { select: { slug: true } } },
      }),
    ]);
    return {
      ...presentDetail(row),
      temple: { id: temple.id, name: temple.name, slug: temple.slug },
      shareUrl: this.shareUrl(temple.organization.slug, temple.slug, row.slug),
      pledges: pledges.map(({ name, isAnonymous, ...p }) => ({ ...p, name: isAnonymous ? 'Anonymous' : name })),
      volunteers: volunteers.map((v) => ({ name: displayName(v.volunteer.user) })),
    };
  }

  /**
   * Devotee edits (§11.4): anything while PENDING_APPROVAL or REJECTED (a REJECTED campaign goes
   * back to PENDING_APPROVAL); after approval only story, images and cover (400 FIELD_LOCKED).
   */
  async myUpdate(actor: AuthenticatedUser, campaignId: string, dto: UpdatePersonalCampaignDto) {
    const before = await this.getRow({ id: campaignId, createdById: actor.userId, type: CampaignType.PERSONAL });
    const approved: CampaignStatus[] = [CampaignStatus.SCHEDULED, CampaignStatus.LIVE, CampaignStatus.PAUSED];
    const open: CampaignStatus[] = [CampaignStatus.PENDING_APPROVAL, CampaignStatus.REJECTED];
    if (approved.includes(before.status)) {
      const locked = Object.keys(dto).filter(
        (k) => (dto as Record<string, unknown>)[k] !== undefined && !POST_APPROVAL_EDITABLE.has(k),
      );
      if (locked.length) {
        throw AppException.badRequest(
          ErrorCode.FIELD_LOCKED,
          `After approval only the story and images can change (locked: ${locked.join(', ')})`,
        );
      }
    } else if (!open.includes(before.status)) {
      throw AppException.conflict(
        ErrorCode.INVALID_STATUS_TRANSITION,
        `This campaign cannot be edited while ${before.status}`,
      );
    }
    const temple = await this.prisma.temple.findUniqueOrThrow({ where: { id: before.templeId } });
    const resubmit = before.status === CampaignStatus.REJECTED;
    if (resubmit) {
      if (!temple.isPublished || !temple.isActive || !temple.allowPersonalCampaigns) {
        throw AppException.forbidden(
          ErrorCode.PERSONAL_CAMPAIGNS_DISABLED,
          'This temple does not accept personal campaigns',
        );
      }
      await this.assertPendingLimit(actor.userId, temple.id);
    }
    await this.validateBody(temple, dto, before);
    const creator = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.userId } });

    await this.prisma.$transaction(async (tx) => {
      await tx.campaign.update({ where: { id: campaignId }, data: this.toData(dto) });
      if (dto.imageFileIds) await this.replaceImages(tx, campaignId, dto.imageFileIds);
      if (resubmit) {
        await this.transition(tx, before, 'RESUBMIT', actor.userId, 'Edited and resubmitted', {
          rejectionReason: null,
        });
        await this.notifyReviewers(temple, { title: dto.title ?? before.title }, displayName(creator), tx);
      }
      const after = await tx.campaign.findUniqueOrThrow({ where: { id: campaignId } });
      await this.audit.log(
        {
          action: 'campaign.updated',
          entityType: 'Campaign',
          entityId: campaignId,
          before,
          after,
          actor,
          templeId: temple.id,
        },
        tx,
      );
    });
    return this.myGet(actor, campaignId);
  }

  async myCancel(actor: AuthenticatedUser, campaignId: string) {
    const campaign = await this.getRow({ id: campaignId, createdById: actor.userId, type: CampaignType.PERSONAL });
    await this.prisma.$transaction(async (tx) => {
      const status = await this.transition(tx, campaign, 'CANCEL', actor.userId, 'Cancelled by the creator');
      await this.audit.log(
        {
          action: 'campaign.cancelled',
          entityType: 'Campaign',
          entityId: campaignId,
          before: { status: campaign.status },
          after: { status },
          actor,
          templeId: campaign.templeId,
        },
        tx,
      );
    });
    return this.myGet(actor, campaignId);
  }
}
