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

const VERBOSE_ERRORS = process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test';

/** Errors raised while reading the request (body-parser, multer) carry a 4xx `status`. */
function isClientBodyError(exception: unknown): exception is Error & { status: number } {
  const status =
    (exception as { status?: unknown; statusCode?: unknown })?.status ??
    (exception as { statusCode?: unknown })?.statusCode;
  return exception instanceof Error && typeof status === 'number' && status >= 400 && status < 500;
}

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
    } else if (isClientBodyError(exception)) {
      // Thrown by the body parser (too large, malformed): the client's fault, not a server error.
      status = exception.status;
      message = status === HttpStatus.PAYLOAD_TOO_LARGE ? 'Request is too large' : 'Request body could not be read';
    } else if (exception instanceof Error) {
      this.logger.error(exception.message, exception.stack);
      // Internal error text (queries, column names) is shown only on a developer's machine.
      if (VERBOSE_ERRORS) message = exception.message;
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
