import { createHash, timingSafeEqual } from 'node:crypto';
import type {
  InvalidPaymentEventError,
  PaymentEvent,
  PaymentEventVerifier,
} from '../../application/ports/payment-event-verifier.port.js';
import type { Cents } from '../../domain/shared/money.js';
import { err, ok, type Result } from '../../domain/shared/result.js';
import { isRecord } from './json-shape.js';

export interface ChecksumPaymentEventVerifierConfig {
  /** Secret shared with the gateway, only used to check event checksums. */
  readonly eventsSecret: string;
}

/** The parts of the event body needed to check its checksum. */
interface SignedEnvelope {
  readonly event: string;
  readonly data: Record<string, unknown>;
  readonly properties: readonly string[];
  readonly checksum: string;
  readonly timestamp: number;
  readonly sentAt: Date;
}

const SHA256_HEX = /^[0-9a-f]{64}$/i;

/**
 * Checks that a webhook event really comes from the gateway.
 *
 * Checksum = SHA-256 (hex) of the values at each path in `signature.properties`, read from `data` in
 * the order given, then `timestamp`, then the events secret, all concatenated with no separators.
 * The list of properties is read from the event, not fixed in code, because the gateway may change it.
 */
export class ChecksumPaymentEventVerifier implements PaymentEventVerifier {
  constructor(private readonly config: ChecksumPaymentEventVerifierConfig) {}

  verify(
    body: unknown,
    checksumHeader: string | undefined,
  ): Result<PaymentEvent, InvalidPaymentEventError> {
    return parseEnvelope(body)
      .andThen((envelope) => this.checkSignature(envelope, checksumHeader))
      .andThen(toPaymentEvent);
  }

  private checkSignature(
    envelope: SignedEnvelope,
    checksumHeader: string | undefined,
  ): Result<SignedEnvelope, InvalidPaymentEventError> {
    const values: string[] = [];
    for (const path of envelope.properties) {
      const value = valueAt(envelope.data, path);
      if (typeof value !== 'string' && typeof value !== 'number') {
        return invalidPayload(`Signed property ${path} is missing`);
      }
      values.push(String(value));
    }

    const expected = createHash('sha256')
      .update(
        `${values.join('')}${envelope.timestamp}${this.config.eventsSecret}`,
      )
      .digest('hex');

    const bodyMatches = sameChecksum(expected, envelope.checksum);
    // The header carries the same checksum. When it is present, it must agree too.
    const headerMatches =
      checksumHeader === undefined || sameChecksum(expected, checksumHeader);
    if (!bodyMatches || !headerMatches) {
      return err({
        code: 'INVALID_EVENT_SIGNATURE',
        message: 'The event checksum does not match',
      });
    }
    return ok({ ...envelope, checksum: expected });
  }
}

/**
 * Constant-time comparison, so the response time does not reveal how many characters were right.
 * Hex is case-insensitive: the gateway documents the checksum in uppercase.
 */
function sameChecksum(expectedHex: string, receivedHex: string): boolean {
  if (!SHA256_HEX.test(receivedHex)) return false;
  return timingSafeEqual(
    Buffer.from(expectedHex, 'hex'),
    Buffer.from(receivedHex, 'hex'),
  );
}

/** Reads a dotted path such as `transaction.amount_in_cents` inside `data`. */
function valueAt(data: Record<string, unknown>, path: string): unknown {
  let current: unknown = data;
  for (const key of path.split('.')) {
    if (!isRecord(current)) return undefined;
    current = current[key];
  }
  return current;
}

function parseEnvelope(
  body: unknown,
): Result<SignedEnvelope, InvalidPaymentEventError> {
  if (!isRecord(body)) return invalidPayload('The event must be an object');

  const { event, data, signature, timestamp, sent_at: sentAt } = body;
  if (typeof event !== 'string') return invalidPayload('event is missing');
  if (!isRecord(data)) return invalidPayload('data is missing');
  if (
    !isRecord(signature) ||
    !isStringList(signature.properties) ||
    typeof signature.checksum !== 'string'
  ) {
    return invalidPayload('signature must have properties and a checksum');
  }
  if (!Number.isSafeInteger(timestamp)) {
    return invalidPayload('timestamp must be an integer');
  }
  const sentAtDate = typeof sentAt === 'string' ? new Date(sentAt) : null;
  if (sentAtDate === null || Number.isNaN(sentAtDate.getTime())) {
    return invalidPayload('sent_at must be a date');
  }

  return ok({
    event,
    data,
    properties: signature.properties,
    checksum: signature.checksum,
    timestamp: timestamp as number,
    sentAt: sentAtDate,
  });
}

/** Runs after the checksum is valid: the fields the use case needs must be there. */
function toPaymentEvent(
  envelope: SignedEnvelope,
): Result<PaymentEvent, InvalidPaymentEventError> {
  const transaction = envelope.data.transaction;
  if (!isRecord(transaction)) {
    return err({
      code: 'UNSUPPORTED_EVENT',
      message: `Event ${envelope.event} does not carry a transaction`,
    });
  }
  if (
    typeof transaction.id !== 'string' ||
    typeof transaction.reference !== 'string' ||
    typeof transaction.status !== 'string' ||
    !Number.isSafeInteger(transaction.amount_in_cents)
  ) {
    return invalidPayload(
      'data.transaction must have id, reference, status and amount_in_cents',
    );
  }

  return ok({
    eventType: envelope.event,
    externalId: transaction.id,
    reference: transaction.reference,
    status: transaction.status,
    amountInCents: transaction.amount_in_cents as Cents,
    statusMessage:
      typeof transaction.status_message === 'string'
        ? transaction.status_message
        : null,
    checksum: envelope.checksum,
    sentAt: envelope.sentAt,
  });
}

function isStringList(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === 'string')
  );
}

function invalidPayload<T>(
  message: string,
): Result<T, InvalidPaymentEventError> {
  return err({ code: 'INVALID_EVENT_PAYLOAD', message });
}
