import type { DomainError } from '../../domain/shared/domain-error.js';
import type { Cents } from '../../domain/shared/money.js';
import type { Result } from '../../domain/shared/result.js';

/** A signed `transaction.updated` event from the gateway, already verified and parsed. */
export interface PaymentEvent {
  readonly eventType: string;
  readonly externalId: string;
  readonly reference: string;
  /** Raw status text; the use case checks it with isTransactionStatus. */
  readonly status: string;
  readonly amountInCents: Cents;
  readonly statusMessage: string | null;
  /** Unique per event: used to ignore repeated deliveries. */
  readonly checksum: string;
  readonly sentAt: Date;
}

export type InvalidPaymentEventError =
  DomainError<'INVALID_EVENT_SIGNATURE'> | DomainError<'INVALID_EVENT_PAYLOAD'>;

export interface PaymentEventVerifier {
  verify(
    body: unknown,
    checksumHeader: string | undefined,
  ): Result<PaymentEvent, InvalidPaymentEventError>;
}
