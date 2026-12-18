import { createHash } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule, type AppDependencies } from '../../src/app.module.js';
import { setupApp } from '../../src/app.setup.js';
import { ChecksumPaymentEventVerifier } from '../../src/infrastructure/payment-gateway/payment-event-verifier.js';
import { SEED_PRODUCTS } from '../../src/infrastructure/persistence/seed.js';
import { RandomIds } from '../../src/infrastructure/system.js';
import { fakeGateway, pricing } from './fixtures.js';
import { FixedClock, InMemoryStore, InMemoryUnitOfWork } from './in-memory.js';

export const EVENTS_SECRET = 'test_events_secret';
export const ADMIN_KEY = 'test-admin-key';

/** The real Nest app (same setup as production) over in-memory adapters and a fake gateway. */
export async function createTestApp(gateway = fakeGateway(), policy = pricing) {
  const store = new InMemoryStore();
  const clock = new FixedClock();
  for (const product of SEED_PRODUCTS) store.addProduct(product);

  const deps: AppDependencies = {
    repositories: store,
    unitOfWork: new InMemoryUnitOfWork(store),
    gateway,
    verifier: new ChecksumPaymentEventVerifier({ eventsSecret: EVENTS_SECRET }),
    clock,
    ids: new RandomIds(),
    pricing: policy,
    adminApiKey: ADMIN_KEY,
  };
  const app = await startApp(deps);
  return { app, store, gateway, clock };
}

export async function startApp(
  deps: AppDependencies,
): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(deps)],
  }).compile();
  const app = setupApp(moduleRef.createNestApplication({ logger: false }));
  await app.init();
  return app;
}

/** A `transaction.updated` event signed like the gateway does (see payment-event-verifier.ts). */
export function signedPaymentEvent(transaction: {
  id: string;
  reference: string;
  status: string;
  amount_in_cents: number;
}) {
  const timestamp = 1_766_052_000;
  const checksum = createHash('sha256')
    .update(
      `${transaction.id}${transaction.status}${transaction.amount_in_cents}${timestamp}${EVENTS_SECRET}`,
    )
    .digest('hex');
  return {
    event: 'transaction.updated',
    data: { transaction: { ...transaction, status_message: null } },
    signature: {
      properties: [
        'transaction.id',
        'transaction.status',
        'transaction.amount_in_cents',
      ],
      checksum,
    },
    timestamp,
    sent_at: '2026-12-18T10:01:00.000Z',
  };
}
