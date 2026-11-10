import { Prisma, StockMovementType } from '@prisma/client';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { PermissionKey } from '../../common/permissions/permission-catalog';

const INBOUND = new Set<StockMovementType>([
  StockMovementType.IN_PURCHASE,
  StockMovementType.IN_DONATION,
  StockMovementType.IN_ADJUSTMENT,
]);

export function isInbound(type: StockMovementType): boolean {
  return INBOUND.has(type);
}

/** Balance after a movement; outs that would go negative → 409 INSUFFICIENT_STOCK (§11.2). */
export function nextBalance(
  current: Prisma.Decimal,
  type: StockMovementType,
  quantity: Prisma.Decimal,
): Prisma.Decimal {
  if (quantity.lte(0)) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, ['quantity must be positive']);
  const next = isInbound(type) ? current.plus(quantity) : current.minus(quantity);
  if (next.isNegative()) {
    throw AppException.conflict(
      ErrorCode.INSUFFICIENT_STOCK,
      `Only ${current.toDecimalPlaces(3).toString()} in stock; cannot take out ${quantity.toDecimalPlaces(3).toString()}`,
    );
  }
  return next;
}

/**
 * Who may record which movement through POST /inventory/movements (§11.2). IN_PURCHASE only comes
 * from purchases and IN_DONATION is reserved for Phase 2, so both are refused here.
 */
export function movementPermission(type: StockMovementType): PermissionKey | 'not_allowed' {
  switch (type) {
    case StockMovementType.OUT_USAGE:
    case StockMovementType.OUT_BHOJANSHALA:
    case StockMovementType.OUT_DAMAGED:
      return 'stock.out';
    case StockMovementType.IN_ADJUSTMENT:
    case StockMovementType.OUT_ADJUSTMENT:
      return 'stock.adjust';
    default:
      return 'not_allowed';
  }
}

export function isAdjustment(type: StockMovementType): boolean {
  return type === StockMovementType.IN_ADJUSTMENT || type === StockMovementType.OUT_ADJUSTMENT;
}
