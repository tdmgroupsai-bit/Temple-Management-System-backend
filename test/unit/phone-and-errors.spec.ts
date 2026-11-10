import { ArgumentsHost, BadRequestException, NotFoundException } from '@nestjs/common';
import { AppException } from '../../src/common/errors/app.exception';
import { ErrorCode } from '../../src/common/errors/error-codes';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { normalizePhone } from '../../src/common/utils/phone';
import { haversineMetres } from '../../src/common/utils/geo';

describe('normalizePhone', () => {
  it.each([
    ['9876543210', '+919876543210'],
    ['09876543210', '+919876543210'],
    ['919876543210', '+919876543210'],
    ['+91 98765 43210', '+919876543210'],
    ['+1 (415) 555-0100', '+14155550100'],
  ])('%s → %s', (input, expected) => expect(normalizePhone(input)).toBe(expected));

  it('leaves unparseable input for validation to reject', () => {
    expect(normalizePhone('12345')).toBe('12345');
  });
});

describe('haversineMetres', () => {
  it('is zero for the same point and ~111 km per degree of latitude', () => {
    expect(haversineMetres(22.7, 75.8, 22.7, 75.8)).toBe(0);
    expect(Math.round(haversineMetres(22, 75, 23, 75) / 1000)).toBe(111);
  });
});

describe('error envelope code', () => {
  function run(exception: unknown) {
    const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const ctx = {
      switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({ url: '/x' }) }),
    } as unknown as ArgumentsHost;
    new HttpExceptionFilter().catch(exception, ctx);
    return response.json.mock.calls[0][0];
  }

  it('uses the AppException code', () => {
    const body = run(AppException.conflict(ErrorCode.HALL_SLOT_TAKEN, 'Taken'));
    expect(body).toMatchObject({ statusCode: 409, error: 'Conflict', code: 'HALL_SLOT_TAKEN', message: 'Taken' });
  });

  it('marks array messages on 400 as VALIDATION_FAILED', () => {
    expect(run(new BadRequestException(['name must be a string'])).code).toBe('VALIDATION_FAILED');
  });

  it('falls back to a code per status', () => {
    expect(run(new NotFoundException()).code).toBe('NOT_FOUND');
    expect(run(new Error('boom'))).toMatchObject({ statusCode: 500, code: 'INTERNAL_ERROR' });
  });
});
