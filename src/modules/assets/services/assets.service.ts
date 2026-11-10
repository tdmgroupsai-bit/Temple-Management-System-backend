import { Injectable } from '@nestjs/common';
import { AssetStatus, FilePurpose, Prisma, VerificationResult } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser, TempleContext } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { toDateOnly } from '../../../common/utils/dates';
import { toDecimal } from '../../../common/utils/money';
import { paginate, PaginationQueryDto } from '../../../common/utils/pagination';
import { AuditService } from '../../audit/services/audit.service';
import { FilesService } from '../../files/services/files.service';
import {
  AddAssetPhotoDto,
  CreateAssetDto,
  CreateVerificationDto,
  ListAssetsQueryDto,
  UpdateAssetDto,
} from '../dto/asset.dto';

const ASSET_INCLUDE = {
  custodian: { select: { id: true, user: { select: { id: true, firstName: true, lastName: true } } } },
  photos: { select: { id: true, createdAt: true, file: { select: { id: true, url: true } } } },
  verifications: {
    orderBy: { verifiedAt: 'desc' },
    take: 1,
    select: { id: true, result: true, note: true, verifiedAt: true },
  },
} satisfies Prisma.AssetInclude;

type AssetRow = Prisma.AssetGetPayload<{ include: typeof ASSET_INCLUDE }>;

/** Status an asset moves to after a verification (§10.8). */
export function statusAfterVerification(current: AssetStatus, result: VerificationResult): AssetStatus {
  if (result === VerificationResult.MISSING) return AssetStatus.MISSING;
  if (result === VerificationResult.DAMAGED) return AssetStatus.UNDER_REPAIR;
  return current;
}

/** Asset register (§10.8). */
@Injectable()
export class AssetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
  ) {}

  /** `estimatedValue` only with asset.manage or report.view. */
  private present(row: AssetRow, ctx: TempleContext) {
    const { verifications, ...rest } = row;
    const out = { ...rest, lastVerification: verifications[0] ?? null };
    if (ctx.permissions.has('asset.manage') || ctx.permissions.has('report.view')) return out;
    const { estimatedValue: _hidden, ...withoutValue } = out;
    return withoutValue;
  }

  private async getRow(templeId: string, assetId: string) {
    const row = await this.prisma.asset.findFirst({ where: { id: assetId, templeId }, include: ASSET_INCLUDE });
    if (!row) throw AppException.notFound('Asset not found');
    return row;
  }

  private async assertCustodian(templeId: string, memberId?: string) {
    if (!memberId) return;
    const member = await this.prisma.templeMember.findFirst({ where: { id: memberId, templeId, isActive: true } });
    if (!member)
      throw AppException.badRequest(ErrorCode.BAD_REQUEST, 'custodianMemberId is not an active member of this temple');
  }

  /** Next "AST-0001" style code for the temple. */
  private async nextAssetCode(tx: Prisma.TransactionClient, templeId: string): Promise<string> {
    const rows = await tx.asset.findMany({
      where: { templeId, assetCode: { startsWith: 'AST-' } },
      select: { assetCode: true },
    });
    const max = rows.reduce((m, r) => Math.max(m, Number(/^AST-(\d+)$/.exec(r.assetCode)?.[1] ?? 0)), 0);
    return `AST-${String(max + 1).padStart(4, '0')}`;
  }

  private fields(dto: UpdateAssetDto) {
    return {
      name: dto.name,
      category: dto.category,
      description: dto.description,
      weightGrams: dto.weightGrams !== undefined ? toDecimal(dto.weightGrams) : undefined,
      estimatedValue: dto.estimatedValue !== undefined ? toDecimal(dto.estimatedValue) : undefined,
      acquiredOn: dto.acquiredOn ? toDateOnly(dto.acquiredOn) : undefined,
      acquiredFrom: dto.acquiredFrom,
      custodianMemberId: dto.custodianMemberId,
      location: dto.location,
      status: dto.status,
    };
  }

  list(ctx: TempleContext, query: ListAssetsQueryDto) {
    const where: Prisma.AssetWhereInput = {
      templeId: ctx.temple.id,
      ...(query.category ? { category: query.category } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.custodianMemberId ? { custodianMemberId: query.custodianMemberId } : {}),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: 'insensitive' } },
              { assetCode: { contains: query.q, mode: 'insensitive' } },
              { location: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    return paginate(
      query,
      (args) => this.prisma.asset.findMany({ where, include: ASSET_INCLUDE, orderBy: { assetCode: 'asc' }, ...args }),
      () => this.prisma.asset.count({ where }),
      (row) => this.present(row, ctx),
    );
  }

  async get(ctx: TempleContext, assetId: string) {
    return this.present(await this.getRow(ctx.temple.id, assetId), ctx);
  }

  async create(actor: AuthenticatedUser, ctx: TempleContext, dto: CreateAssetDto) {
    const temple = ctx.temple;
    await this.assertCustodian(temple.id, dto.custodianMemberId);
    return this.prisma.$transaction(async (tx) => {
      const assetCode = dto.assetCode ?? (await this.nextAssetCode(tx, temple.id));
      if (await tx.asset.findFirst({ where: { templeId: temple.id, assetCode } })) {
        throw AppException.conflict(ErrorCode.CONFLICT, `Asset code ${assetCode} is already used`);
      }
      const created = await tx.asset.create({
        data: {
          ...this.fields(dto),
          name: dto.name,
          category: dto.category,
          organizationId: temple.organizationId,
          templeId: temple.id,
          assetCode,
        },
        include: ASSET_INCLUDE,
      });
      await this.audit.log(
        {
          action: 'asset.created',
          entityType: 'Asset',
          entityId: created.id,
          after: created,
          actor,
          templeId: temple.id,
        },
        tx,
      );
      return this.present(created, ctx);
    });
  }

  async update(actor: AuthenticatedUser, ctx: TempleContext, assetId: string, dto: UpdateAssetDto) {
    const before = await this.getRow(ctx.temple.id, assetId);
    await this.assertCustodian(ctx.temple.id, dto.custodianMemberId);
    if (dto.assetCode && dto.assetCode !== before.assetCode) {
      const clash = await this.prisma.asset.findFirst({ where: { templeId: ctx.temple.id, assetCode: dto.assetCode } });
      if (clash) throw AppException.conflict(ErrorCode.CONFLICT, `Asset code ${dto.assetCode} is already used`);
    }
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.asset.update({
        where: { id: assetId },
        data: { ...this.fields(dto), assetCode: dto.assetCode, isActive: dto.isActive },
        include: ASSET_INCLUDE,
      });
      await this.audit.log(
        {
          action: 'asset.updated',
          entityType: 'Asset',
          entityId: assetId,
          before,
          after,
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      return this.present(after, ctx);
    });
  }

  async addPhoto(actor: AuthenticatedUser, ctx: TempleContext, assetId: string, dto: AddAssetPhotoDto) {
    await this.getRow(ctx.temple.id, assetId);
    await this.files.assertUsable(dto.fileId, ctx.temple.organizationId, [FilePurpose.ASSET_PHOTO], ctx.temple.id);
    return this.prisma.$transaction(async (tx) => {
      const photo = await tx.assetPhoto.create({
        data: { assetId, fileId: dto.fileId },
        select: { id: true, assetId: true, createdAt: true, file: { select: { id: true, url: true } } },
      });
      await this.audit.log(
        {
          action: 'asset.photo_added',
          entityType: 'AssetPhoto',
          entityId: photo.id,
          after: photo,
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      return photo;
    });
  }

  async removePhoto(actor: AuthenticatedUser, ctx: TempleContext, assetId: string, photoId: string) {
    const photo = await this.prisma.assetPhoto.findFirst({
      where: { id: photoId, assetId, asset: { templeId: ctx.temple.id } },
    });
    if (!photo) throw AppException.notFound('Photo not found');
    await this.prisma.$transaction(async (tx) => {
      await tx.assetPhoto.delete({ where: { id: photoId } });
      await this.audit.log(
        {
          action: 'asset.photo_removed',
          entityType: 'AssetPhoto',
          entityId: photoId,
          before: photo,
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
    });
    return { deleted: true };
  }

  /** MISSING → asset MISSING; DAMAGED → UNDER_REPAIR (§10.8). */
  async verify(actor: AuthenticatedUser, ctx: TempleContext, assetId: string, dto: CreateVerificationDto) {
    const asset = await this.getRow(ctx.temple.id, assetId);
    const status = statusAfterVerification(asset.status, dto.result);
    return this.prisma.$transaction(async (tx) => {
      const verification = await tx.assetVerification.create({
        data: { assetId, result: dto.result, note: dto.note, verifiedById: actor.userId },
      });
      if (status !== asset.status) await tx.asset.update({ where: { id: assetId }, data: { status } });
      await this.audit.log(
        {
          action: 'asset.verified',
          entityType: 'Asset',
          entityId: assetId,
          before: { status: asset.status },
          after: { status, result: dto.result, note: dto.note ?? null },
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      return { ...verification, assetStatus: status };
    });
  }

  async verifications(ctx: TempleContext, assetId: string, query: PaginationQueryDto) {
    await this.getRow(ctx.temple.id, assetId);
    const where: Prisma.AssetVerificationWhereInput = { assetId };
    return paginate(
      query,
      (args) =>
        this.prisma.assetVerification.findMany({
          where,
          include: { verifiedBy: { select: { id: true, firstName: true, lastName: true } } },
          orderBy: { verifiedAt: 'desc' },
          ...args,
        }),
      () => this.prisma.assetVerification.count({ where }),
    );
  }
}
