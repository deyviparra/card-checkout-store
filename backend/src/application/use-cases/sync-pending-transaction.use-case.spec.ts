import { jest } from '@jest/globals';
import { command, setup } from '../../../test/support/fixtures.js';
import { err, ok } from '../../domain/shared/result.js';
import type { TransactionStatus } from '../../domain/transaction/transaction-status.js';
import type { AppLogger } from '../ports/system.port.js';
import { HandlePaymentEventUseCase } from './handle-payment-event.use-case.js';
import { SyncPendingTransactionUseCase } from './sync-pending-transaction.use-case.js';
import { GetTransactionUseCase } from './transaction-delivery.use-cases.js';

describe('SyncPendingTransactionUseCase', () => {
  async function createPending(options?: {
    checkAfterMs?: number;
    cooldownMs?: number;
  }) {
    const context = setup();
    const created = await context.createTransaction.execute(command());
    if (!created.ok) throw new Error('expected a pending transaction');

    const warn = jest.fn<(message: string) => void>();
    const logger: AppLogger = { warn };
    const getTransaction = new GetTransactionUseCase(
      context.store.transactions,
      context.store.deliveries,
    );
    const useCase = new SyncPendingTransactionUseCase({
      getTransaction,
      unitOfWork: context.unitOfWork,
      gateway: context.gateway,
      clock: context.clock,
      logger,
      checkAfterMs: options?.checkAfterMs ?? 10_000,
      cooldownMs: options?.cooldownMs ?? 5_000,
    });

    const advanceMs = (ms: number) => {
      context.clock.current = new Date(context.clock.current.getTime() + ms);
    };

    return {
      ...context,
      ...created.value,
      warn,
      useCase,
      advanceMs,
    };
  }

  function gatewayReturns(
    status: TransactionStatus,
    overrides: {
      amountInCents?: number;
      statusMessage?: string | null;
      externalId?: string;
      reference?: string;
    } = {},
  ) {
    return ok({
      externalId: overrides.externalId ?? 'ext-REF-2',
      reference: overrides.reference ?? 'REF-2',
      status,
      amountInCents: overrides.amountInCents ?? 12_550_000,
      statusMessage: overrides.statusMessage ?? null,
    });
  }

  it('returns TRANSACTION_NOT_FOUND without calling the gateway', async () => {
    const { useCase, gateway } = await createPending();

    const result = await useCase.execute('missing');

    expect(result).toEqual(
      err({
        code: 'TRANSACTION_NOT_FOUND',
        message: 'Transaction not found: missing',
      }),
    );
    expect(gateway.getPayment).not.toHaveBeenCalled();
  });

  it('does not ask the gateway when the transaction is still too recent', async () => {
    const { useCase, transaction, gateway, advanceMs } = await createPending();
    advanceMs(9_999);

    const result = await useCase.execute(transaction.id);

    expect(result.ok && result.value.transaction.status).toBe('PENDING');
    expect(gateway.getPayment).not.toHaveBeenCalled();
  });

  it('does not ask the gateway when the transaction has no externalId yet', async () => {
    const { useCase, store, transaction, gateway, advanceMs } =
      await createPending();
    await store.transactions.save({ ...transaction, externalId: null });
    advanceMs(15_000);

    const result = await useCase.execute(transaction.id);

    expect(result.ok && result.value.transaction.status).toBe('PENDING');
    expect(gateway.getPayment).not.toHaveBeenCalled();
  });

  it('reconciles a PENDING payment to APPROVED, keeps stock deducted and readies delivery', async () => {
    const { useCase, store, transaction, gateway, advanceMs } =
      await createPending();
    expect(store.stockOf('a')).toBe(3);
    expect(store.stockOf('b')).toBe(2);

    gateway.getPayment.mockResolvedValueOnce(
      gatewayReturns('APPROVED', {
        externalId: transaction.externalId ?? '',
        reference: transaction.reference,
        amountInCents: transaction.totalInCents,
      }),
    );
    advanceMs(10_000);

    const result = await useCase.execute(transaction.id);

    expect(gateway.getPayment).toHaveBeenCalledTimes(1);
    expect(gateway.getPayment).toHaveBeenCalledWith(transaction.externalId);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.transaction.status).toBe('APPROVED');
    expect(result.value.transaction.finalizedAt).toEqual(
      new Date('2026-12-18T10:00:10Z'),
    );
    expect(result.value.delivery.status).toBe('READY_TO_SHIP');
    expect(store.stockOf('a')).toBe(3);
    expect(store.stockOf('b')).toBe(2);
  });

  it.each(['DECLINED', 'VOIDED', 'ERROR'] as const)(
    'reconciles a PENDING payment to %s, releases stock and cancels delivery',
    async (finalStatus) => {
      const { useCase, store, transaction, gateway, advanceMs } =
        await createPending();
      gateway.getPayment.mockResolvedValueOnce(
        gatewayReturns(finalStatus, {
          externalId: transaction.externalId ?? '',
          reference: transaction.reference,
          amountInCents: transaction.totalInCents,
          statusMessage: 'Declined by issuer',
        }),
      );
      advanceMs(12_000);

      const result = await useCase.execute(transaction.id);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.transaction.status).toBe(finalStatus);
      expect(result.value.transaction.statusMessage).toBe('Declined by issuer');
      expect(result.value.delivery.status).toBe('CANCELLED');
      // Reserved stock (2 of a, 1 of b) goes back to the original 5 and 3.
      expect(store.stockOf('a')).toBe(5);
      expect(store.stockOf('b')).toBe(3);
    },
  );

  it('keeps the transaction PENDING when the gateway also reports PENDING', async () => {
    const { useCase, unitOfWork, transaction, gateway, advanceMs } =
      await createPending();
    const commitsBefore = unitOfWork.commits;
    gateway.getPayment.mockResolvedValueOnce(
      gatewayReturns('PENDING', {
        externalId: transaction.externalId ?? '',
        reference: transaction.reference,
        amountInCents: transaction.totalInCents,
      }),
    );
    advanceMs(10_000);

    const result = await useCase.execute(transaction.id);

    expect(result.ok && result.value.transaction.status).toBe('PENDING');
    expect(gateway.getPayment).toHaveBeenCalledTimes(1);
    expect(unitOfWork.commits).toBe(commitsBefore);
  });

  it('returns the stored PENDING transaction and warns when the gateway fails', async () => {
    const { useCase, transaction, gateway, warn, advanceMs } =
      await createPending();
    gateway.getPayment.mockResolvedValueOnce(
      err({
        code: 'PAYMENT_GATEWAY_UNAVAILABLE',
        message: 'The payment gateway could not be reached',
      }),
    );
    advanceMs(10_000);

    const result = await useCase.execute(transaction.id);

    expect(result.ok && result.value.transaction.status).toBe('PENDING');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(transaction.id));
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('PAYMENT_GATEWAY_UNAVAILABLE'),
    );
  });

  it('does not call the gateway when the transaction is already final', async () => {
    const { useCase, transaction, gateway, advanceMs } = await createPending();
    gateway.getPayment.mockResolvedValueOnce(
      gatewayReturns('APPROVED', {
        externalId: transaction.externalId ?? '',
        reference: transaction.reference,
        amountInCents: transaction.totalInCents,
      }),
    );
    advanceMs(10_000);

    await useCase.execute(transaction.id);
    advanceMs(30_000);
    const second = await useCase.execute(transaction.id);

    expect(second.ok && second.value.transaction.status).toBe('APPROVED');
    expect(gateway.getPayment).toHaveBeenCalledTimes(1);
  });

  it('throttles gateway lookups per transaction within the cooldown window', async () => {
    const { useCase, createTransaction, transaction, gateway, advanceMs } =
      await createPending({ checkAfterMs: 10_000, cooldownMs: 5_000 });

    const secondCreated = await createTransaction.execute(
      command({
        idempotencyKey: 'key-2',
        items: [{ productId: 'a', quantity: 1 }],
      }),
    );
    if (!secondCreated.ok) throw new Error('expected second transaction');
    const other = secondCreated.value.transaction;

    gateway.getPayment.mockResolvedValue(
      gatewayReturns('PENDING', {
        amountInCents: transaction.totalInCents,
      }),
    );

    advanceMs(10_000);
    await useCase.execute(transaction.id);
    expect(gateway.getPayment).toHaveBeenCalledTimes(1);

    // Poll 2 seconds later for the same id: throttled.
    advanceMs(2_000);
    await useCase.execute(transaction.id);
    expect(gateway.getPayment).toHaveBeenCalledTimes(1);

    // A different transaction id is not throttled by the first one.
    await useCase.execute(other.id);
    expect(gateway.getPayment).toHaveBeenCalledTimes(2);

    // After the 5s cooldown expires for the first transaction, it checks again.
    advanceMs(3_000);
    await useCase.execute(transaction.id);
    expect(gateway.getPayment).toHaveBeenCalledTimes(3);
  });

  it('ignores an APPROVED response with a mismatched amount and logs a warning', async () => {
    const { useCase, store, transaction, gateway, warn, advanceMs } =
      await createPending();
    gateway.getPayment.mockResolvedValueOnce(
      gatewayReturns('APPROVED', {
        externalId: transaction.externalId ?? '',
        reference: transaction.reference,
        amountInCents: transaction.totalInCents - 100,
      }),
    );
    advanceMs(10_000);

    const result = await useCase.execute(transaction.id);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.transaction.status).toBe('PENDING');
    expect(result.value.delivery.status).toBe('PENDING_PAYMENT');
    expect(store.stockOf('a')).toBe(3);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('amount mismatch'),
    );
  });

  it('stays idempotent if a webhook arrives after fallback already declined the payment', async () => {
    const {
      useCase,
      store,
      unitOfWork,
      clock,
      transaction,
      gateway,
      advanceMs,
    } = await createPending();
    gateway.getPayment.mockResolvedValueOnce(
      gatewayReturns('DECLINED', {
        externalId: transaction.externalId ?? '',
        reference: transaction.reference,
        amountInCents: transaction.totalInCents,
      }),
    );
    advanceMs(10_000);

    const synced = await useCase.execute(transaction.id);
    expect(synced.ok && synced.value.transaction.status).toBe('DECLINED');
    expect(store.stockOf('a')).toBe(5);
    expect(store.stockOf('b')).toBe(3);

    // Late webhook arrives for the same declined payment: must ignore and never double-release stock.
    const webhook = new HandlePaymentEventUseCase({
      verifier: {
        verify: () =>
          ok({
            eventType: 'transaction.updated',
            externalId: transaction.externalId ?? '',
            reference: transaction.reference,
            status: 'DECLINED',
            amountInCents: transaction.totalInCents,
            statusMessage: 'Declined',
            checksum: 'late-checksum',
            sentAt: clock.now(),
          }),
      },
      unitOfWork,
      clock,
    });

    const handled = await webhook.execute({
      body: {},
      checksumHeader: 'late-checksum',
    });

    expect(handled).toEqual(
      ok({
        handled: 'IGNORED',
        reason: 'ALREADY_FINAL',
        transactionId: transaction.id,
      }),
    );
    expect(store.stockOf('a')).toBe(5);
    expect(store.stockOf('b')).toBe(3);
  });

  it('re-reads inside the unit of work if a webhook finalizes while getPayment is in flight', async () => {
    const {
      useCase,
      store,
      unitOfWork,
      clock,
      transaction,
      gateway,
      advanceMs,
    } = await createPending();

    const webhook = new HandlePaymentEventUseCase({
      verifier: {
        verify: () =>
          ok({
            eventType: 'transaction.updated',
            externalId: transaction.externalId ?? '',
            reference: transaction.reference,
            status: 'DECLINED',
            amountInCents: transaction.totalInCents,
            statusMessage: 'Declined via webhook',
            checksum: 'in-flight-checksum',
            sentAt: clock.now(),
          }),
      },
      unitOfWork,
      clock,
    });

    gateway.getPayment.mockImplementationOnce(async () => {
      // Simulate the webhook arriving and committing while the HTTP lookup is still running.
      await webhook.execute({
        body: {},
        checksumHeader: 'in-flight-checksum',
      });
      return gatewayReturns('DECLINED', {
        externalId: transaction.externalId ?? '',
        reference: transaction.reference,
        amountInCents: transaction.totalInCents,
        statusMessage: 'Declined via fallback',
      });
    });

    advanceMs(10_000);
    const result = await useCase.execute(transaction.id);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.transaction.status).toBe('DECLINED');
    expect(result.value.transaction.statusMessage).toBe('Declined via webhook');
    // Stock was released exactly once (by the webhook), not twice.
    expect(store.stockOf('a')).toBe(5);
    expect(store.stockOf('b')).toBe(3);
  });
});
