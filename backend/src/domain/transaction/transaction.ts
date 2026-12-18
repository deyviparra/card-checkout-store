import type { PricedOrder } from '../pricing/pricing.js';
import { CURRENCY, type Cents, type Currency } from '../shared/money.js';
import { isFinalStatus, type TransactionStatus } from './transaction-status.js';

export interface TransactionItem {
  readonly productId: string;
  readonly quantity: number;
  /** Frozen price: if the product price changes tomorrow, this purchase does not. */
  readonly unitPriceInCents: Cents;
}

export interface CardSummary {
  readonly brand: string;
  readonly lastFour: string;
}

export interface Transaction {
  readonly id: string;
  /** Our unique reference, sent to the payment gateway. */
  readonly reference: string;
  /** Same key → same transaction: a double click or a refresh does not pay twice (D-017). */
  readonly idempotencyKey: string;
  readonly customerId: string;
  readonly status: TransactionStatus;
  readonly items: readonly TransactionItem[];
  readonly subtotalInCents: Cents;
  readonly baseFeeInCents: Cents;
  readonly deliveryFeeInCents: Cents;
  readonly totalInCents: Cents;
  readonly currency: Currency;
  /** Id in the payment gateway, known once the gateway accepts the payment. */
  readonly externalId: string | null;
  /** Only what the receipt shows. The card number and CVC never reach the backend. */
  readonly card: CardSummary;
  readonly statusMessage: string | null;
  readonly createdAt: Date;
  readonly finalizedAt: Date | null;
}

export interface NewTransaction {
  readonly id: string;
  readonly reference: string;
  readonly idempotencyKey: string;
  readonly customerId: string;
  readonly order: PricedOrder;
  readonly card: CardSummary;
  readonly createdAt: Date;
}

/** A new payment always starts PENDING, with the amounts the backend calculated. */
export function createPendingTransaction(input: NewTransaction): Transaction {
  return {
    id: input.id,
    reference: input.reference,
    idempotencyKey: input.idempotencyKey,
    customerId: input.customerId,
    status: 'PENDING',
    items: input.order.lines.map((line) => ({
      productId: line.productId,
      quantity: line.quantity,
      unitPriceInCents: line.unitPriceInCents,
    })),
    subtotalInCents: input.order.subtotalInCents,
    baseFeeInCents: input.order.baseFeeInCents,
    deliveryFeeInCents: input.order.deliveryFeeInCents,
    totalInCents: input.order.totalInCents,
    currency: CURRENCY,
    externalId: null,
    card: input.card,
    statusMessage: null,
    createdAt: input.createdAt,
    finalizedAt: null,
  };
}

/** A status reported by the payment gateway (webhook, or its answer when we create the payment). */
export interface PaymentUpdate {
  readonly status: TransactionStatus;
  readonly amountInCents: Cents;
  readonly message: string | null;
  readonly receivedAt: Date;
}

/**
 * What the update means for the rest of the order. The use case applies the effects:
 * - APPROVED: the reserved stock stays sold and the delivery becomes READY_TO_SHIP.
 * - NOT_APPROVED (DECLINED, VOIDED, ERROR): the reserved stock goes back and the delivery is CANCELLED.
 * - UNCHANGED: nothing to do; the reason is logged.
 */
export type PaymentOutcome =
  | { readonly kind: 'APPROVED'; readonly transaction: Transaction }
  | { readonly kind: 'NOT_APPROVED'; readonly transaction: Transaction }
  | {
      readonly kind: 'UNCHANGED';
      readonly transaction: Transaction;
      readonly reason: 'ALREADY_FINAL' | 'STILL_PENDING' | 'AMOUNT_MISMATCH';
    };

/**
 * State machine of a payment: PENDING → APPROVED | DECLINED | VOIDED | ERROR, and a final status never
 * changes again. A repeated or late event is not an error: it simply changes nothing.
 */
export function applyPaymentUpdate(
  transaction: Transaction,
  update: PaymentUpdate,
): PaymentOutcome {
  if (isFinalStatus(transaction.status)) {
    return { kind: 'UNCHANGED', transaction, reason: 'ALREADY_FINAL' };
  }
  if (!isFinalStatus(update.status)) {
    return { kind: 'UNCHANGED', transaction, reason: 'STILL_PENDING' };
  }
  // An approval for a different amount is not the payment we asked for: never ship it.
  if (
    update.status === 'APPROVED' &&
    update.amountInCents !== transaction.totalInCents
  ) {
    return { kind: 'UNCHANGED', transaction, reason: 'AMOUNT_MISMATCH' };
  }

  const finalized: Transaction = {
    ...transaction,
    status: update.status,
    statusMessage: update.message,
    finalizedAt: update.receivedAt,
  };
  return {
    kind: update.status === 'APPROVED' ? 'APPROVED' : 'NOT_APPROVED',
    transaction: finalized,
  };
}
