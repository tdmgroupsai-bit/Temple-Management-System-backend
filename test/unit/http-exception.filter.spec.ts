import { ArgumentsHost, ConflictException } from '@nestjs/common';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';

function host(url = '/x') {
  const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const ctx = {
    switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({ url }) }),
  } as unknown as ArgumentsHost;
  return { ctx, response };
}

describe('HttpExceptionFilter', () => {
  it('returns the standard error envelope', () => {
    const { ctx, response } = host('/temples');
    new HttpExceptionFilter().catch(new ConflictException('Taken'), ctx);
    expect(response.status).toHaveBeenCalledWith(409);
    const body = response.json.mock.calls[0][0];
    expect(body).toMatchObject({ statusCode: 409, error: 'Conflict', message: 'Taken', path: '/temples' });
    expect(typeof body.timestamp).toBe('string');
  });
});
