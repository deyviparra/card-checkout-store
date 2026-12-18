import { err, ok, type Result } from '../../domain/shared/result.js';
import type {
  PaymentOutcome,
  Transaction,
} from '../../domain/transaction/transaction.js';
import { isTransactionStatus } from '../../domain/transaction/transaction-status.js';
import type {
  InvalidPaymentEventError,
  PaymentEvent,
  PaymentEventVerifier,
} from '../ports/payment-event-verifier.port.js';
import type { Repositories } from '../ports/repositories.port.js';
import type { Clock } from '../ports/system.port.js';
import type { UnitOfWork } from '../ports/unit-of-work.port.js';
import { settlePayment } from '../settle-payment.js';

export interface HandlePaymentEventCommand {
  readonly body: unknown;
  readonly checksumHeader: string | undefined;
}

type IgnoredReason =
  | 'DUPLICATE_EVENT'
  | 'UNSUPPORTED_EVENT'
  | 'UNKNOWN_TRANSACTION'
  | 'UNKNOWN_STATUS'
  | Extract<PaymentOutcome, { kind: 'UNCHANGED' }>['reason'];

/**
 * Every valid event gets HTTP 200, even when we ignore it: otherwise the gateway keeps retrying an
 * event we already decided not to apply. The reason is returned so the HTTP layer can log it.
 */
export type PaymentEventHandling =
  | {
      readonly handled: 'PROCESSED';
      readonly outcome: 'APPROVED' | 'NOT_APPROVED';
      readonly transactionId: string;
    }
  | {
      readonly handled: 'IGNORED';
      readonly reason: IgnoredReason;
      readonly transactionId: string | null;
    };

export interface HandlePaymentEventDependencies {
  readonly verifier: PaymentEventVerifier;
  readonly unitOfWork: UnitOfWork;
  readonly clock: Clock;
}

const SUPPORTED_EVENT = 'transaction.updated';

/** Webhook from the payment gateway: the final status of a payment arrives here (D-008, DISENO §9). */
export class HandlePaymentEventUseCase {
  constructor(private readonly deps: HandlePaymentEventDependencies) {}

  async execute(
    command: HandlePaymentEventCommand,
  ): Promise<Result<PaymentEventHandling, InvalidPaymentEventError>> {
    const verified = this.deps.verifier.verify(
      command.body,
      command.checksumHeader,
    );
    if (!verified.ok) {
      return err(verified.error);
    }
    const event = verified.value;

    // Recording the event and applying it share one database transaction: if applying fails, the
    // event is not recorded either, and the gateway's retry gets a second chance.
    return this.deps.unitOfWork.run(async (repositories) =>
      ok(await this.apply(repositories, event)),
    );
  }

  private async apply(
    repositories: Repositories,
    event: PaymentEvent,
  ): Promise<PaymentEventHandling> {
    const receivedAt = this.deps.clock.now();

    const isNew = await repositories.paymentEvents.recordIfNew(
      event,
      receivedAt,
    );
    if (!isNew) {
      return {
        handled: 'IGNORED',
        reason: 'DUPLICATE_EVENT',
        transactionId: null,
      };
    }
    if (event.eventType !== SUPPORTED_EVENT) {
      return {
        handled: 'IGNORED',
        reason: 'UNSUPPORTED_EVENT',
        transactionId: null,
      };
    }

    const transaction = await this.findTransaction(repositories, event);
    if (!transaction) {
      return {
        handled: 'IGNORED',
        reason: 'UNKNOWN_TRANSACTION',
        transactionId: null,
      };
    }
    if (!isTransactionStatus(event.status)) {
      return {
        handled: 'IGNORED',
        reason: 'UNKNOWN_STATUS',
        transactionId: transaction.id,
      };
    }

    const { outcome } = await settlePayment(
      repositories,
      {
        ...transaction,
        externalId: transaction.externalId ?? event.externalId,
      },
      {
        status: event.status,
        amountInCents: event.amountInCents,
        message: event.statusMessage,
        receivedAt,
      },
    );

    return outcome.kind === 'UNCHANGED'
      ? {
          handled: 'IGNORED',
          reason: outcome.reason,
          transactionId: transaction.id,
        }
      : {
          handled: 'PROCESSED',
          outcome: outcome.kind,
          transactionId: transaction.id,
        };
  }

  /**
   * By the gateway id first. The event can arrive before we saved that id (the webhook can be faster
   * than the answer to our own request), so the reference we generated is the fallback.
   */
  private async findTransaction(
    repositories: Repositories,
    event: PaymentEvent,
  ): Promise<Transaction | null> {
    return (
      (await repositories.transactions.findByExternalId(event.externalId)) ??
      (await repositories.transactions.findByReference(event.reference))
    );
  }
}
