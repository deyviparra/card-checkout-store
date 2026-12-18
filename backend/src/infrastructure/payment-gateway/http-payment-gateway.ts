import { createHash } from 'node:crypto';
import type {
  GatewayPayment,
  PaymentGateway,
  PaymentGatewayError,
  PaymentRequest,
} from '../../application/ports/payment-gateway.port.js';
import type { Cents, Currency } from '../../domain/shared/money.js';
import { err, ok, type Result } from '../../domain/shared/result.js';
import { isTransactionStatus } from '../../domain/transaction/transaction-status.js';
import { isRecord } from './json-shape.js';

export interface HttpPaymentGatewayConfig {
  readonly apiUrl: string;
  /** Secret: authorizes the charge. Never logged nor returned. */
  readonly privateKey: string;
  /** Secret: signs each payment so nobody can change the amount on the way. */
  readonly integritySecret: string;
  readonly timeoutMs: number;
}

type FetchFn = typeof fetch;
type GatewayResult = Result<GatewayPayment, PaymentGatewayError>;

/**
 * Integrity signature the gateway requires on every new payment:
 * SHA-256 (lowercase hex) of reference + amount in cents + currency + integrity secret, with no separators.
 */
export function integritySignature(
  reference: string,
  amountInCents: Cents,
  currency: Currency,
  integritySecret: string,
): string {
  return createHash('sha256')
    .update(`${reference}${amountInCents}${currency}${integritySecret}`)
    .digest('hex');
}

/**
 * Talks to the payment gateway's REST API. Expected failures (network, timeout, 4xx, 5xx, odd answers)
 * come back as `err(...)`, never as exceptions, so the use case can decide what to do with them.
 */
export class HttpPaymentGateway implements PaymentGateway {
  constructor(
    private readonly config: HttpPaymentGatewayConfig,
    // Injected so tests can stub the network.
    private readonly fetchFn: FetchFn = fetch,
  ) {}

  createPayment(request: PaymentRequest): Promise<GatewayResult> {
    const body = {
      amount_in_cents: request.amountInCents,
      currency: request.currency,
      reference: request.reference,
      signature: integritySignature(
        request.reference,
        request.amountInCents,
        request.currency,
        this.config.integritySecret,
      ),
      customer_email: request.customerEmail,
      acceptance_token: request.acceptanceToken,
      accept_personal_auth: request.personalDataAuthToken,
      payment_method: {
        type: 'CARD',
        token: request.cardToken,
        installments: request.installments,
      },
    };
    return this.send('/transactions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.privateKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  }

  getPayment(externalId: string): Promise<GatewayResult> {
    return this.send(`/transactions/${encodeURIComponent(externalId)}`, {
      method: 'GET',
    });
  }

  private async send(path: string, init: RequestInit): Promise<GatewayResult> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.config.apiUrl}${path}`, {
        ...init,
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
    } catch (error) {
      // The error may echo the request, so only its kind is reported.
      return err(
        unavailable(
          isTimeout(error)
            ? `The payment gateway did not answer within ${this.config.timeoutMs} ms`
            : 'The payment gateway could not be reached',
        ),
      );
    }

    const body = await readJson(response);
    if (response.status >= 500) {
      return err(
        unavailable(`The payment gateway failed (HTTP ${response.status})`),
      );
    }
    if (!response.ok) {
      return err({
        code: 'PAYMENT_GATEWAY_REJECTED',
        message:
          gatewayErrorMessage(body) ??
          `The payment gateway rejected the request (HTTP ${response.status})`,
      });
    }
    return toGatewayPayment(body);
  }
}

function unavailable(message: string): PaymentGatewayError {
  return { code: 'PAYMENT_GATEWAY_UNAVAILABLE', message };
}

/**
 * AbortSignal.timeout aborts the request with a DOMException named TimeoutError.
 * Checked by name: a DOMException is not always `instanceof Error`.
 */
function isTimeout(error: unknown): boolean {
  return isRecord(error) && error.name === 'TimeoutError';
}

/** The parsed body, or undefined when it is not valid JSON. */
async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

/**
 * The gateway explains a 4xx as `{ error: { reason } }` or, for validation errors,
 * `{ error: { messages: { field: ['...'] } } }`.
 */
function gatewayErrorMessage(body: unknown): string | undefined {
  if (!isRecord(body) || !isRecord(body.error)) return undefined;
  const { reason, messages } = body.error;
  if (typeof reason === 'string') return reason;
  if (!isRecord(messages)) return undefined;

  const lines = Object.entries(messages)
    .filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]))
    .map(([field, texts]) => `${field}: ${texts.join(', ')}`);
  return lines.length > 0 ? lines.join('; ') : undefined;
}

/** A 2xx answer we cannot read is not trusted: the payment state is unknown, so it counts as unavailable. */
function toGatewayPayment(body: unknown): GatewayResult {
  const data = isRecord(body) ? body.data : undefined;
  if (
    !isRecord(data) ||
    typeof data.id !== 'string' ||
    typeof data.reference !== 'string' ||
    typeof data.status !== 'string' ||
    !Number.isSafeInteger(data.amount_in_cents)
  ) {
    return err(
      unavailable('The payment gateway sent a response we could not read'),
    );
  }
  if (!isTransactionStatus(data.status)) {
    return err(
      unavailable(
        `The payment gateway sent an unknown payment status: ${data.status}`,
      ),
    );
  }
  return ok({
    externalId: data.id,
    reference: data.reference,
    status: data.status,
    amountInCents: data.amount_in_cents as Cents,
    statusMessage:
      typeof data.status_message === 'string' ? data.status_message : null,
  });
}
