import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Request, Response } from 'express';
import { defaultCodeForStatus, ErrorCode } from '../errors/error-codes';

const STATUS_NAMES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  413: 'Payload Too Large',
  415: 'Unsupported Media Type',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
};

/** Error envelope: { statusCode, error, code, message, path, timestamp } (§12.2). */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';
    let code: string | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (body && typeof body === 'object') {
        const b = body as Record<string, unknown>;
        message = (b.message as string | string[]) ?? exception.message;
        code = typeof b.code === 'string' ? b.code : undefined;
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError && exception.code === 'P2025') {
      status = HttpStatus.NOT_FOUND;
      message = 'Not found';
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError && exception.code === 'P2002') {
      // Unique constraint: a duplicate name/slug/email that a service did not pre-check.
      status = HttpStatus.CONFLICT;
      const target = (exception.meta?.target as string[] | string | undefined) ?? [];
      message = `A record with this ${[target].flat().join(', ') || 'value'} already exists`;
    } else if (exception instanceof Error) {
      this.logger.error(exception.message, exception.stack);
      if (process.env.NODE_ENV !== 'production') message = exception.message;
    }

    response.status(status).json({
      statusCode: status,
      error: STATUS_NAMES[status] ?? (status >= 500 ? 'Internal Server Error' : 'Error'),
      code:
        code ?? (status === 400 && Array.isArray(message) ? ErrorCode.VALIDATION_FAILED : defaultCodeForStatus(status)),
      message,
      path: request.url,
      timestamp: new Date().toISOString(),
    });
  }
}
