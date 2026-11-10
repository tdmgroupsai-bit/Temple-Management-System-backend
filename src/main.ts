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

async function bootstrap() {
  const logger = new Logger('Bootstrap');

  // Unset CORS_ORIGINS = reflect any origin (local development); set a comma-separated list in production.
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
