import {
  command,
  customer,
  product,
  setup,
} from '../../../test/support/fixtures.js';
import {
  FixedClock,
  InMemoryStore,
  SequentialIds,
} from '../../../test/support/in-memory.js';
import { err, ok } from '../../domain/shared/result.js';
import {
  GetProductUseCase,
  GetStockAvailabilityUseCase,
  ListProductsUseCase,
} from './catalog.use-cases.js';
import {
  GetCustomerUseCase,
  UpsertCustomerUseCase,
} from './customer.use-cases.js';
import {
  GetDeliveryUseCase,
  GetTransactionUseCase,
  UpdateDeliveryStatusUseCase,
} from './transaction-delivery.use-cases.js';

describe('catalog use cases', () => {
  const store = new InMemoryStore();
  store.addProduct(product('a', 5_000_000, 5));
  store.addProduct(product('b', 1_250_000, 0));

  it('lists the products', async () => {
    expect(
      (await new ListProductsUseCase(store.products).execute()).map(
        (p) => p.id,
      ),
    ).toEqual(['a', 'b']);
  });

  it('gets one product or PRODUCT_NOT_FOUND', async () => {
    const getProduct = new GetProductUseCase(store.products);
    expect((await getProduct.execute('a')).ok).toBe(true);
    expect(await getProduct.execute('x')).toEqual(
      err({
        code: 'PRODUCT_NOT_FOUND',
        message: 'Product not found: x',
        productIds: ['x'],
      }),
    );
  });

  it('reports the stock of each cart line, 0 for products that no longer exist', async () => {
    expect(
      await new GetStockAvailabilityUseCase(store.products).execute([
        'b',
        'x',
        'a',
      ]),
    ).toEqual([
      { productId: 'b', available: 0 },
      { productId: 'x', available: 0 },
      { productId: 'a', available: 5 },
    ]);
  });
});

describe('customer use cases', () => {
  it('creates a customer with a normalized email', async () => {
    const store = new InMemoryStore();
    const upsert = new UpsertCustomerUseCase(
      store.customers,
      new FixedClock(),
      new SequentialIds(),
    );

    const result = await upsert.execute({
      email: ' Ana@Mail.com ',
      fullName: 'Ana',
      phone: '300',
    });

    expect(result).toEqual({
      created: true,
      customer: {
        id: 'id-1',
        email: 'ana@mail.com',
        fullName: 'Ana',
        phone: '300',
        createdAt: new FixedClock().now(),
      },
    });
  });

  it('reuses the customer with the same email and keeps the latest name and phone', async () => {
    const store = new InMemoryStore();
    store.state.customers.set(customer.id, customer);
    const upsert = new UpsertCustomerUseCase(
      store.customers,
      new FixedClock(),
      new SequentialIds(),
    );

    const result = await upsert.execute({
      email: 'ANA@mail.com',
      fullName: 'Ana María',
      phone: '311',
    });

    expect(result).toEqual({
      created: false,
      customer: { ...customer, fullName: 'Ana María', phone: '311' },
    });
    expect(store.state.customers.size).toBe(1);
  });

  it('gets a customer or CUSTOMER_NOT_FOUND', async () => {
    const store = new InMemoryStore();
    store.state.customers.set(customer.id, customer);
    const getCustomer = new GetCustomerUseCase(store.customers);

    expect(await getCustomer.execute(customer.id)).toEqual(ok(customer));
    expect(await getCustomer.execute('x')).toEqual(
      err({ code: 'CUSTOMER_NOT_FOUND', message: 'Customer not found: x' }),
    );
  });
});

describe('transaction and delivery use cases', () => {
  async function paid() {
    const context = setup();
    const created = await context.createTransaction.execute(command());
    if (!created.ok) throw new Error('expected a payment');
    return { ...context, ...created.value };
  }

  it('gets a transaction with its delivery', async () => {
    const { store, transaction, delivery } = await paid();
    const getTransaction = new GetTransactionUseCase(
      store.transactions,
      store.deliveries,
    );

    expect(await getTransaction.execute(transaction.id)).toEqual(
      ok({ transaction, delivery }),
    );
    expect(await getTransaction.execute('x')).toEqual(
      err({
        code: 'TRANSACTION_NOT_FOUND',
        message: 'Transaction not found: x',
      }),
    );
  });

  it('treats a transaction without delivery as corrupted data', async () => {
    const { store, transaction } = await paid();
    store.state.deliveries.clear();
    await expect(
      new GetTransactionUseCase(store.transactions, store.deliveries).execute(
        transaction.id,
      ),
    ).rejects.toThrow(/has no delivery/);
  });

  it('gets a delivery or DELIVERY_NOT_FOUND', async () => {
    const { store, delivery } = await paid();
    const getDelivery = new GetDeliveryUseCase(store.deliveries);

    expect(await getDelivery.execute(delivery.id)).toEqual(ok(delivery));
    expect(await getDelivery.execute('x')).toEqual(
      err({ code: 'DELIVERY_NOT_FOUND', message: 'Delivery not found: x' }),
    );
  });

  it('moves a ready delivery forward and saves it', async () => {
    const { store, clock, delivery } = await paid();
    await store.deliveries.save({ ...delivery, status: 'READY_TO_SHIP' });
    const update = new UpdateDeliveryStatusUseCase(store.deliveries, clock);

    const result = await update.execute(delivery.id, 'SHIPPED');

    expect(result.ok && result.value.status).toBe('SHIPPED');
    expect((await store.deliveries.findById(delivery.id))?.status).toBe(
      'SHIPPED',
    );
  });

  it('refuses to ship an unpaid order', async () => {
    const { store, clock, delivery } = await paid();
    const result = await new UpdateDeliveryStatusUseCase(
      store.deliveries,
      clock,
    ).execute(delivery.id, 'SHIPPED');

    expect(!result.ok && result.error.code).toBe('INVALID_DELIVERY_TRANSITION');
    expect((await store.deliveries.findById(delivery.id))?.status).toBe(
      'PENDING_PAYMENT',
    );
  });

  it('returns DELIVERY_NOT_FOUND for an unknown delivery', async () => {
    const { store, clock } = await paid();
    const result = await new UpdateDeliveryStatusUseCase(
      store.deliveries,
      clock,
    ).execute('x', 'DELIVERED');
    expect(!result.ok && result.error.code).toBe('DELIVERY_NOT_FOUND');
  });
});
