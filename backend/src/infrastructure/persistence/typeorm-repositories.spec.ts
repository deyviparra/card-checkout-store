import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from '@jest/globals';
import type { DataSource } from 'typeorm';
import type { Repositories } from '../../application/ports/repositories.port.js';
import type { PaymentEvent } from '../../application/ports/payment-event-verifier.port.js';
import type { Customer } from '../../domain/customer/customer.js';
import type { Delivery } from '../../domain/delivery/delivery.js';
import type { Transaction } from '../../domain/transaction/transaction.js';
import {
  createTestDataSource,
  describeWithPostgres,
  truncateAll,
} from '../../../test/support/postgres.js';
import { SEED_PRODUCTS, seedProducts } from './seed.js';
import { createRepositories } from './typeorm-repositories.js';

const [dripper, filters, , , kettle, grinder] = SEED_PRODUCTS;

const customer: Customer = {
  id: '6f1f4a52-1a43-4f43-9d5b-1e0c3c1a0001',
  email: 'ana@mail.com',
  fullName: 'Ana Gómez',
  phone: '3001234567',
  createdAt: new Date('2026-12-01T00:00:00Z'),
};

const transaction: Transaction = {
  id: '6f1f4a52-1a43-4f43-9d5b-1e0c3c1a0002',
  reference: 'REF-0001',
  idempotencyKey: 'key-0001',
  customerId: customer.id,
  status: 'PENDING',
  items: [
    {
      productId: kettle.id,
      quantity: 1,
      unitPriceInCents: kettle.priceInCents,
    },
    {
      productId: dripper.id,
      quantity: 2,
      unitPriceInCents: dripper.priceInCents,
    },
  ],
  subtotalInCents: kettle.priceInCents + 2 * dripper.priceInCents,
  baseFeeInCents: 300_000,
  deliveryFeeInCents: 1_000_000,
  totalInCents: kettle.priceInCents + 2 * dripper.priceInCents + 1_300_000,
  currency: 'COP',
  externalId: null,
  card: { brand: 'VISA', lastFour: '4242' },
  statusMessage: null,
  createdAt: new Date('2026-12-18T10:00:00Z'),
  finalizedAt: null,
};

const delivery: Delivery = {
  id: '6f1f4a52-1a43-4f43-9d5b-1e0c3c1a0003',
  transactionId: transaction.id,
  status: 'PENDING_PAYMENT',
  recipientName: 'Ana Gómez',
  phone: '3001234567',
  addressLine: 'Calle 10 # 20-30',
  city: 'Medellín',
  region: 'Antioquia',
  createdAt: new Date('2026-12-18T10:00:00Z'),
  updatedAt: new Date('2026-12-18T10:00:00Z'),
};

describeWithPostgres('TypeORM repositories (Postgres)', () => {
  let dataSource: DataSource;
  let repositories: Repositories;

  beforeAll(async () => {
    dataSource = await createTestDataSource('test_repositories');
    repositories = createRepositories(dataSource.manager);
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await truncateAll(dataSource);
    await seedProducts(dataSource);
  });

  describe('products', () => {
    it('lists the catalog by name and finds products by id', async () => {
      const all = await repositories.products.findAll();
      expect(all).toHaveLength(SEED_PRODUCTS.length);
      expect(all.map((p) => p.name)).toEqual(
        SEED_PRODUCTS.map((p) => p.name).sort(),
      );

      expect(await repositories.products.findById(kettle.id)).toEqual(kettle);
      expect(
        await repositories.products.findById(
          '00000000-0000-4000-8000-000000000000',
        ),
      ).toBeNull();
    });

    it('returns only the products that exist when finding several', async () => {
      const found = await repositories.products.findByIds([
        dripper.id,
        '00000000-0000-4000-8000-000000000000',
      ]);
      expect(found).toEqual([dripper]);
      expect(await repositories.products.findByIds([])).toEqual([]);
    });

    it('reserves stock when every line fits', async () => {
      const result = await repositories.products.reserveStock([
        { productId: grinder.id, quantity: 3 },
        { productId: filters.id, quantity: 10 },
      ]);

      expect(result.ok).toBe(true);
      expect((await repositories.products.findById(grinder.id))?.stock).toBe(0);
      expect((await repositories.products.findById(filters.id))?.stock).toBe(
        30,
      );
    });

    it('reports every line without enough stock and leaves those rows untouched', async () => {
      const result = await repositories.products.reserveStock([
        { productId: grinder.id, quantity: 4 },
        { productId: kettle.id, quantity: 9 },
      ]);

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.shortages).toEqual(
        expect.arrayContaining([
          { productId: grinder.id, requested: 4, available: 3 },
          { productId: kettle.id, requested: 9, available: 8 },
        ]),
      );
      expect((await repositories.products.findById(grinder.id))?.stock).toBe(3);
    });

    it('reports a product that does not exist as a shortage with 0 available', async () => {
      const missing = '00000000-0000-4000-8000-000000000000';
      const result = await repositories.products.reserveStock([
        { productId: missing, quantity: 1 },
      ]);

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.shortages).toEqual([
        { productId: missing, requested: 1, available: 0 },
      ]);
    });

    it('puts units back when a payment is not approved', async () => {
      await repositories.products.releaseStock([
        { productId: grinder.id, quantity: 2 },
      ]);
      expect((await repositories.products.findById(grinder.id))?.stock).toBe(5);
    });

    it('can never store negative stock, even with a direct UPDATE (CHECK constraint)', async () => {
      await expect(
        dataSource.query('UPDATE products SET stock = -1 WHERE id = $1', [
          grinder.id,
        ]),
      ).rejects.toThrow(/products_stock_check/);
    });
  });

  describe('customers', () => {
    it('inserts, finds by id or email and updates', async () => {
      await repositories.customers.save(customer);
      expect(await repositories.customers.findById(customer.id)).toEqual(
        customer,
      );
      expect(await repositories.customers.findByEmail('ana@mail.com')).toEqual(
        customer,
      );

      const updated = {
        ...customer,
        fullName: 'Ana María Gómez',
        phone: '3007654321',
      };
      await repositories.customers.save(updated);
      expect(await repositories.customers.findById(customer.id)).toEqual(
        updated,
      );
      expect(
        await repositories.customers.findByEmail('nobody@mail.com'),
      ).toBeNull();
    });

    it('does not allow two customers with the same email', async () => {
      await repositories.customers.save(customer);
      await expect(
        repositories.customers.save({
          ...customer,
          id: '6f1f4a52-1a43-4f43-9d5b-1e0c3c1a0099',
        }),
      ).rejects.toThrow(/customers_email_key/);
    });
  });

  describe('transactions and deliveries', () => {
    beforeEach(async () => {
      await repositories.customers.save(customer);
    });

    it('saves a purchase with its items and finds it by every key', async () => {
      await repositories.transactions.save(transaction);

      expect(await repositories.transactions.findById(transaction.id)).toEqual(
        transaction,
      );
      expect(
        await repositories.transactions.findByIdempotencyKey('key-0001'),
      ).toEqual(transaction);
      expect(
        await repositories.transactions.findByReference('REF-0001'),
      ).toEqual(transaction);
      expect(
        await repositories.transactions.findByExternalId('ext-1'),
      ).toBeNull();
    });

    it('updates the status without duplicating the items', async () => {
      await repositories.transactions.save(transaction);
      const approved: Transaction = {
        ...transaction,
        status: 'APPROVED',
        externalId: 'ext-1',
        statusMessage: 'Approved',
        finalizedAt: new Date('2026-12-18T10:01:00Z'),
      };
      await repositories.transactions.save(approved);

      expect(await repositories.transactions.findByExternalId('ext-1')).toEqual(
        approved,
      );
      const [{ count }] = await dataSource.query<{ count: string }[]>(
        'SELECT count(*) FROM transaction_items',
      );
      expect(Number(count)).toBe(2);
    });

    it('rejects a total that does not add up (CHECK constraint)', async () => {
      await expect(
        repositories.transactions.save({ ...transaction, totalInCents: 1 }),
      ).rejects.toThrow(/transactions_total_adds_up/);
    });

    it('rejects a second purchase with the same idempotency key', async () => {
      await repositories.transactions.save(transaction);
      await expect(
        repositories.transactions.save({
          ...transaction,
          id: '6f1f4a52-1a43-4f43-9d5b-1e0c3c1a0098',
          reference: 'REF-0002',
        }),
      ).rejects.toThrow(/transactions_idempotency_key_key/);
    });

    it('saves a delivery, finds it and updates its status', async () => {
      await repositories.transactions.save(transaction);
      await repositories.deliveries.save(delivery);

      expect(await repositories.deliveries.findById(delivery.id)).toEqual(
        delivery,
      );
      expect(
        await repositories.deliveries.findByTransactionId(transaction.id),
      ).toEqual(delivery);

      const ready: Delivery = {
        ...delivery,
        status: 'READY_TO_SHIP',
        updatedAt: new Date('2026-12-18T10:01:00Z'),
      };
      await repositories.deliveries.save(ready);
      expect(await repositories.deliveries.findById(delivery.id)).toEqual(
        ready,
      );
      expect(
        await repositories.deliveries.findById(
          '00000000-0000-4000-8000-000000000000',
        ),
      ).toBeNull();
      expect(
        await repositories.deliveries.findByTransactionId(
          '00000000-0000-4000-8000-000000000000',
        ),
      ).toBeNull();
    });
  });

  describe('payment events', () => {
    const event: PaymentEvent = {
      eventType: 'transaction.updated',
      externalId: 'ext-1',
      reference: 'REF-0001',
      status: 'APPROVED',
      amountInCents: 2_300_000,
      statusMessage: null,
      checksum: 'a'.repeat(64),
      sentAt: new Date('2026-12-18T10:01:00Z'),
    };

    it('records an event once and recognizes a repeated delivery', async () => {
      const receivedAt = new Date('2026-12-18T10:01:01Z');
      expect(
        await repositories.paymentEvents.recordIfNew(event, receivedAt),
      ).toBe(true);
      expect(
        await repositories.paymentEvents.recordIfNew(event, receivedAt),
      ).toBe(false);

      const rows = await dataSource.query<
        { payload: Record<string, unknown> }[]
      >('SELECT payload FROM payment_events');
      expect(rows).toHaveLength(1);
      expect(rows[0].payload).toMatchObject({
        status: 'APPROVED',
        sentAt: '2026-12-18T10:01:00.000Z',
      });
    });
  });
});
