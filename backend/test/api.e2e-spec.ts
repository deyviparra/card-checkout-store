import { randomUUID } from 'node:crypto';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { err, ok } from '../src/domain/shared/result.js';
import { SEED_PRODUCTS } from '../src/infrastructure/persistence/seed.js';
import { ADMIN_KEY, createTestApp, signedPaymentEvent } from './support/app.js';
import { fakeGateway, pricing } from './support/fixtures.js';
import type { FixedClock, InMemoryStore } from './support/in-memory.js';

const [dripper, filters, , , kettle, grinder] = SEED_PRODUCTS;
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

const customerBody = {
  email: '  Ana@Mail.com ',
  fullName: ' Ana Gómez ',
  phone: '3001234567',
};

function transactionBody(
  customerId: string,
  items = [{ productId: kettle.id, quantity: 1 }],
) {
  return {
    customerId,
    items,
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
}

describe('HTTP API', () => {
  let app: INestApplication;
  let store: InMemoryStore;
  let clock: FixedClock;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    ({ app, store, clock } = await createTestApp());
    http = request(app.getHttpServer());
  });

  // Each test starts in a new rate limit window, so the limits never interfere between tests.
  beforeEach(() => {
    clock.current = new Date(clock.current.getTime() + 60_000);
  });

  afterAll(async () => {
    await app.close();
  });

  async function createCustomer(): Promise<string> {
    const response = await http.post('/api/customers').send(customerBody);
    return response.body.id as string;
  }

  describe('catalog', () => {
    it('lists products and finds one', async () => {
      const list = await http.get('/api/products').expect(200);
      expect(list.body).toHaveLength(SEED_PRODUCTS.length);

      const one = await http.get(`/api/products/${dripper.id}`).expect(200);
      expect(one.body).toEqual(dripper);
    });

    it('answers 404 for an unknown product and 400 for an id that is not a UUID', async () => {
      const missing = await http.get(`/api/products/${MISSING_ID}`).expect(404);
      expect(missing.body.error).toEqual({
        code: 'PRODUCT_NOT_FOUND',
        message: `Product not found: ${MISSING_ID}`,
        details: { productIds: [MISSING_ID] },
      });

      const invalid = await http.get('/api/products/abc').expect(400);
      expect(invalid.body.error.code).toBe('BAD_REQUEST');
    });

    it('reports stock per product, with 0 for unknown ones', async () => {
      const response = await http
        .get(`/api/stock?productIds=${grinder.id},${MISSING_ID}`)
        .expect(200);
      expect(response.body).toEqual([
        { productId: grinder.id, available: grinder.stock },
        { productId: MISSING_ID, available: 0 },
      ]);
    });

    it('rejects a stock query without valid ids', async () => {
      const response = await http.get('/api/stock?productIds=abc').expect(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      await http.get('/api/stock').expect(400);
    });

    it('publishes the fees used in the summary', async () => {
      const response = await http.get('/api/pricing').expect(200);
      expect(response.body).toEqual({ ...pricing, currency: 'COP' });
    });
  });

  describe('customers', () => {
    it('creates a customer once and updates it with the same email', async () => {
      const created = await http
        .post('/api/customers')
        .send(customerBody)
        .expect(201);
      expect(created.body).toMatchObject({
        email: 'ana@mail.com',
        fullName: 'Ana Gómez',
      });

      const again = await http
        .post('/api/customers')
        .send({ ...customerBody, phone: '3007654321' })
        .expect(200);
      expect(again.body).toEqual({ ...created.body, phone: '3007654321' });

      await http.get(`/api/customers/${created.body.id}`).expect(200);
      await http.get(`/api/customers/${MISSING_ID}`).expect(404);
    });

    it('lists every invalid field and rejects unknown fields', async () => {
      const response = await http
        .post('/api/customers')
        .send({ email: 'nope', fullName: 'A', phone: '123', isAdmin: true })
        .expect(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(response.body.error.details).toEqual(
        expect.arrayContaining([
          'email: email must be an email',
          'phone: phone must be a Colombian mobile number',
          'isAdmin: property isAdmin should not exist',
        ]),
      );
    });
  });

  describe('transactions', () => {
    it('creates a pending payment, and the same Idempotency-Key returns it again', async () => {
      const customerId = await createCustomer();
      const key = randomUUID();
      const body = transactionBody(customerId, [
        { productId: kettle.id, quantity: 1 },
        { productId: filters.id, quantity: 2 },
      ]);

      const created = await http
        .post('/api/transactions')
        .set('Idempotency-Key', key)
        .send(body)
        .expect(201);
      expect(created.body).toMatchObject({
        status: 'PENDING',
        subtotalInCents: kettle.priceInCents + 2 * filters.priceInCents,
        totalInCents:
          kettle.priceInCents +
          2 * filters.priceInCents +
          pricing.baseFeeInCents +
          pricing.deliveryFeeInCents,
        card: { brand: 'VISA', lastFour: '4242' },
        delivery: { status: 'PENDING_PAYMENT', city: 'Medellín' },
      });
      expect(created.body).not.toHaveProperty('idempotencyKey');

      const repeated = await http
        .post('/api/transactions')
        .set('Idempotency-Key', key)
        .send(body)
        .expect(200);
      expect(repeated.body.id).toBe(created.body.id);

      const polled = await http
        .get(`/api/transactions/${created.body.id}`)
        .expect(200);
      expect(polled.body).toEqual(created.body);
      await http.get(`/api/transactions/${MISSING_ID}`).expect(404);
      await http.get(`/api/deliveries/${created.body.delivery.id}`).expect(200);
    });

    it('requires a well-formed Idempotency-Key', async () => {
      const customerId = await createCustomer();
      const response = await http
        .post('/api/transactions')
        .send(transactionBody(customerId))
        .expect(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      await http
        .post('/api/transactions')
        .set('Idempotency-Key', 'bad key!')
        .send(transactionBody(customerId))
        .expect(400);
    });

    it('never accepts a price or total from the client', async () => {
      const customerId = await createCustomer();
      const response = await http
        .post('/api/transactions')
        .set('Idempotency-Key', randomUUID())
        .send({ ...transactionBody(customerId), totalInCents: 1 })
        .expect(400);
      expect(response.body.error.details).toContain(
        'totalInCents: property totalInCents should not exist',
      );
    });

    it('answers 409 with the short lines when there is not enough stock', async () => {
      const customerId = await createCustomer();
      const response = await http
        .post('/api/transactions')
        .set('Idempotency-Key', randomUUID())
        .send(
          transactionBody(customerId, [{ productId: grinder.id, quantity: 4 }]),
        )
        .expect(409);
      expect(response.body.error).toMatchObject({
        code: 'INSUFFICIENT_STOCK',
        details: [
          { productId: grinder.id, requested: 4, available: grinder.stock },
        ],
      });
    });

    it('answers 400 for a repeated product and 404 for unknown customers or products', async () => {
      const customerId = await createCustomer();
      const repeated = await http
        .post('/api/transactions')
        .set('Idempotency-Key', randomUUID())
        .send(
          transactionBody(customerId, [
            { productId: dripper.id, quantity: 1 },
            { productId: dripper.id, quantity: 1 },
          ]),
        )
        .expect(400);
      expect(repeated.body.error.code).toBe('INVALID_ORDER');

      await http
        .post('/api/transactions')
        .set('Idempotency-Key', randomUUID())
        .send(transactionBody(MISSING_ID))
        .expect(404);
      await http
        .post('/api/transactions')
        .set('Idempotency-Key', randomUUID())
        .send(
          transactionBody(customerId, [{ productId: MISSING_ID, quantity: 1 }]),
        )
        .expect(404);
    });

    it('rejects missing nested delivery or payment objects with 400 instead of 500', async () => {
      const customerId = await createCustomer();
      const missingNested = await http
        .post('/api/transactions')
        .set('Idempotency-Key', randomUUID())
        .send({
          customerId,
          items: [{ productId: kettle.id, quantity: 1 }],
        })
        .expect(400);
      expect(missingNested.body.error.code).toBe('VALIDATION_ERROR');

      const body = transactionBody(customerId);
      const blankToken = await http
        .post('/api/transactions')
        .set('Idempotency-Key', randomUUID())
        .send({
          ...body,
          payment: { ...body.payment, cardToken: '   ' },
        })
        .expect(400);
      expect(blankToken.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('answers 422 when the order total is below the gateway minimum', async () => {
      const { app: strictApp } = await createTestApp(fakeGateway(), {
        ...pricing,
        minimumTotalInCents: 100_000_000,
      });
      const strictHttp = request(strictApp.getHttpServer());
      const customer = await strictHttp
        .post('/api/customers')
        .send(customerBody)
        .expect(201);

      const response = await strictHttp
        .post('/api/transactions')
        .set('Idempotency-Key', randomUUID())
        .send(
          transactionBody(customer.body.id as string, [
            { productId: filters.id, quantity: 1 },
          ]),
        )
        .expect(422);
      expect(response.body.error.code).toBe('BELOW_MINIMUM_AMOUNT');
      await strictApp.close();
    });
  });

  describe('payment webhook', () => {
    async function pendingTransaction() {
      const customerId = await createCustomer();
      const response = await http
        .post('/api/transactions')
        .set('Idempotency-Key', randomUUID())
        .send(
          transactionBody(customerId, [{ productId: dripper.id, quantity: 1 }]),
        )
        .expect(201);
      return response.body as {
        id: string;
        reference: string;
        totalInCents: number;
      };
    }

    it('applies a signed approval once and ignores the repeated delivery', async () => {
      const transaction = await pendingTransaction();
      const event = signedPaymentEvent({
        id: `ext-${transaction.reference}`,
        reference: transaction.reference,
        status: 'APPROVED',
        amount_in_cents: transaction.totalInCents,
      });

      const first = await http
        .post('/api/webhooks/payments')
        .send(event)
        .expect(200);
      expect(first.body).toEqual({
        handled: 'PROCESSED',
        outcome: 'APPROVED',
        transactionId: transaction.id,
      });
      const repeated = await http
        .post('/api/webhooks/payments')
        .send(event)
        .expect(200);
      expect(repeated.body).toMatchObject({
        handled: 'IGNORED',
        reason: 'DUPLICATE_EVENT',
      });

      const polled = await http
        .get(`/api/transactions/${transaction.id}`)
        .expect(200);
      expect(polled.body).toMatchObject({
        status: 'APPROVED',
        delivery: { status: 'READY_TO_SHIP' },
      });
    });

    it('answers 401 when the checksum does not match and 400 for a body that is not an event', async () => {
      const transaction = await pendingTransaction();
      const event = signedPaymentEvent({
        id: 'ext-x',
        reference: transaction.reference,
        status: 'APPROVED',
        amount_in_cents: transaction.totalInCents,
      });
      event.data.transaction.amount_in_cents = 1;

      const forged = await http
        .post('/api/webhooks/payments')
        .send(event)
        .expect(401);
      expect(forged.body.error.code).toBe('INVALID_EVENT_SIGNATURE');
      await http
        .post('/api/webhooks/payments')
        .send({ hello: 'world' })
        .expect(400);
    });

    it('answers 200 "ignored" to a signed event that is not about a transaction', async () => {
      const event = signedPaymentEvent({
        id: 'x',
        reference: 'y',
        status: 'APPROVED',
        amount_in_cents: 1,
      });
      const { createHash } = await import('node:crypto');
      const unrelated = {
        ...event,
        event: 'token.updated',
        data: { token: { id: 'tok-1' } },
        signature: {
          properties: [],
          checksum: createHash('sha256')
            .update(`${event.timestamp}test_events_secret`)
            .digest('hex'),
        },
      };

      const response = await http
        .post('/api/webhooks/payments')
        .send(unrelated)
        .expect(200);
      expect(response.body).toEqual({
        handled: 'IGNORED',
        reason: 'UNSUPPORTED_EVENT',
      });
    });
  });

  describe('deliveries', () => {
    async function approvedDeliveryId(): Promise<string> {
      const customerId = await createCustomer();
      const created = await http
        .post('/api/transactions')
        .set('Idempotency-Key', randomUUID())
        .send(
          transactionBody(customerId, [{ productId: filters.id, quantity: 1 }]),
        )
        .expect(201);
      await http
        .post('/api/webhooks/payments')
        .send(
          signedPaymentEvent({
            id: `ext-${created.body.reference}`,
            reference: created.body.reference,
            status: 'APPROVED',
            amount_in_cents: created.body.totalInCents,
          }),
        )
        .expect(200);
      return created.body.delivery.id as string;
    }

    it('lets the store move a paid order forward with its key', async () => {
      const deliveryId = await approvedDeliveryId();

      await http
        .patch(`/api/deliveries/${deliveryId}`)
        .send({ status: 'SHIPPED' })
        .expect(401);
      await http
        .patch(`/api/deliveries/${deliveryId}`)
        .set('X-Api-Key', 'wrong')
        .send({ status: 'SHIPPED' })
        .expect(401);

      const shipped = await http
        .patch(`/api/deliveries/${deliveryId}`)
        .set('X-Api-Key', ADMIN_KEY)
        .send({ status: 'SHIPPED' })
        .expect(200);
      expect(shipped.body.status).toBe('SHIPPED');

      const skipped = await http
        .patch(`/api/deliveries/${deliveryId}`)
        .set('X-Api-Key', ADMIN_KEY)
        .send({ status: 'SHIPPED' })
        .expect(409);
      expect(skipped.body.error).toMatchObject({
        code: 'INVALID_DELIVERY_TRANSITION',
        details: { from: 'SHIPPED', to: 'SHIPPED' },
      });

      await http
        .patch(`/api/deliveries/${MISSING_ID}`)
        .set('X-Api-Key', ADMIN_KEY)
        .send({ status: 'SHIPPED' })
        .expect(404);
      await http.get(`/api/deliveries/${MISSING_ID}`).expect(404);
    });
  });

  describe('everything else', () => {
    it('answers unknown routes with the common error shape', async () => {
      const response = await http.get('/api/nope').expect(404);
      expect(response.body.error.code).toBe('NOT_FOUND');
    });

    it('hides unexpected failures behind a plain 500', async () => {
      // A transaction without its delivery is corrupted data: the use case throws.
      const customerId = await createCustomer();
      const created = await http
        .post('/api/transactions')
        .set('Idempotency-Key', randomUUID())
        .send(
          transactionBody(customerId, [{ productId: dripper.id, quantity: 1 }]),
        )
        .expect(201);
      store.state.deliveries.delete(created.body.delivery.id);

      const response = await http
        .get(`/api/transactions/${created.body.id}`)
        .expect(500);
      expect(response.body).toEqual({
        error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' },
      });
    });

    it('serves the API documentation', async () => {
      await http.get('/api/docs-json').expect(200);
    });

    it('sends security headers', async () => {
      const response = await http.get('/api/health').expect(200);
      expect(response.body).toEqual({ status: 'ok' });
      expect(response.headers['x-content-type-options']).toBe('nosniff');
    });
  });
});

describe('HTTP API when the gateway fails', () => {
  it('answers 502 and gives the stock back', async () => {
    const { app, store } = await createTestApp(
      fakeGateway(() =>
        err({ code: 'PAYMENT_GATEWAY_UNAVAILABLE', message: 'down' }),
      ),
    );
    const http = request(app.getHttpServer());
    const customer = await http
      .post('/api/customers')
      .send(customerBody)
      .expect(201);

    const response = await http
      .post('/api/transactions')
      .set('Idempotency-Key', randomUUID())
      .send(transactionBody(customer.body.id as string))
      .expect(502);
    expect(response.body.error.code).toBe('PAYMENT_GATEWAY_UNAVAILABLE');
    expect(store.stockOf(kettle.id)).toBe(kettle.stock);
    await app.close();
  });

  it('limits payment attempts per client', async () => {
    const { app } = await createTestApp();
    const http = request(app.getHttpServer());
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 11; attempt += 1) {
      const response = await http.post('/api/transactions').send({});
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 10).every((status) => status === 400)).toBe(true);
    expect(statuses[10]).toBe(429);
    await app.close();
  });

  it('reconciles a stale PENDING payment on GET and ignores a late webhook', async () => {
    const { app, store, gateway, clock } = await createTestApp();
    const http = request(app.getHttpServer());
    const customer = await http
      .post('/api/customers')
      .send(customerBody)
      .expect(201);

    const created = await http
      .post('/api/transactions')
      .set('Idempotency-Key', randomUUID())
      .send(
        transactionBody(customer.body.id as string, [
          { productId: dripper.id, quantity: 2 },
        ]),
      )
      .expect(201);
    expect(store.stockOf(dripper.id)).toBe(dripper.stock - 2);

    // Too recent: GET returns PENDING without calling the gateway.
    const early = await http
      .get(`/api/transactions/${created.body.id}`)
      .expect(200);
    expect(early.body.status).toBe('PENDING');
    expect(gateway.getPayment).not.toHaveBeenCalled();

    // Past the wait window, a gateway error does not fail GET.
    clock.current = new Date(clock.current.getTime() + 10_000);
    gateway.getPayment.mockResolvedValueOnce(
      err({ code: 'PAYMENT_GATEWAY_UNAVAILABLE', message: 'timeout' }),
    );
    const duringOutage = await http
      .get(`/api/transactions/${created.body.id}`)
      .expect(200);
    expect(duringOutage.body.status).toBe('PENDING');

    // After the per-transaction cooldown, the gateway reports DECLINED and stock is released.
    clock.current = new Date(clock.current.getTime() + 5_000);
    gateway.getPayment.mockResolvedValueOnce(
      ok({
        externalId: `ext-${created.body.reference}`,
        reference: created.body.reference as string,
        status: 'DECLINED',
        amountInCents: created.body.totalInCents as number,
        statusMessage: 'Declined by sandbox',
      }),
    );
    const reconciled = await http
      .get(`/api/transactions/${created.body.id}`)
      .expect(200);
    expect(reconciled.body).toMatchObject({
      status: 'DECLINED',
      statusMessage: 'Declined by sandbox',
      delivery: { status: 'CANCELLED' },
    });
    expect(store.stockOf(dripper.id)).toBe(dripper.stock);

    // A late webhook for the already-reconciled transaction is ignored without double-releasing stock.
    const lateWebhook = await http
      .post('/api/webhooks/payments')
      .send(
        signedPaymentEvent({
          id: `ext-${created.body.reference}`,
          reference: created.body.reference as string,
          status: 'DECLINED',
          amount_in_cents: created.body.totalInCents as number,
        }),
      )
      .expect(200);
    expect(lateWebhook.body).toEqual({
      handled: 'IGNORED',
      reason: 'ALREADY_FINAL',
      transactionId: created.body.id,
    });
    expect(store.stockOf(dripper.id)).toBe(dripper.stock);
    await app.close();
  });
});
