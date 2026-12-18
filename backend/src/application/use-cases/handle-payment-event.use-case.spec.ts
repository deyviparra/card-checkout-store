import { jest } from '@jest/globals';
import { command, setup } from '../../../test/support/fixtures.js';
import type {
  PaymentEvent,
  PaymentEventVerifier,
} from '../ports/payment-event-verifier.port.js';
import { err, ok } from '../../domain/shared/result.js';
import type { Transaction } from '../../domain/transaction/transaction.js';
import { HandlePaymentEventUseCase } from './handle-payment-event.use-case.js';

/** A verifier that accepts every body and returns it as the event: signatures are tested in the adapter. */
const trustingVerifier: PaymentEventVerifier = {
  verify: (body) => ok(body as PaymentEvent),
};

async function pendingPayment() {
  const context = setup();
  const created = await context.createTransaction.execute(command());
  if (!created.ok) throw new Error('expected a pending payment');
  const handler = new HandlePaymentEventUseCase({
    verifier: trustingVerifier,
    unitOfWork: context.unitOfWork,
    clock: context.clock,
  });
  return { ...context, handler, transaction: created.value.transaction };
}

function eventFor(
  transaction: Transaction,
  overrides: Partial<PaymentEvent> = {},
): PaymentEvent {
  return {
    eventType: 'transaction.updated',
    externalId: transaction.externalId ?? 'ext-unknown',
    reference: transaction.reference,
    status: 'APPROVED',
    amountInCents: transaction.totalInCents,
    statusMessage: null,
    checksum: 'checksum-1',
    sentAt: new Date('2026-12-18T10:00:03Z'),
    ...overrides,
  };
}

const handle = (handler: HandlePaymentEventUseCase, event: PaymentEvent) =>
  handler.execute({ body: event, checksumHeader: event.checksum });

describe('HandlePaymentEventUseCase', () => {
  it('approves the payment: stock stays sold and the delivery is ready to ship', async () => {
    const { store, handler, transaction } = await pendingPayment();

    const result = await handle(handler, eventFor(transaction));

    expect(result).toEqual(
      ok({
        handled: 'PROCESSED',
        outcome: 'APPROVED',
        transactionId: transaction.id,
      }),
    );
    expect((await store.transactions.findById(transaction.id))?.status).toBe(
      'APPROVED',
    );
    expect(
      (await store.deliveries.findByTransactionId(transaction.id))?.status,
    ).toBe('READY_TO_SHIP');
    expect(store.stockOf('a')).toBe(3);
  });

  it('declines the payment: stock goes back and the delivery is cancelled', async () => {
    const { store, handler, transaction } = await pendingPayment();

    const result = await handle(
      handler,
      eventFor(transaction, { status: 'DECLINED', statusMessage: 'No funds' }),
    );

    expect(result.ok && result.value).toMatchObject({
      handled: 'PROCESSED',
      outcome: 'NOT_APPROVED',
    });
    expect(await store.transactions.findById(transaction.id)).toMatchObject({
      status: 'DECLINED',
      statusMessage: 'No funds',
    });
    expect(
      (await store.deliveries.findByTransactionId(transaction.id))?.status,
    ).toBe('CANCELLED');
    expect(store.stockOf('a')).toBe(5);
    expect(store.stockOf('b')).toBe(3);
  });

  it('ignores the same event delivered twice', async () => {
    const { store, handler, transaction } = await pendingPayment();
    const declined = eventFor(transaction, { status: 'DECLINED' });
    await handle(handler, declined);

    const again = await handle(handler, declined);

    expect(again).toEqual(
      ok({
        handled: 'IGNORED',
        reason: 'DUPLICATE_EVENT',
        transactionId: null,
      }),
    );
    expect(store.stockOf('a')).toBe(5); // released once, not twice
  });

  it('ignores a different event once the payment is final', async () => {
    const { handler, transaction } = await pendingPayment();
    await handle(handler, eventFor(transaction));

    const late = await handle(
      handler,
      eventFor(transaction, { status: 'DECLINED', checksum: 'checksum-2' }),
    );

    expect(late).toEqual(
      ok({
        handled: 'IGNORED',
        reason: 'ALREADY_FINAL',
        transactionId: transaction.id,
      }),
    );
  });

  it('finds the payment by reference when the gateway id is not saved yet, and saves it', async () => {
    const { store, handler, transaction } = await pendingPayment();
    await store.transactions.save({ ...transaction, externalId: null });

    const result = await handle(
      handler,
      eventFor(transaction, { externalId: 'ext-from-event' }),
    );

    expect(result.ok && result.value.handled).toBe('PROCESSED');
    expect(
      (await store.transactions.findById(transaction.id))?.externalId,
    ).toBe('ext-from-event');
  });

  it.each([
    ['UNSUPPORTED_EVENT', { eventType: 'token.updated' }],
    ['UNKNOWN_TRANSACTION', { externalId: 'other', reference: 'other' }],
    ['UNKNOWN_STATUS', { status: 'REFUNDED' }],
    ['AMOUNT_MISMATCH', { amountInCents: 1 }],
  ] as const)('ignores %s', async (reason, overrides) => {
    const { store, handler, transaction } = await pendingPayment();

    const result = await handle(handler, eventFor(transaction, overrides));

    expect(result.ok && result.value).toMatchObject({
      handled: 'IGNORED',
      reason,
    });
    expect((await store.transactions.findById(transaction.id))?.status).toBe(
      'PENDING',
    );
  });

  it('returns the verifier error for an invalid signature', async () => {
    const { unitOfWork, clock } = setup();
    const verify = jest.fn<PaymentEventVerifier['verify']>(() =>
      err({ code: 'INVALID_EVENT_SIGNATURE', message: 'Bad checksum' }),
    );
    const handler = new HandlePaymentEventUseCase({
      verifier: { verify },
      unitOfWork,
      clock,
    });

    const result = await handler.execute({ body: {}, checksumHeader: 'bad' });

    expect(result).toEqual(
      err({ code: 'INVALID_EVENT_SIGNATURE', message: 'Bad checksum' }),
    );
    expect(verify).toHaveBeenCalledWith({}, 'bad');
  });

  it('treats a pending payment whose delivery already moved as corrupted data', async () => {
    const { store, handler, transaction } = await pendingPayment();
    const delivery = await store.deliveries.findByTransactionId(transaction.id);
    await store.deliveries.save({ ...delivery!, status: 'CANCELLED' });

    await expect(handle(handler, eventFor(transaction))).rejects.toThrow(
      /cannot go from CANCELLED/,
    );
    expect((await store.transactions.findById(transaction.id))?.status).toBe(
      'PENDING',
    );
  });

  it('does not record the event when applying it fails, so the retry can succeed', async () => {
    const { store, handler, transaction } = await pendingPayment();
    store.state.deliveries.clear();
    const event = eventFor(transaction);

    await expect(handle(handler, event)).rejects.toThrow(/has no delivery/);
    expect(store.state.eventChecksums.has(event.checksum)).toBe(false);
  });
});
