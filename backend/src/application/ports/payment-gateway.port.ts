import type { DomainError } from '../../domain/shared/domain-error.js';
import type { Cents, Currency } from '../../domain/shared/money.js';
import type { Result } from '../../domain/shared/result.js';
import type { TransactionStatus } from '../../domain/transaction/transaction-status.js';

/** What we ask the payment gateway to charge. The card arrives already tokenized by the frontend. */
export interface PaymentRequest {
  readonly reference: string;
  readonly amountInCents: Cents;
  readonly currency: Currency;
  readonly customerEmail: string;
  readonly cardToken: string;
  readonly installments: number;
  /** Single-use tokens proving the customer accepted the gateway's terms and data policy. */
  readonly acceptanceToken: string;
  readonly personalDataAuthToken: string;
}

/** The gateway's view of a payment. */
export interface GatewayPayment {
  readonly externalId: string;
  readonly reference: string;
  readonly status: TransactionStatus;
  readonly amountInCents: Cents;
  readonly statusMessage: string | null;
}

/** The gateway could not be reached, timed out or failed (5xx). Maps to HTTP 502. */
export type PaymentGatewayUnavailableError =
  DomainError<'PAYMENT_GATEWAY_UNAVAILABLE'>;
/** The gateway refused the request (4xx), for example an expired acceptance token. */
export type PaymentGatewayRejectedError =
  DomainError<'PAYMENT_GATEWAY_REJECTED'>;
export type PaymentGatewayError =
  PaymentGatewayUnavailableError | PaymentGatewayRejectedError;

export interface PaymentGateway {
  createPayment(
    request: PaymentRequest,
  ): Promise<Result<GatewayPayment, PaymentGatewayError>>;
  getPayment(
    externalId: string,
  ): Promise<Result<GatewayPayment, PaymentGatewayError>>;
}
