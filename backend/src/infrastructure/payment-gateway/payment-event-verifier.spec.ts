import { err, ok } from '../../domain/shared/result.js';
import { ChecksumPaymentEventVerifier } from './payment-event-verifier.js';

/*
 * The checksum example in the gateway's documentation does not reproduce with its own algorithm,
 * so these vectors were computed by us with the documented algorithm, for example:
 *   sha256("tx-123" + "APPROVED" + "4490000" + "1530291411" + "test_events_secret")
 */
const VALID_CHECKSUM =
  '243f89a08f8e716ca5fe488b570d85da420f7b5171d0f933930ba7e95b2c95b5';

const verifier = new ChecksumPaymentEventVerifier({
  eventsSecret: 'test_events_secret',
});

function signedEvent() {
  return {
    event: 'transaction.updated',
    data: {
      transaction: {
        id: 'tx-123',
        reference: 'ORDER-1',
        status: 'APPROVED',
        amount_in_cents: 4490000,
        status_message: null,
      },
    },
    environment: 'test',
    signature: {
      properties: [
        'transaction.id',
        'transaction.status',
        'transaction.amount_in_cents',
      ],
      checksum: VALID_CHECKSUM,
    },
    timestamp: 1530291411,
    sent_at: '2018-07-20T16:45:05.000Z',
  };
}

const expectedEvent = {
  eventType: 'transaction.updated',
  externalId: 'tx-123',
  reference: 'ORDER-1',
  status: 'APPROVED',
  amountInCents: 4490000,
  statusMessage: null,
  checksum: VALID_CHECKSUM,
  sentAt: new Date('2018-07-20T16:45:05.000Z'),
};

const invalidSignature = err({
  code: 'INVALID_EVENT_SIGNATURE',
  message: 'The event checksum does not match',
});

describe('ChecksumPaymentEventVerifier', () => {
  describe('a genuine event', () => {
    it('is accepted without the header', () => {
      expect(verifier.verify(signedEvent(), undefined)).toEqual(
        ok(expectedEvent),
      );
    });

    it('is accepted when the header agrees, in any case', () => {
      const event = signedEvent();
      event.signature.checksum = VALID_CHECKSUM.toUpperCase();

      expect(verifier.verify(event, VALID_CHECKSUM.toUpperCase())).toEqual(
        ok(expectedEvent),
      );
    });

    it('keeps the status message', () => {
      // The message is not a signed property here, so the checksum does not change.
      const event = signedEvent();
      Object.assign(event.data.transaction, {
        status_message: 'Approved (Sandbox)',
      });

      expect(verifier.verify(event, undefined)).toEqual(
        ok({ ...expectedEvent, statusMessage: 'Approved (Sandbox)' }),
      );
    });

    it('signs the properties in the order the event lists them', () => {
      // sha256("4490000" + "tx-123" + "1530291411" + "test_events_secret")
      const event = signedEvent();
      event.signature.properties = [
        'transaction.amount_in_cents',
        'transaction.id',
      ];
      event.signature.checksum =
        'a74831f244b2d477eb4dc78721ce970e00bee08012550dac237082f5f22b16c3';

      expect(verifier.verify(event, undefined)).toEqual(
        ok({ ...expectedEvent, checksum: event.signature.checksum }),
      );
    });
  });

  describe('a forged event', () => {
    it('is rejected when the amount was tampered with', () => {
      const event = signedEvent();
      event.data.transaction.amount_in_cents = 100;

      expect(verifier.verify(event, undefined)).toEqual(invalidSignature);
    });

    it('is rejected when signed with another secret', () => {
      const other = new ChecksumPaymentEventVerifier({
        eventsSecret: 'another_secret',
      });

      expect(other.verify(signedEvent(), undefined)).toEqual(invalidSignature);
    });

    it('is rejected when the header does not match the body', () => {
      // A valid checksum, but of another event (amount 9990000).
      const otherChecksum =
        'c2310ff36af25e8863757b860bd4af52bebf64a8d433cd13a125ad66c292292b';

      expect(verifier.verify(signedEvent(), otherChecksum)).toEqual(
        invalidSignature,
      );
    });

    it.each([
      ['an empty header', ''],
      ['a header that is not hex', 'z'.repeat(64)],
      ['a header too short', VALID_CHECKSUM.slice(0, 10)],
    ])('is rejected with %s', (_case, header) => {
      expect(verifier.verify(signedEvent(), header)).toEqual(invalidSignature);
    });

    it('is rejected when the body checksum is not hex', () => {
      const event = signedEvent();
      event.signature.checksum = 'not-a-checksum';

      expect(verifier.verify(event, VALID_CHECKSUM)).toEqual(invalidSignature);
    });
  });

  describe('a malformed event', () => {
    const invalidPayload = (message: string) =>
      err({ code: 'INVALID_EVENT_PAYLOAD', message });

    it.each<[string, (event: Record<string, any>) => void, string]>([
      ['event is missing', (e) => delete e.event, 'event is missing'],
      ['data is missing', (e) => (e.data = 'x'), 'data is missing'],
      [
        'signature is missing',
        (e) => delete e.signature,
        'signature must have properties and a checksum',
      ],
      [
        'properties are not text',
        (e) => (e.signature.properties = [1]),
        'signature must have properties and a checksum',
      ],
      [
        'the checksum is not text',
        (e) => (e.signature.checksum = 42),
        'signature must have properties and a checksum',
      ],
      [
        'timestamp is text',
        (e) => (e.timestamp = '1530291411'),
        'timestamp must be an integer',
      ],
      ['sent_at is missing', (e) => delete e.sent_at, 'sent_at must be a date'],
      [
        'sent_at is not a date',
        (e) => (e.sent_at = 'yesterday'),
        'sent_at must be a date',
      ],
      [
        'a signed property is missing',
        (e) => delete e.data.transaction.status,
        'Signed property transaction.status is missing',
      ],
      [
        'a signed path goes through a non-object',
        (e) => (e.signature.properties = ['transaction.id.value']),
        'Signed property transaction.id.value is missing',
      ],
    ])('is rejected when %s', (_case, breakEvent, message) => {
      const event: Record<string, any> = signedEvent();
      breakEvent(event);

      expect(verifier.verify(event, undefined)).toEqual(
        invalidPayload(message),
      );
    });

    it('is rejected when it is not an object', () => {
      expect(verifier.verify('event', undefined)).toEqual(
        invalidPayload('The event must be an object'),
      );
    });

    it('is rejected when a needed field is not signed and is missing', () => {
      // sha256("tx-123" + "1530291411" + "test_events_secret"): only the id is signed.
      const event: Record<string, any> = signedEvent();
      event.signature.properties = ['transaction.id'];
      event.signature.checksum =
        '7e581cbb16fe12bad4b2567bd0df4d557d506e3f7a123b42717f680a994fb3c5';
      delete event.data.transaction.reference;

      expect(verifier.verify(event, undefined)).toEqual(
        invalidPayload(
          'data.transaction must have id, reference, status and amount_in_cents',
        ),
      );
    });

    it('is reported as unsupported when it is signed but carries no transaction', () => {
      // sha256("" + "1530291411" + "test_events_secret"): no signed properties.
      const event: Record<string, any> = signedEvent();
      event.event = 'token.updated';
      event.data = { token: { id: 'tok-1' } };
      event.signature.properties = [];
      event.signature.checksum =
        '2a230629f3b84fd793127b000b5342f748bc8b42f889fe96f7997ecd42204f21';

      expect(verifier.verify(event, undefined)).toEqual(
        err({
          code: 'UNSUPPORTED_EVENT',
          message: 'Event token.updated does not carry a transaction',
        }),
      );
    });
  });
});
