import {
  command,
  customer,
  fakeGateway,
  pricing,
  setup,
} from '../../../test/support/fixtures.js';
import { err, ok } from '../../domain/shared/result.js';

// a: 2 x 50.000 + b: 1 x 12.500 = 112.500 COP, plus 3.000 base fee and 10.000 delivery fee.
const EXPECTED_TOTAL = 12_550_000;

describe('CreateTransactionUseCase', () => {
  it('reserves the stock, saves a PENDING payment with its delivery and charges the card', async () => {
    const { store, gateway, createTransaction } = setup();

    const result = await createTransaction.execute(command());

    if (!result.ok)
      throw new Error(`expected a payment, got ${result.error.code}`);
    const { transaction, delivery, created } = result.value;
    expect(created).toBe(true);
    expect(transaction).toMatchObject({
      status: 'PENDING',
      totalInCents: EXPECTED_TOTAL,
      externalId: `ext-${transaction.reference}`,
      card: { brand: 'VISA', lastFour: '4242' },
    });
    expect(delivery).toMatchObject({
      transactionId: transaction.id,
      status: 'PENDING_PAYMENT',
      city: 'Medellín',
    });
    expect(store.stockOf('a')).toBe(3);
    expect(store.stockOf('b')).toBe(2);
    expect(gateway.createPayment).toHaveBeenCalledWith({
      reference: transaction.reference,
      amountInCents: EXPECTED_TOTAL,
      currency: 'COP',
      customerEmail: customer.email,
      cardToken: 'tok_test_123',
      installments: 1,
      acceptanceToken: 'acceptance',
      personalDataAuthToken: 'personal-data',
    });
    expect(await store.transactions.findById(transaction.id)).toEqual(
      transaction,
    );
  });

  it('returns the same payment for a repeated idempotency key, without charging twice', async () => {
    const { store, gateway, createTransaction } = setup();
    const first = await createTransaction.execute(command());
    const second = await createTransaction.execute(command());

    expect(second.ok && second.value.created).toBe(false);
    expect(second.ok && second.value.transaction.id).toBe(
      first.ok && first.value.transaction.id,
    );
    expect(gateway.createPayment).toHaveBeenCalledTimes(1);
    expect(store.stockOf('a')).toBe(3);
  });

  it('rejects an invalid cart before touching anything', async () => {
    const { gateway, createTransaction } = setup();
    const result = await createTransaction.execute(command({ items: [] }));

    expect(result).toEqual(
      err({ code: 'INVALID_ORDER', message: 'The order has no products' }),
    );
    expect(gateway.createPayment).not.toHaveBeenCalled();
  });

  it('fails for an unknown customer', async () => {
    const { createTransaction } = setup();
    const result = await createTransaction.execute(
      command({ customerId: 'nobody' }),
    );
    expect(result).toEqual(
      err({
        code: 'CUSTOMER_NOT_FOUND',
        message: 'Customer not found: nobody',
      }),
    );
  });

  it('fails for an unknown product', async () => {
    const { createTransaction } = setup();
    const result = await createTransaction.execute(
      command({ items: [{ productId: 'x', quantity: 1 }] }),
    );
    expect(!result.ok && result.error.code).toBe('PRODUCT_NOT_FOUND');
  });

  it('fails below the minimum total', async () => {
    // With the real fees every order is above the gateway minimum, so this test raises the minimum.
    const { gateway, createTransaction } = setup(fakeGateway(), {
      ...pricing,
      minimumTotalInCents: 99_000_000,
    });
    const result = await createTransaction.execute(command());

    expect(!result.ok && result.error.code).toBe('BELOW_MINIMUM_AMOUNT');
    expect(gateway.createPayment).not.toHaveBeenCalled();
  });

  it('reserves nothing when one line has no stock, and reports every short line', async () => {
    const { store, unitOfWork, gateway, createTransaction } = setup();
    const result = await createTransaction.execute(
      command({
        items: [
          { productId: 'a', quantity: 2 },
          { productId: 'b', quantity: 4 },
        ],
      }),
    );

    expect(result).toEqual(
      err({
        code: 'INSUFFICIENT_STOCK',
        message: 'Some products do not have enough stock',
        shortages: [{ productId: 'b', requested: 4, available: 3 }],
      }),
    );
    expect(store.stockOf('a')).toBe(5); // the first line was rolled back
    expect(store.state.transactions.size).toBe(0);
    expect(unitOfWork.rollbacks).toBe(1);
    expect(gateway.createPayment).not.toHaveBeenCalled();
  });

  it('marks the payment ERROR and returns the stock when the gateway is down', async () => {
    const gatewayDown = fakeGateway(() =>
      err({ code: 'PAYMENT_GATEWAY_UNAVAILABLE', message: 'Timeout' }),
    );
    const { store, createTransaction } = setup(gatewayDown);

    const result = await createTransaction.execute(command());

    expect(result).toEqual(
      err({ code: 'PAYMENT_GATEWAY_UNAVAILABLE', message: 'Timeout' }),
    );
    const [saved] = [...store.state.transactions.values()];
    expect(saved).toMatchObject({ status: 'ERROR', statusMessage: 'Timeout' });
    expect((await store.deliveries.findByTransactionId(saved.id))?.status).toBe(
      'CANCELLED',
    );
    expect(store.stockOf('a')).toBe(5);
    expect(store.stockOf('b')).toBe(3);
  });

  it('applies a final status the gateway already knows when it answers', async () => {
    const declinedNow = fakeGateway((reference, amountInCents) =>
      ok({
        externalId: 'ext-1',
        reference,
        status: 'DECLINED',
        amountInCents,
        statusMessage: 'Declined',
      }),
    );
    const { store, createTransaction } = setup(declinedNow);

    const result = await createTransaction.execute(command());

    expect(result.ok && result.value.transaction.status).toBe('DECLINED');
    expect(result.ok && result.value.delivery.status).toBe('CANCELLED');
    expect(store.stockOf('a')).toBe(5);
  });

  it('treats a transaction without delivery as corrupted data', async () => {
    const { store, createTransaction } = setup();
    await createTransaction.execute(command());
    store.state.deliveries.clear();

    await expect(createTransaction.execute(command())).rejects.toThrow(
      /has no delivery/,
    );
  });
});
