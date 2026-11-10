import { CallHandler, ExecutionContext, Injectable, NestInterceptor, StreamableFile } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Observable, map } from 'rxjs';

/** Keys whose Decimal values are quantities (up to 3 decimals); every other Decimal is money (2 decimals). */
const QUANTITY_KEY = /quantity|reorderLevel|balanceAfter|weightGrams/i;

/** Keys stored as @db.Date: returned as "YYYY-MM-DD". */
const DATE_ONLY_KEYS = new Set([
  'date',
  'joinedOn',
  'fromDate',
  'toDate',
  'purchaseDate',
  'acquiredOn',
  'expenseDate',
  'startDate',
  'endDate',
  'dateOfBirth',
  'anniversaryDate',
  'bookingDate',
]);

/** Never sent to a client, whatever a service returns (defence in depth behind sanitizeUser). */
const SECRET_KEYS = new Set(['passwordHash', 'tokenVersion', 'codeHash', 'tokenHash', 'storageKey']);

/**
 * Prepares a response body: Prisma Decimals become strings (money "1100.00", quantities "12.5"),
 * date-only columns become "YYYY-MM-DD", and secret fields are dropped.
 */
export function serializeResponse(value: unknown, key?: string): unknown {
  if (value === null || value === undefined) return value;
  if (Prisma.Decimal.isDecimal(value)) {
    const d = value as Prisma.Decimal;
    return key && QUANTITY_KEY.test(key) ? d.toDecimalPlaces(3).toString() : d.toFixed(2);
  }
  if (value instanceof Date) {
    return key && DATE_ONLY_KEYS.has(key) ? value.toISOString().slice(0, 10) : value.toISOString();
  }
  if (Array.isArray(value)) return value.map((item) => serializeResponse(item, key));
  if (Buffer.isBuffer(value) || value instanceof StreamableFile) return value;
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEYS.has(k)) continue;
      out[k] = serializeResponse(v, k);
    }
    return out;
  }
  return value;
}

@Injectable()
export class DecimalSerializerInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(map((data) => (data instanceof StreamableFile ? data : serializeResponse(data))));
  }
}
