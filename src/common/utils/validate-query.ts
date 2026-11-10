import { ClassConstructor, plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { flattenValidationErrors } from './validation-errors';
import { AppException } from '../errors/app.exception';
import { ErrorCode } from '../errors/error-codes';

/**
 * Validates a raw query object against a DTO class chosen at runtime (the global pipe cannot, because
 * the DTO depends on a route parameter). Same rules as the global pipe: whitelist + forbid unknown.
 */
export function validateQuery<T extends object>(cls: ClassConstructor<T>, raw: Record<string, unknown>): T {
  const instance = plainToInstance(cls, raw, { enableImplicitConversion: true });
  const errors = validateSync(instance, { whitelist: true, forbidNonWhitelisted: true });
  if (errors.length) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, flattenValidationErrors(errors));
  return instance;
}
