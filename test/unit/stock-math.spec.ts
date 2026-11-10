import { Prisma, StockMovementType as T } from '@prisma/client';
import { AppException } from '../../src/common/errors/app.exception';
import { isInbound, movementPermission, nextBalance } from '../../src/modules/inventory/stock-math';

const D = (v: string | number) => new Prisma.Decimal(v);

describe('stock movement maths (§11.2)', () => {
  it('adds inbound and subtracts outbound quantities', () => {
    expect(nextBalance(D('10.5'), T.IN_PURCHASE, D('2.25')).toString()).toBe('12.75');
    expect(nextBalance(D('10.5'), T.IN_ADJUSTMENT, D('0.001')).toString()).toBe('10.501');
    expect(nextBalance(D('10.5'), T.OUT_USAGE, D('10.5')).toString()).toBe('0');
    expect(nextBalance(D('100'), T.OUT_BHOJANSHALA, D('0.125')).toString()).toBe('99.875');
  });

  it('refuses to go negative with 409 INSUFFICIENT_STOCK', () => {
    expect.assertions(3);
    try {
      nextBalance(D('5'), T.OUT_DAMAGED, D('5.001'));
    } catch (e) {
      expect(e).toBeInstanceOf(AppException);
      expect((e as AppException).getStatus()).toBe(409);
      expect((e as AppException).code).toBe('INSUFFICIENT_STOCK');
    }
  });

  it('rejects non-positive quantities', () => {
    expect(() => nextBalance(D('5'), T.IN_ADJUSTMENT, D('0'))).toThrow(AppException);
  });

  it('knows the direction of every type', () => {
    expect([T.IN_PURCHASE, T.IN_DONATION, T.IN_ADJUSTMENT].every(isInbound)).toBe(true);
    expect([T.OUT_USAGE, T.OUT_BHOJANSHALA, T.OUT_DAMAGED, T.OUT_ADJUSTMENT].some(isInbound)).toBe(false);
  });

  it('maps movement types to permissions', () => {
    expect(movementPermission(T.OUT_USAGE)).toBe('stock.out');
    expect(movementPermission(T.OUT_DAMAGED)).toBe('stock.out');
    expect(movementPermission(T.IN_ADJUSTMENT)).toBe('stock.adjust');
    expect(movementPermission(T.OUT_ADJUSTMENT)).toBe('stock.adjust');
    expect(movementPermission(T.IN_PURCHASE)).toBe('not_allowed');
    expect(movementPermission(T.IN_DONATION)).toBe('not_allowed');
  });
});
