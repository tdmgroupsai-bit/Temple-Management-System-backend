import { HttpException, HttpStatus } from '@nestjs/common';
import { ErrorCode } from './error-codes';

/** An HTTP error with a machine-readable `code` (§12.2). */
export class AppException extends HttpException {
  constructor(
    status: HttpStatus,
    readonly code: ErrorCode,
    message: string | string[],
  ) {
    super({ statusCode: status, code, message }, status);
  }

  static badRequest(code: ErrorCode, message: string | string[]) {
    return new AppException(HttpStatus.BAD_REQUEST, code, message);
  }
  static unauthorized(code: ErrorCode, message: string) {
    return new AppException(HttpStatus.UNAUTHORIZED, code, message);
  }
  static forbidden(code: ErrorCode, message: string) {
    return new AppException(HttpStatus.FORBIDDEN, code, message);
  }
  static notFound(message = 'Not found') {
    return new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, message);
  }
  static conflict(code: ErrorCode, message: string) {
    return new AppException(HttpStatus.CONFLICT, code, message);
  }
  static tooMany(code: ErrorCode, message: string) {
    return new AppException(HttpStatus.TOO_MANY_REQUESTS, code, message);
  }
}
