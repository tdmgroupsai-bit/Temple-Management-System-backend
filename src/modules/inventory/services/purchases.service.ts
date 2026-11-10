import { Injectable } from '@nestjs/common';
import { FilePurpose, Prisma, StockMovementType } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser, TempleContext } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { toDateOnly } from '../../../common/utils/dates';
import { toDecimal, ZERO } from '../../../common/utils/money';
import { paginate } from '../../../common/utils/pagination';
import { dateOnlyRange } from '../../../common/utils/query';
import { AuditService } from '../../audit/services/audit.service';
import { FilesService } from '../../files/services/files.service';
import {
  CreatePurchaseDto,
  CreateVendorDto,
  ListPurchasesQueryDto,
  ListVendorsQueryDto,
  UpdateVendorDto,
} from '../dto/inventory.dto';
import { StockLedgerService } from './stock-ledger.service';

const PURCHASE_INCLUDE = {
  vendor: { select: { id: true, name: true } },
  billFile: { select: { id: true, url: true, mimeType: true } },
  createdBy: { select: { id: true, firstName: true, lastName: true } },
  items: { include: { item: { select: { id: true, name: true, unit: true } } } },
} satisfies Prisma.PurchaseInclude;

/** Vendors and purchases (§10.7). */
@Injectable()
export class PurchasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly ledger: StockLedgerService,
  ) {}

  // ---- vendors --------------------------------------------------------------

  listVendors(ctx: TempleContext, query: ListVendorsQueryDto) {
    const where: Prisma.VendorWhereInput = {
      templeId: ctx.temple.id,
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(query.q ? { name: { contains: query.q, mode: 'insensitive' } } : {}),
    };
    return paginate(
      query,
      (args) => this.prisma.vendor.findMany({ where, orderBy: { name: 'asc' }, ...args }),
      () => this.prisma.vendor.count({ where }),
    );
  }

  async getVendor(ctx: TempleContext, vendorId: string) {
    const vendor = await this.prisma.vendor.findFirst({ where: { id: vendorId, templeId: ctx.temple.id } });
    if (!vendor) throw AppException.notFound('Vendor not found');
    return vendor;
  }

  private async assertVendorNameFree(templeId: string, name: string, exceptId?: string) {
    const clash = await this.prisma.vendor.findFirst({
      where: { templeId, name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    });
    if (clash) throw AppException.conflict(ErrorCode.CONFLICT, 'A vendor with this name already exists');
  }

  async createVendor(actor: AuthenticatedUser, ctx: TempleContext, dto: CreateVendorDto) {
    await this.assertVendorNameFree(ctx.temple.id, dto.name);
    return this.prisma.$transaction(async (tx) => {
      const vendor = await tx.vendor.create({ data: { ...dto, templeId: ctx.temple.id } });
      await this.audit.log(
        {
          action: 'vendor.created',
          entityType: 'Vendor',
          entityId: vendor.id,
          after: vendor,
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      return vendor;
    });
  }

  async updateVendor(actor: AuthenticatedUser, ctx: TempleContext, vendorId: string, dto: UpdateVendorDto) {
    const before = await this.getVendor(ctx, vendorId);
    if (dto.name && dto.name !== before.name) await this.assertVendorNameFree(ctx.temple.id, dto.name, vendorId);
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.vendor.update({ where: { id: vendorId }, data: dto });
      await this.audit.log(
        {
          action: 'vendor.updated',
          entityType: 'Vendor',
          entityId: vendorId,
          before,
          after,
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      return after;
    });
  }

  // ---- purchases ------------------------------------------------------------

  listPurchases(ctx: TempleContext, query: ListPurchasesQueryDto) {
    const where: Prisma.PurchaseWhereInput = {
      templeId: ctx.temple.id,
      ...(query.vendorId ? { vendorId: query.vendorId } : {}),
      purchaseDate: dateOnlyRange(query.from, query.to),
    };
    return paginate(
      query,
      (args) =>
        this.prisma.purchase.findMany({
          where,
          include: PURCHASE_INCLUDE,
          orderBy: [{ purchaseDate: 'desc' }, { createdAt: 'desc' }],
          ...args,
        }),
      () => this.prisma.purchase.count({ where }),
    );
  }

  async getPurchase(ctx: TempleContext, purchaseId: string) {
    const purchase = await this.prisma.purchase.findFirst({
      where: { id: purchaseId, templeId: ctx.temple.id },
      include: {
        ...PURCHASE_INCLUDE,
        movements: { select: { id: true, itemId: true, quantity: true, balanceAfter: true } },
      },
    });
    if (!purchase) throw AppException.notFound('Purchase not found');
    return purchase;
  }

  /** One transaction: purchase + lines + an IN_PURCHASE movement per line. Amounts are computed here. */
  async createPurchase(actor: AuthenticatedUser, ctx: TempleContext, dto: CreatePurchaseDto) {
    const temple = ctx.temple;
    if (dto.vendorId) {
      const vendor = await this.prisma.vendor.findFirst({
        where: { id: dto.vendorId, templeId: temple.id, isActive: true },
      });
      if (!vendor)
        throw AppException.badRequest(ErrorCode.BAD_REQUEST, 'vendorId is not an active vendor of this temple');
    }
    if (dto.billFileId) {
      await this.files.assertUsable(dto.billFileId, temple.organizationId, [FilePurpose.PURCHASE_BILL], temple.id);
    }
    const itemIds = [...new Set(dto.items.map((l) => l.itemId))];
    const items = await this.prisma.inventoryItem.findMany({
      where: { id: { in: itemIds }, templeId: temple.id, isActive: true },
    });
    if (items.length !== itemIds.length) {
      throw AppException.badRequest(ErrorCode.BAD_REQUEST, 'Every line needs an active item of this temple');
    }

    const lines = dto.items.map((line) => {
      const quantity = toDecimal(line.quantity);
      const unitPrice = toDecimal(line.unitPrice);
      return { itemId: line.itemId, quantity, unitPrice, amount: quantity.times(unitPrice).toDecimalPlaces(2) };
    });
    const totalAmount = lines.reduce((sum, l) => sum.plus(l.amount), ZERO);

    return this.prisma.$transaction(async (tx) => {
      const purchase = await tx.purchase.create({
        data: {
          organizationId: temple.organizationId,
          templeId: temple.id,
          vendorId: dto.vendorId,
          purchaseDate: toDateOnly(dto.purchaseDate),
          billNumber: dto.billNumber,
          totalAmount,
          paymentMode: dto.paymentMode,
          billFileId: dto.billFileId,
          notes: dto.notes,
          createdById: actor.userId,
          items: { create: lines },
        },
      });
      for (const line of lines) {
        await this.ledger.apply(tx, {
          organizationId: temple.organizationId,
          templeId: temple.id,
          itemId: line.itemId,
          type: StockMovementType.IN_PURCHASE,
          quantity: line.quantity,
          purchaseId: purchase.id,
          note: dto.billNumber ? `Bill ${dto.billNumber}` : 'Purchase',
          performedById: actor.userId,
        });
      }
      const row = await tx.purchase.findUniqueOrThrow({ where: { id: purchase.id }, include: PURCHASE_INCLUDE });
      await this.audit.log(
        {
          action: 'purchase.created',
          entityType: 'Purchase',
          entityId: purchase.id,
          after: row,
          actor,
          templeId: temple.id,
        },
        tx,
      );
      return row;
    });
  }
}
