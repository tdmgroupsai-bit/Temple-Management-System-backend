import './load-env';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

/** API docs at /api/docs: on by default except in production, where SWAGGER_ENABLED=true turns them on. */
function swaggerEnabled(): boolean {
  if (process.env.SWAGGER_ENABLED) return process.env.SWAGGER_ENABLED === 'true';
  return process.env.NODE_ENV !== 'production';
}

const WEAK_SECRETS = new Set(['change-me', 'dev-access-secret', 'secret', 'changeme']);

/**
 * Settings that are fine on a developer's machine and dangerous on a live server. With
 * NODE_ENV=production the server refuses to start until each one is fixed, so a forgotten
 * setting is found at deploy time and not by an attacker.
 */
function assertSafeForProduction(): void {
  if (process.env.NODE_ENV !== 'production') return;
  const problems: string[] = [];
  const secret = process.env.JWT_ACCESS_SECRET ?? '';
  if (secret.length < 32 || WEAK_SECRETS.has(secret)) {
    problems.push('JWT_ACCESS_SECRET must be a random value of at least 32 characters');
  }
  if (process.env.OTP_DEV_MODE === 'true')
    problems.push('OTP_DEV_MODE must be false (it returns login codes in the response)');
  if (process.env.THROTTLE_DISABLED === 'true')
    problems.push('THROTTLE_DISABLED must not be set (it switches off all rate limits)');
  if (!process.env.CORS_ORIGINS?.trim())
    problems.push('CORS_ORIGINS must list the website address(es) allowed to call this API');
  if (!/^[0-9a-f]{64}$/i.test(process.env.PLATFORM_OWNER_LOGIN_KEY ?? ''))
    problems.push('PLATFORM_OWNER_LOGIN_KEY must be 64 hex characters (openssl rand -hex 32)');
  if (problems.length) {
    throw new Error(`Refusing to start in production:\n  - ${problems.join('\n  - ')}`);
  }
}

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  assertSafeForProduction();

  // Unset CORS_ORIGINS = reflect any origin (local development only; production requires the list).
  const corsOrigins = process.env.CORS_ORIGINS?.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    cors: {
      origin: corsOrigins && corsOrigins.length > 0 ? corsOrigins : true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      credentials: false,
    },
  });
  configureApp(app);

  if (swaggerEnabled()) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Jain Temple Management API')
      .setDescription('Phase 1: temples, staff, operations, campaigns, devotees')
      .setVersion('1.0')
      .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'access-token')
      .build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, swaggerConfig));
  }

  const port = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
  await app.listen(port);
  logger.log(`Application listening on port ${port}`);
  logger.log(swaggerEnabled() ? 'Swagger docs available at /api/docs' : 'Swagger docs are off');
}

void bootstrap();
