import { SSMClient } from '@aws-sdk/client-ssm';
import { configure as serverlessExpress } from '@codegenie/serverless-express';
import { NestFactory } from '@nestjs/core';
import type { Context, Handler } from 'aws-lambda';
import { AppModule } from './app.module.js';
import { setupApp } from './app.setup.js';
import { createProductionDependencies } from './infrastructure/composition.js';
import { loadConfig } from './infrastructure/config.js';
import { readSsmParameters } from './infrastructure/ssm-parameters.js';

let cachedHandler: Handler | undefined;

/**
 * Builds the Nest app once per Lambda container and reuses it on warm
 * invocations, so only the first request pays the start-up cost
 * (reading the secrets, connecting to Postgres, starting Nest).
 */
async function createHandler(): Promise<Handler> {
  // Secrets live in SSM Parameter Store (D-022); plain settings come from the Lambda environment.
  const path = process.env.SSM_PARAMETER_PATH;
  const secrets = path ? await readSsmParameters(new SSMClient({}), path) : {};
  const config = loadConfig({ ...process.env, ...secrets });

  // One request at a time per Lambda instance: one or two connections are enough (D-038).
  const deps = await createProductionDependencies(config, 2);
  const app = setupApp(await NestFactory.create(AppModule.forRoot(deps)), {
    corsOrigins: config.corsOrigins,
  });
  await app.init();
  return serverlessExpress({ app: app.getHttpAdapter().getInstance() });
}

export const handler: Handler = async (event: unknown, context: Context) => {
  cachedHandler ??= await createHandler();
  return cachedHandler(event, context, () => undefined);
};
