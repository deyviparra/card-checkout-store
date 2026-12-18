import { describe, expect, it } from '@jest/globals';
import type { DeliveryEntity, TransactionEntity } from './entities.js';
import { toDelivery, toTransaction } from './mappers.js';

function transactionRow(
  overrides: Partial<TransactionEntity> = {},
): TransactionEntity {
  return {
    id: 'tx-1',
    reference: 'REF-1',
    idempotencyKey: 'key-1',
    customerId: 'customer-1',
    status: 'PENDING',
    subtotalInCents: 1_000_000,
    baseFeeInCents: 300_000,
    deliveryFeeInCents: 1_000_000,
    totalInCents: 2_300_000,
    currency: 'COP',
    externalId: null,
    cardBrand: 'VISA',
    cardLastFour: '4242',
    statusMessage: null,
    createdAt: new Date('2026-12-18T10:00:00Z'),
    finalizedAt: null,
    ...overrides,
  };
}

function deliveryRow(overrides: Partial<DeliveryEntity> = {}): DeliveryEntity {
  return {
    id: 'delivery-1',
    transactionId: 'tx-1',
    status: 'PENDING_PAYMENT',
    recipientName: 'Ana Gómez',
    phone: '3001234567',
    addressLine: 'Calle 10 # 20-30',
    city: 'Medellín',
    region: 'Antioquia',
    createdAt: new Date('2026-12-18T10:00:00Z'),
    updatedAt: new Date('2026-12-18T10:00:00Z'),
    ...overrides,
  };
}

describe('mappers', () => {
  it('puts the items back in the order the customer added them', () => {
    const transaction = toTransaction(transactionRow(), [
      {
        transactionId: 'tx-1',
        productId: 'b',
        position: 1,
        quantity: 1,
        unitPriceInCents: 200,
      },
      {
        transactionId: 'tx-1',
        productId: 'a',
        position: 0,
        quantity: 2,
        unitPriceInCents: 100,
      },
    ]);

    expect(transaction.items.map((item) => item.productId)).toEqual(['a', 'b']);
    expect(transaction.card).toEqual({ brand: 'VISA', lastFour: '4242' });
  });

  it('refuses a transaction status the database should never hold', () => {
    expect(() => toTransaction(transactionRow({ status: 'LOST' }), [])).toThrow(
      'Unknown transaction status in the database: LOST',
    );
  });

  it('refuses a currency the store does not use', () => {
    expect(() =>
      toTransaction(transactionRow({ currency: 'USD' }), []),
    ).toThrow('Unknown currency in the database: USD');
  });

  it('refuses a delivery status the database should never hold', () => {
    expect(() => toDelivery(deliveryRow({ status: 'LOST' }))).toThrow(
      'Unknown delivery status in the database: LOST',
    );
  });
});
