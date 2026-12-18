import {
  changeDeliveryStatus,
  type Delivery,
  type DeliveryStatus,
} from '../domain/delivery/delivery.js';
import {
  applyPaymentUpdate,
  type PaymentOutcome,
  type PaymentUpdate,
  type Transaction,
} from '../domain/transaction/transaction.js';
import type { Repositories } from './ports/repositories.port.js';

export interface Settlement {
  readonly outcome: PaymentOutcome;
  readonly delivery: Delivery;
}

/**
 * Applies a payment status to a transaction and its side effects (DISENO §5). Call it inside a unit
 * of work, so the transaction, the stock and the delivery change together or not at all.
 *
 * - APPROVED: the reserved stock stays sold; the delivery becomes READY_TO_SHIP.
 * - NOT_APPROVED: the reserved stock goes back; the delivery is CANCELLED.
 * - UNCHANGED: only the transaction is saved again (it may carry a new gateway id).
 */
export async function settlePayment(
  repositories: Repositories,
  transaction: Transaction,
  update: PaymentUpdate,
): Promise<Settlement> {
  const delivery = await repositories.deliveries.findByTransactionId(
    transaction.id,
  );
  if (!delivery) {
    // Every transaction is saved together with its delivery, so this means corrupted data.
    throw new Error(`Transaction ${transaction.id} has no delivery`);
  }

  const outcome = applyPaymentUpdate(transaction, update);
  await repositories.transactions.save(outcome.transaction);

  if (outcome.kind === 'UNCHANGED') {
    return { outcome, delivery };
  }

  if (outcome.kind === 'NOT_APPROVED') {
    await repositories.products.releaseStock(outcome.transaction.items);
  }

  const nextStatus: DeliveryStatus =
    outcome.kind === 'APPROVED' ? 'READY_TO_SHIP' : 'CANCELLED';
  const moved = changeDeliveryStatus(delivery, nextStatus, update.receivedAt);
  if (!moved.ok) {
    // A pending payment always has a PENDING_PAYMENT delivery; anything else is corrupted data.
    throw new Error(moved.error.message);
  }
  await repositories.deliveries.save(moved.value);

  return { outcome, delivery: moved.value };
}
