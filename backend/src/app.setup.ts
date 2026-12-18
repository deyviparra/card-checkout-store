import { INestApplication } from '@nestjs/common';
import helmet from 'helmet';

export const API_PREFIX = 'api';

/**
 * Settings shared by every entry point (local server, Lambda and tests),
 * so the app behaves the same wherever it runs.
 */
export function setupApp(app: INestApplication): INestApplication {
  app.setGlobalPrefix(API_PREFIX);
  app.use(helmet());
  return app;
}
