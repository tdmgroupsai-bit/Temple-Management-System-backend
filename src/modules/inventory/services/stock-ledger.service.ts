import { Injectable } from '@nestjs/common';
import { Prisma, StockMovementType } from '@prisma/client';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { isInbound, nextBalance } from '../stock-math';

export interface MovementInput {
  organizationId: string;
  templeId: string;
  itemId: string;
  type: StockMovementType;
  quantity: Prisma.Decimal;
  performedById: string;
  note?: string | null;
  purchaseId?: string | null;
}

export const MOVEMENT_SELECT = {
  id: true,
  templeId: true,
  itemId: true,
  type: true,
  quantity: true,
  balanceAfter: true,
  purchaseId: true,
  note: true,
  createdAt: true,
  item: { select: { id: true, name: true, unit: true } },
  performedBy: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.StockMovementSelect;

/**
 * The only writer of InventoryItem.currentQuantity (§8.1, §11.2). Each movement runs inside the
 * caller's transaction: one conditional UPDATE … RETURNING locks the item row, refuses outs that
 * would go negative (`currentQuantity >= qty`), and returns the new balance for the ledger row.
 */
@Injectable()
export class StockLedgerService {
  async apply(tx: Prisma.TransactionClient, input: MovementInput) {
    const qty = input.quantity.toString();
    const rows = isInbound(input.type)
      ? await tx.$queryRaw<{ currentQuantity: Prisma.Decimal }[]>`
          UPDATE inventory_items SET "currentQuantity" = "currentQuantity" + ${qty}::numeric, "updatedAt" = now()
          WHERE id = ${input.itemId} AND "templeId" = ${input.templeId}
          RETURNING "currentQuantity"`
      : await tx.$queryRaw<{ currentQuantity: Prisma.Decimal }[]>`
          UPDATE inventory_items SET "currentQuantity" = "currentQuantity" - ${qty}::numeric, "updatedAt" = now()
          WHERE id = ${input.itemId} AND "templeId" = ${input.templeId} AND "currentQuantity" >= ${qty}::numeric
          RETURNING "currentQuantity"`;

    if (rows.length === 0) {
      const item = await tx.inventoryItem.findFirst({ where: { id: input.itemId, templeId: input.templeId } });
      if (!item) throw AppException.notFound('Item not found');
      nextBalance(item.currentQuantity, input.type, input.quantity); // throws INSUFFICIENT_STOCK
      throw AppException.conflict(ErrorCode.INSUFFICIENT_STOCK, 'Not enough stock');
    }

    return tx.stockMovement.create({
      data: {
        organizationId: input.organizationId,
        templeId: input.templeId,
        itemId: input.itemId,
        type: input.type,
        quantity: input.quantity,
        balanceAfter: new Prisma.Decimal(rows[0].currentQuantity),
        purchaseId: input.purchaseId ?? null,
        note: input.note ?? null,
        performedById: input.performedById,
      },
      select: MOVEMENT_SELECT,
    });
  }
}
