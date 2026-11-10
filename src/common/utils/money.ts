import { Prisma } from '@prisma/client';

type Numeric = Prisma.Decimal | number | string;

/** Money is returned as a string with exactly 2 decimals ("1100.00"). */
export function formatMoney(value: Numeric | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return new Prisma.Decimal(value).toFixed(2);
}

/** Quantities are returned as strings with up to 3 decimals ("12.5", "100"). */
export function formatQuantity(value: Numeric | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return new Prisma.Decimal(value).toDecimalPlaces(3).toString();
}

export function toDecimal(value: Numeric): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

export const ZERO = new Prisma.Decimal(0);
