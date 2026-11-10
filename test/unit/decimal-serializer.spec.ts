import { Prisma } from '@prisma/client';
import { serializeResponse } from '../../src/common/interceptors/decimal-serializer.interceptor';

const D = (v: string | number) => new Prisma.Decimal(v);

describe('serializeResponse (Decimal serializer)', () => {
  it('returns money as strings with exactly 2 decimals', () => {
    expect(serializeResponse({ amount: D(1100) })).toEqual({ amount: '1100.00' });
    expect(serializeResponse({ goalAmount: D('1100000.5') })).toEqual({ goalAmount: '1100000.50' });
    expect(serializeResponse({ pledgedAmount: D('0') })).toEqual({ pledgedAmount: '0.00' });
  });

  it('returns quantities with up to 3 decimals', () => {
    expect(serializeResponse({ currentQuantity: D('12.500') })).toEqual({ currentQuantity: '12.5' });
    expect(serializeResponse({ quantity: D('2.125') })).toEqual({ quantity: '2.125' });
    expect(serializeResponse({ reorderLevel: D(50) })).toEqual({ reorderLevel: '50' });
    expect(serializeResponse({ balanceAfter: D('0.0004') })).toEqual({ balanceAfter: '0' });
  });

  it('walks nested objects and arrays', () => {
    const out = serializeResponse({ items: [{ unitPrice: D(5), quantity: D(3), item: { reorderLevel: null } }] });
    expect(out).toEqual({ items: [{ unitPrice: '5.00', quantity: '3', item: { reorderLevel: null } }] });
  });

  it('formats date-only columns as YYYY-MM-DD and other dates as ISO', () => {
    const out = serializeResponse({
      bookingDate: new Date('2026-12-10T00:00:00.000Z'),
      createdAt: new Date('2026-11-10T09:30:00.000Z'),
    });
    expect(out).toEqual({ bookingDate: '2026-12-10', createdAt: '2026-11-10T09:30:00.000Z' });
  });

  it('drops secret fields wherever they appear', () => {
    const out = serializeResponse({
      user: { id: 'u1', passwordHash: 'x', tokenVersion: 2 },
      otp: { codeHash: 'y' },
      tokens: [{ tokenHash: 'z', id: 't1' }],
    });
    expect(out).toEqual({ user: { id: 'u1' }, otp: {}, tokens: [{ id: 't1' }] });
  });

  it('leaves plain values alone', () => {
    expect(serializeResponse(null)).toBeNull();
    expect(serializeResponse('x')).toBe('x');
    expect(serializeResponse({ n: 3, b: true })).toEqual({ n: 3, b: true });
  });
});
