import type { AppDependencies } from '../app.module.js';
import type { AppConfig } from './config.js';
import { HttpPaymentGateway } from './payment-gateway/http-payment-gateway.js';
import { ChecksumPaymentEventVerifier } from './payment-gateway/payment-event-verifier.js';
import { createDataSource } from './persistence/data-source.js';
import { createRepositories } from './persistence/typeorm-repositories.js';
import { TypeOrmUnitOfWork } from './persistence/typeorm-unit-of-work.js';
import { RandomIds, SystemClock } from './system.js';

/**
 * Builds the production adapters from the configuration: Postgres (TypeORM), the payment gateway
 * over HTTP, the webhook verifier, the real clock and random ids.
 */
export async function createProductionDependencies(
  config: AppConfig,
  poolSize: number,
): Promise<AppDependencies> {
  const dataSource = await createDataSource({
    url: config.databaseUrl,
    poolSize,
  }).initialize();

  return {
    repositories: createRepositories(dataSource.manager),
    unitOfWork: new TypeOrmUnitOfWork(dataSource),
    gateway: new HttpPaymentGateway(config.payment),
    verifier: new ChecksumPaymentEventVerifier({
      eventsSecret: config.payment.eventsSecret,
    }),
    clock: new SystemClock(),
    ids: new RandomIds(),
    pricing: config.pricing,
    adminApiKey: config.adminApiKey,
    statusCheckAfterMs: config.payment.statusCheckAfterMs,
  };
}
