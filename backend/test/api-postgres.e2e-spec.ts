import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { ChecksumPaymentEventVerifier } from '../src/infrastructure/payment-gateway/payment-event-verifier.js';
import {
  SEED_PRODUCTS,
  seedProducts,
} from '../src/infrastructure/persistence/seed.js';
import { createRepositories } from '../src/infrastructure/persistence/typeorm-repositories.js';
import { TypeOrmUnitOfWork } from '../src/infrastructure/persistence/typeorm-unit-of-work.js';
import { RandomIds, SystemClock } from '../src/infrastructure/system.js';
import { ADMIN_KEY, EVENTS_SECRET, startApp } from './support/app.js';
import { fakeGateway, pricing } from './support/fixtures.js';
import {
  createTestDataSource,
  describeWithPostgres,
} from './support/postgres.js';

const kettle = SEED_PRODUCTS[4];

/** The HTTP API over the real Postgres adapters; only the payment gateway is fake. */
describeWithPostgres('HTTP API on Postgres', () => {
  let dataSource: DataSource;
  let app: INestApplication;

  beforeAll(async () => {
    dataSource = await createTestDataSource('test_api');
    await seedProducts(dataSource);
    app = await startApp({
      repositories: createRepositories(dataSource.manager),
      unitOfWork: new TypeOrmUnitOfWork(dataSource),
      gateway: fakeGateway(),
      verifier: new ChecksumPaymentEventVerifier({
        eventsSecret: EVENTS_SECRET,
      }),
      clock: new SystemClock(),
      ids: new RandomIds(),
      pricing,
      adminApiKey: ADMIN_KEY,
    });
  });

  afterAll(async () => {
    await app.close();
    await dataSource.destroy();
  });

  it('charges once when the same Idempotency-Key arrives twice at the same moment', async () => {
    const http = request(app.getHttpServer());
    const customer = await http
      .post('/api/customers')
      .send({
        email: 'race@mail.com',
        fullName: 'Ana Gómez',
        phone: '3001234567',
      })
      .expect(201);
    const key = randomUUID();
    const body = {
      customerId: customer.body.id,
      items: [{ productId: kettle.id, quantity: 1 }],
      delivery: {
        recipientName: 'Ana Gómez',
        phone: '3001234567',
        addressLine: 'Calle 10 # 20-30',
        city: 'Medellín',
        region: 'Antioquia',
      },
      payment: {
        cardToken: 'tok_test_123',
        installments: 1,
        acceptanceToken: 'acceptance',
        personalDataAuthToken: 'personal-data',
        card: { brand: 'VISA', lastFour: '4242' },
      },
    };

    const responses = await Promise.all(
      [1, 2, 3].map(() =>
        http.post('/api/transactions').set('Idempotency-Key', key).send(body),
      ),
    );

    const statuses = responses
      .map((response) => response.status)
      .sort((a, b) => a - b);
    expect(statuses[0]).toBe(200);
    expect(statuses).toContain(201);
    expect(new Set(responses.map((response) => response.body.id)).size).toBe(1);

    const [{ count }] = await dataSource.query<{ count: string }[]>(
      'SELECT count(*) FROM transactions',
    );
    expect(Number(count)).toBe(1);
    const [{ stock }] = await dataSource.query<{ stock: number }[]>(
      'SELECT stock FROM products WHERE id = $1',
      [kettle.id],
    );
    expect(stock).toBe(kettle.stock - 1);
  });
});
