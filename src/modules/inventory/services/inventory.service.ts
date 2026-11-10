import { Injectable } from '@nestjs/common';
import { Prisma, StockMovementType } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser, TempleContext } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { toDecimal } from '../../../common/utils/money';
import { paginate, PaginationQueryDto } from '../../../common/utils/pagination';
import { instantRange } from '../../../common/utils/query';
import { AuditService } from '../../audit/services/audit.service';
import {
  CreateCategoryDto,
  CreateItemDto,
  CreateMovementDto,
  ListCategoriesQueryDto,
  ListItemsQueryDto,
  ListMovementsQueryDto,
  UpdateCategoryDto,
  UpdateItemDto,
} from '../dto/inventory.dto';
import { isAdjustment, movementPermission } from '../stock-math';
import { MOVEMENT_SELECT, StockLedgerService } from './stock-ledger.service';

const ITEM_INCLUDE = { category: { select: { id: true, name: true } } } satisfies Prisma.InventoryItemInclude;

/** Inventory categories, items and the stock ledger (§10.7, §11.2). */
@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: StockLedgerService,
  ) {}

  /** Items at or below their reorder level (§11.2). */
  lowStockWhere(templeId: string): Prisma.InventoryItemWhereInput {
    return {
      templeId,
      isActive: true,
      reorderLevel: { not: null },
      currentQuantity: { lte: this.prisma.inventoryItem.fields.reorderLevel },
    };
  }

  // ---- categories -----------------------------------------------------------

  listCategories(ctx: TempleContext, query: ListCategoriesQueryDto) {
    const where: Prisma.InventoryCategoryWhereInput = {
      templeId: ctx.temple.id,
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
    };
    return paginate(
      query,
      (args) => this.prisma.inventoryCategory.findMany({ where, orderBy: { name: 'asc' }, ...args }),
      () => this.prisma.inventoryCategory.count({ where }),
    );
  }

  private async assertCategoryNameFree(templeId: string, name: string, exceptId?: string) {
    const clash = await this.prisma.inventoryCategory.findFirst({
      where: { templeId, name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    });
    if (clash) throw AppException.conflict(ErrorCode.CONFLICT, 'A category with this name already exists');
  }

  async createCategory(actor: AuthenticatedUser, ctx: TempleContext, dto: CreateCategoryDto) {
    await this.assertCategoryNameFree(ctx.temple.id, dto.name);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.inventoryCategory.create({ data: { templeId: ctx.temple.id, name: dto.name } });
      await this.audit.log(
        {
          action: 'inventory_category.created',
          entityType: 'InventoryCategory',
          entityId: row.id,
          after: row,
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      return row;
    });
  }

  async updateCategory(actor: AuthenticatedUser, ctx: TempleContext, id: string, dto: UpdateCategoryDto) {
    const before = await this.prisma.inventoryCategory.findFirst({ where: { id, templeId: ctx.temple.id } });
    if (!before) throw AppException.notFound('Category not found');
    if (dto.name && dto.name !== before.name) await this.assertCategoryNameFree(ctx.temple.id, dto.name, id);
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.inventoryCategory.update({ where: { id }, data: dto });
      await this.audit.log(
        {
          action: 'inventory_category.updated',
          entityType: 'InventoryCategory',
          entityId: id,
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

  // ---- items ----------------------------------------------------------------

  listItems(ctx: TempleContext, query: ListItemsQueryDto) {
    const where: Prisma.InventoryItemWhereInput = {
      ...(query.lowStock ? this.lowStockWhere(ctx.temple.id) : { templeId: ctx.temple.id }),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: 'insensitive' } },
              { sku: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    return paginate(
      query,
      (args) => this.prisma.inventoryItem.findMany({ where, include: ITEM_INCLUDE, orderBy: { name: 'asc' }, ...args }),
      () => this.prisma.inventoryItem.count({ where }),
    );
  }

  private async getItem(templeId: string, itemId: string) {
    const item = await this.prisma.inventoryItem.findFirst({ where: { id: itemId, templeId }, include: ITEM_INCLUDE });
    if (!item) throw AppException.notFound('Item not found');
    return item;
  }

  private async assertCategory(templeId: string, categoryId: string) {
    const category = await this.prisma.inventoryCategory.findFirst({
      where: { id: categoryId, templeId, isActive: true },
    });
    if (!category)
      throw AppException.badRequest(ErrorCode.BAD_REQUEST, 'categoryId is not an active category of this temple');
  }

  private async assertItemNameFree(templeId: string, name: string, exceptId?: string) {
    const clash = await this.prisma.inventoryItem.findFirst({
      where: { templeId, name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    });
    if (clash) throw AppException.conflict(ErrorCode.CONFLICT, 'An item with this name already exists');
  }

  /** `currentQuantity` is never writable; opening stock becomes an IN_ADJUSTMENT movement (§10.7). */
  async createItem(actor: AuthenticatedUser, ctx: TempleContext, dto: CreateItemDto) {
    const temple = ctx.temple;
    await this.assertCategory(temple.id, dto.categoryId);
    await this.assertItemNameFree(temple.id, dto.name);
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.inventoryItem.create({
        data: {
          organizationId: temple.organizationId,
          templeId: temple.id,
          categoryId: dto.categoryId,
          name: dto.name,
          sku: dto.sku,
          unit: dto.unit,
          reorderLevel: dto.reorderLevel !== undefined ? toDecimal(dto.reorderLevel) : undefined,
        },
      });
      if (dto.openingStock && dto.openingStock > 0) {
        await this.ledger.apply(tx, {
          organizationId: temple.organizationId,
          templeId: temple.id,
          itemId: item.id,
          type: StockMovementType.IN_ADJUSTMENT,
          quantity: toDecimal(dto.openingStock),
          note: 'Opening stock',
          performedById: actor.userId,
        });
      }
      const row = await tx.inventoryItem.findUniqueOrThrow({ where: { id: item.id }, include: ITEM_INCLUDE });
      await this.audit.log(
        {
          action: 'inventory_item.created',
          entityType: 'InventoryItem',
          entityId: item.id,
          after: row,
          actor,
          templeId: temple.id,
        },
        tx,
      );
      return row;
    });
  }

  async updateItem(actor: AuthenticatedUser, ctx: TempleContext, itemId: string, dto: UpdateItemDto) {
    const before = await this.getItem(ctx.temple.id, itemId);
    if (dto.categoryId) await this.assertCategory(ctx.temple.id, dto.categoryId);
    if (dto.name && dto.name !== before.name) await this.assertItemNameFree(ctx.temple.id, dto.name, itemId);
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.inventoryItem.update({
        where: { id: itemId },
        data: { ...dto, reorderLevel: dto.reorderLevel !== undefined ? toDecimal(dto.reorderLevel) : undefined },
        include: ITEM_INCLUDE,
      });
      await this.audit.log(
        {
          action: 'inventory_item.updated',
          entityType: 'InventoryItem',
          entityId: itemId,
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

  // ---- movements ------------------------------------------------------------

  async itemMovements(ctx: TempleContext, itemId: string, query: PaginationQueryDto) {
    await this.getItem(ctx.temple.id, itemId);
    const where: Prisma.StockMovementWhereInput = { templeId: ctx.temple.id, itemId };
    return paginate(
      query,
      (args) =>
        this.prisma.stockMovement.findMany({ where, select: MOVEMENT_SELECT, orderBy: { createdAt: 'desc' }, ...args }),
      () => this.prisma.stockMovement.count({ where }),
    );
  }

  listMovements(ctx: TempleContext, query: ListMovementsQueryDto) {
    const where: Prisma.StockMovementWhereInput = {
      templeId: ctx.temple.id,
      ...(query.type ? { type: query.type } : {}),
      ...(query.itemId ? { itemId: query.itemId } : {}),
      createdAt: instantRange(query.from, query.to),
    };
    return paginate(
      query,
      (args) =>
        this.prisma.stockMovement.findMany({ where, select: MOVEMENT_SELECT, orderBy: { createdAt: 'desc' }, ...args }),
      () => this.prisma.stockMovement.count({ where }),
    );
  }

  /** Records a movement; the permission depends on the type (§11.2). Append-only. */
  async createMovement(actor: AuthenticatedUser, ctx: TempleContext, dto: CreateMovementDto) {
    const temple = ctx.temple;
    const needed = movementPermission(dto.type);
    if (needed === 'not_allowed') {
      throw AppException.badRequest(
        ErrorCode.BAD_REQUEST,
        dto.type === StockMovementType.IN_PURCHASE
          ? 'IN_PURCHASE movements come from purchases (POST /purchases)'
          : 'IN_DONATION is reserved for Phase 2',
      );
    }
    if (!ctx.permissions.has(needed)) {
      throw AppException.forbidden(ErrorCode.PERMISSION_DENIED, `Missing permission: ${needed}`);
    }
    if (isAdjustment(dto.type) && !dto.note?.trim()) {
      throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, ['note is required for adjustments']);
    }
    const item = await this.getItem(temple.id, dto.itemId);
    if (!item.isActive) throw AppException.badRequest(ErrorCode.BAD_REQUEST, 'This item is inactive');

    return this.prisma.$transaction(async (tx) => {
      const movement = await this.ledger.apply(tx, {
        organizationId: temple.organizationId,
        templeId: temple.id,
        itemId: item.id,
        type: dto.type,
        quantity: toDecimal(dto.quantity),
        note: dto.note,
        performedById: actor.userId,
      });
      await this.audit.log(
        {
          action: 'stock.movement_recorded',
          entityType: 'StockMovement',
          entityId: movement.id,
          after: movement,
          actor,
          templeId: temple.id,
        },
        tx,
      );
      return movement;
    });
  }
}
