import type { PricedOrder } from '../pricing/pricing.js';
import {
  applyPaymentUpdate,
  createPendingTransaction,
  type PaymentUpdate,
  type Transaction,
} from './transaction.js';
import { isFinalStatus, isTransactionStatus } from './transaction-status.js';

const createdAt = new Date('2026-12-18T10:00:00Z');
const receivedAt = new Date('2026-12-18T10:00:05Z');

const order: PricedOrder = {
  lines: [
    {
      productId: 'a',
      quantity: 2,
      unitPriceInCents: 5_000_000,
      lineTotalInCents: 10_000_000,
    },
  ],
  subtotalInCents: 10_000_000,
  baseFeeInCents: 300_000,
  deliveryFeeInCents: 1_000_000,
  totalInCents: 11_300_000,
};

const pending = (): Transaction =>
  createPendingTransaction({
    id: 'tx-1',
    reference: 'REF-1',
    idempotencyKey: 'key-1',
    customerId: 'customer-1',
    order,
    card: { brand: 'VISA', lastFour: '4242' },
    createdAt,
  });

const update = (overrides: Partial<PaymentUpdate> = {}): PaymentUpdate => ({
  status: 'APPROVED',
  amountInCents: 11_300_000,
  message: null,
  receivedAt,
  ...overrides,
});

describe('createPendingTransaction', () => {
  it('starts PENDING with the amounts the backend calculated and frozen unit prices', () => {
    expect(pending()).toEqual({
      id: 'tx-1',
      reference: 'REF-1',
      idempotencyKey: 'key-1',
      customerId: 'customer-1',
      status: 'PENDING',
      items: [{ productId: 'a', quantity: 2, unitPriceInCents: 5_000_000 }],
      subtotalInCents: 10_000_000,
      baseFeeInCents: 300_000,
      deliveryFeeInCents: 1_000_000,
      totalInCents: 11_300_000,
      currency: 'COP',
      externalId: null,
      card: { brand: 'VISA', lastFour: '4242' },
      statusMessage: null,
      createdAt,
      finalizedAt: null,
    });
  });
});

describe('applyPaymentUpdate', () => {
  it('approves a pending payment', () => {
    const outcome = applyPaymentUpdate(pending(), update());

    expect(outcome.kind).toBe('APPROVED');
    expect(outcome.transaction).toMatchObject({
      status: 'APPROVED',
      finalizedAt: receivedAt,
    });
  });

  it.each(['DECLINED', 'VOIDED', 'ERROR'] as const)(
    '%s is NOT_APPROVED and keeps the message',
    (status) => {
      const outcome = applyPaymentUpdate(
        pending(),
        update({ status, message: 'Insufficient funds' }),
      );

      expect(outcome.kind).toBe('NOT_APPROVED');
      expect(outcome.transaction).toMatchObject({
        status,
        statusMessage: 'Insufficient funds',
        finalizedAt: receivedAt,
      });
    },
  );

  it('does not touch the original object', () => {
    const transaction = pending();
    applyPaymentUpdate(transaction, update());
    expect(transaction.status).toBe('PENDING');
  });

  it('ignores any update once the payment is final (repeated or late events)', () => {
    const approved = applyPaymentUpdate(pending(), update()).transaction;
    const outcome = applyPaymentUpdate(
      approved,
      update({ status: 'DECLINED' }),
    );

    expect(outcome).toEqual({
      kind: 'UNCHANGED',
      transaction: approved,
      reason: 'ALREADY_FINAL',
    });
  });

  it('ignores a PENDING update', () => {
    expect(
      applyPaymentUpdate(pending(), update({ status: 'PENDING' })),
    ).toMatchObject({
      kind: 'UNCHANGED',
      reason: 'STILL_PENDING',
    });
  });

  it('never approves a payment for a different amount', () => {
    expect(
      applyPaymentUpdate(pending(), update({ amountInCents: 100 })),
    ).toMatchObject({
      kind: 'UNCHANGED',
      reason: 'AMOUNT_MISMATCH',
    });
  });

  it('a declined payment is final even if its amount differs', () => {
    expect(
      applyPaymentUpdate(
        pending(),
        update({ status: 'DECLINED', amountInCents: 100 }),
      ).kind,
    ).toBe('NOT_APPROVED');
  });
});

describe('transaction statuses', () => {
  it('recognizes the gateway statuses', () => {
    expect(isTransactionStatus('APPROVED')).toBe(true);
    expect(isTransactionStatus('REFUNDED')).toBe(false);
  });

  it('only PENDING is not final', () => {
    expect(isFinalStatus('PENDING')).toBe(false);
    expect(isFinalStatus('ERROR')).toBe(true);
  });
});
