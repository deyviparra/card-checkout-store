import { configure as serverlessExpress } from '@codegenie/serverless-express';
import { NestFactory } from '@nestjs/core';
import type { Context, Handler } from 'aws-lambda';
import { AppModule } from './app.module.js';
import { setupApp } from './app.setup.js';

let cachedHandler: Handler | undefined;

/**
 * Builds the Nest app once per Lambda container and reuses it on warm
 * invocations, so only the first request pays the start-up cost.
 */
async function createHandler(): Promise<Handler> {
  const app = setupApp(await NestFactory.create(AppModule));
  await app.init();
  return serverlessExpress({ app: app.getHttpAdapter().getInstance() });
}

export const handler: Handler = async (event: unknown, context: Context) => {
  cachedHandler ??= await createHandler();
  return cachedHandler(event, context, () => undefined);
};
