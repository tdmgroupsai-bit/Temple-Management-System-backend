import { ValidationError, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppException } from './common/errors/app.exception';
import { ErrorCode } from './common/errors/error-codes';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { DecimalSerializerInterceptor } from './common/interceptors/decimal-serializer.interceptor';
import { requestContextMiddleware } from './common/request-context';
import { StorageService } from './modules/files/storage/storage.service';

/** "superAdmin.email must be an email" style messages, nested properties included. */
export function flattenValidationErrors(errors: ValidationError[], parent = ''): string[] {
  return errors.flatMap((error) => {
    const path = parent ? `${parent}.${error.property}` : error.property;
    const own = Object.values(error.constraints ?? {}).map((message) =>
      parent ? message.replace(error.property, path) : message,
    );
    return [...own, ...flattenValidationErrors(error.children ?? [], path)];
  });
}

/** Global pipes, filters, interceptors and middleware. Shared by main.ts and the e2e tests. */
export function configureApp(app: NestExpressApplication): void {
  if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY);
  app.use(requestContextMiddleware);
  // JSON API: no CSP needed; images under /uploads must load on the website's own origin.
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      exceptionFactory: (errors) =>
        AppException.badRequest(ErrorCode.VALIDATION_FAILED, flattenValidationErrors(errors)),
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(new DecimalSerializerInterceptor());

  const storage = app.get(StorageService);
  if (storage.driver === 'local') {
    app.useStaticAssets(storage.publicDir, { prefix: '/uploads/', index: false });
  }
}
