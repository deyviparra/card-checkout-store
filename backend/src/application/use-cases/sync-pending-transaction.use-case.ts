import { err, ok, type Result } from '../../domain/shared/result.js';
import { isFinalStatus } from '../../domain/transaction/transaction-status.js';
import {
  transactionNotFound,
  type TransactionNotFoundError,
} from '../errors.js';
import type { PaymentGateway } from '../ports/payment-gateway.port.js';
import type { AppLogger, Clock } from '../ports/system.port.js';
import type { UnitOfWork } from '../ports/unit-of-work.port.js';
import { settlePayment } from '../settle-payment.js';
import {
  GetTransactionUseCase,
  type TransactionWithDelivery,
} from './transaction-delivery.use-cases.js';

export const DEFAULT_STATUS_CHECK_AFTER_MS = 10_000;
export const DEFAULT_STATUS_CHECK_COOLDOWN_MS = 5_000;

/** Cap the in-memory throttle table so long-running processes never accumulate old ids. */
const MAX_TRACKED_TRANSACTIONS = 1_000;

export interface SyncPendingTransactionDependencies {
  readonly getTransaction: GetTransactionUseCase;
  readonly unitOfWork: UnitOfWork;
  readonly gateway: PaymentGateway;
  readonly clock: Clock;
  readonly logger: AppLogger;
  /** Wait this long after creation before asking the gateway, so webhooks get the first chance. */
  readonly checkAfterMs: number;
  /** Minimum interval between two gateway lookups for the same transaction id. */
  readonly cooldownMs: number;
}

/**
 * Reads a transaction and, if it has been PENDING longer than `checkAfterMs`, asks the payment
 * gateway for its current status as a fallback when the webhook did not arrive (for example, on a
 * shared sandbox merchant whose single webhook URL can be overwritten by another client).
 *
 * Final statuses are applied through the same `settlePayment` helper the webhook uses, so stock
 * and delivery stay consistent and a late webhook is safely ignored as ALREADY_FINAL.
 */
export class SyncPendingTransactionUseCase {
  /** Last gateway lookup timestamp (ms) per transaction id, for per-transaction throttling. */
  private readonly lastCheckedAt = new Map<string, number>();

  constructor(private readonly deps: SyncPendingTransactionDependencies) {}

  async execute(
    id: string,
  ): Promise<Result<TransactionWithDelivery, TransactionNotFoundError>> {
    const found = await this.deps.getTransaction.execute(id);
    if (!found.ok) {
      return found;
    }

    const { transaction } = found.value;
    if (transaction.status !== 'PENDING' || !transaction.externalId) {
      return found;
    }

    const nowMs = this.deps.clock.now().getTime();
    if (nowMs - transaction.createdAt.getTime() < this.deps.checkAfterMs) {
      return found;
    }
    if (this.isThrottled(transaction.id, nowMs)) {
      return found;
    }

    // Record the attempt before the network call so concurrent polls or gateway errors still cool down.
    this.rememberCheck(transaction.id, nowMs);

    const remote = await this.deps.gateway.getPayment(transaction.externalId);
    if (!remote.ok) {
      this.deps.logger.warn(
        `Payment status fallback failed for transaction ${transaction.id}: ${remote.error.code} (${remote.error.message})`,
      );
      return found;
    }
    if (!isFinalStatus(remote.value.status)) {
      return found;
    }

    const settled = await this.deps.unitOfWork.run(async (repositories) => {
      // Re-read inside the database transaction: a webhook may have finalized the payment while we waited on HTTP.
      const current = await repositories.transactions.findById(transaction.id);
      if (!current) {
        return err(transactionNotFound(transaction.id));
      }
      return ok(
        await settlePayment(repositories, current, {
          status: remote.value.status,
          amountInCents: remote.value.amountInCents,
          message: remote.value.statusMessage,
          receivedAt: this.deps.clock.now(),
        }),
      );
    });
    if (!settled.ok) {
      return err(settled.error);
    }

    const { outcome, delivery: updatedDelivery } = settled.value;
    if (outcome.kind === 'UNCHANGED' && outcome.reason === 'AMOUNT_MISMATCH') {
      this.deps.logger.warn(
        `Payment status fallback ignored for transaction ${transaction.id}: amount mismatch`,
      );
    }
    if (isFinalStatus(outcome.transaction.status)) {
      this.lastCheckedAt.delete(transaction.id);
    }
    return ok({
      transaction: outcome.transaction,
      delivery: updatedDelivery,
    });
  }

  private isThrottled(transactionId: string, nowMs: number): boolean {
    const previous = this.lastCheckedAt.get(transactionId);
    return previous !== undefined && nowMs - previous < this.deps.cooldownMs;
  }

  private rememberCheck(transactionId: string, nowMs: number): void {
    if (this.lastCheckedAt.size >= MAX_TRACKED_TRANSACTIONS) {
      for (const [id, checkedAt] of this.lastCheckedAt) {
        if (nowMs - checkedAt >= this.deps.cooldownMs) {
          this.lastCheckedAt.delete(id);
        }
      }
    }
    this.lastCheckedAt.set(transactionId, nowMs);
  }
}
