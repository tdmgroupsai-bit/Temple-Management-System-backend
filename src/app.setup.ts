import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppException } from './common/errors/app.exception';
import { ErrorCode } from './common/errors/error-codes';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { DecimalSerializerInterceptor } from './common/interceptors/decimal-serializer.interceptor';
import { requestContextMiddleware } from './common/request-context';
import { flattenValidationErrors } from './common/utils/validation-errors';
import { StorageService } from './modules/files/storage/storage.service';

/** Global pipes, filters, interceptors and middleware. Shared by main.ts and the e2e tests. */
export function configureApp(app: NestExpressApplication): void {
  // "1" means one proxy in front, "true" means trust all, anything else is an address list.
  // (Passed as raw text, Express would read "1" as the address 0.0.0.1 and trust nothing, and
  // every visitor would then share one rate-limit bucket.)
  const trustProxy = process.env.TRUST_PROXY?.trim();
  if (trustProxy) {
    app.set('trust proxy', /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy === 'true' ? true : trustProxy);
  }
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
