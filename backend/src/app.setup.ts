import {
  HttpStatus,
  ValidationPipe,
  type INestApplication,
  type ValidationError,
} from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { Express } from 'express';
import helmet from 'helmet';
import { apiError } from './infrastructure/http/api-error.js';
import { ApiExceptionFilter } from './infrastructure/http/api-exception.filter.js';

export const API_PREFIX = 'api';

export interface SetupOptions {
  /** Origins allowed by CORS. Empty: no CORS headers (the SPA is served from the same domain). */
  readonly corsOrigins?: readonly string[];
}

/** One readable line per invalid field, e.g. "items.0.quantity: quantity must not be greater than 99". */
function flatten(errors: ValidationError[], parent = ''): string[] {
  return errors.flatMap((error) => {
    const path = parent ? `${parent}.${error.property}` : error.property;
    const own = Object.values(error.constraints ?? {}).map(
      (message) => `${path}: ${message}`,
    );
    return [...own, ...flatten(error.children ?? [], path)];
  });
}

/**
 * Settings shared by every entry point (local server, Lambda and tests),
 * so the app behaves the same wherever it runs.
 */
export function setupApp(
  app: INestApplication,
  options: SetupOptions = {},
): INestApplication {
  app.setGlobalPrefix(API_PREFIX);
  app.use(helmet());
  // Behind CloudFront and API Gateway: take the client IP from X-Forwarded-For (rate limiting).
  (app.getHttpAdapter().getInstance() as Express).set('trust proxy', true);
  if (options.corsOrigins && options.corsOrigins.length > 0) {
    app.enableCors({ origin: [...options.corsOrigins] });
  }

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors) =>
        apiError(
          HttpStatus.BAD_REQUEST,
          'VALIDATION_ERROR',
          'The request is not valid',
          flatten(errors),
        ),
    }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Card Checkout Store API')
      .setDescription(
        'Catalog, customers, card payments, payment webhooks and deliveries. Amounts in COP cents.',
      )
      .setVersion('1.0')
      .build(),
  );
  SwaggerModule.setup(`${API_PREFIX}/docs`, app, document);
  return app;
}
