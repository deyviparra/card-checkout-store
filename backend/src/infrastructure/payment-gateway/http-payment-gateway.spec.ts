import { jest } from '@jest/globals';
import type { PaymentRequest } from '../../application/ports/payment-gateway.port.js';
import { err, ok } from '../../domain/shared/result.js';
import {
  HttpPaymentGateway,
  integritySignature,
} from './http-payment-gateway.js';

const config = {
  apiUrl: 'https://payments.example.test/v1',
  privateKey: 'prv_test_fake_key',
  integritySecret: 'test_integrity_secret',
  timeoutMs: 50,
};

const request: PaymentRequest = {
  reference: 'ORDER-1',
  amountInCents: 150000,
  currency: 'COP',
  customerEmail: 'buyer@example.com',
  cardToken: 'tok_test_fake_card',
  installments: 2,
  acceptanceToken: 'acceptance-token',
  personalDataAuthToken: 'personal-data-token',
};

const gatewayTransaction = {
  id: 'ext-1',
  reference: 'ORDER-1',
  status: 'PENDING',
  amount_in_cents: 150000,
  status_message: null,
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function gatewayAnswering(response: Response | Error) {
  const fetchFn = jest.fn<typeof fetch>(() =>
    response instanceof Error
      ? Promise.reject(response)
      : Promise.resolve(response),
  );
  return { gateway: new HttpPaymentGateway(config, fetchFn), fetchFn };
}

describe('integritySignature', () => {
  it('hashes reference + amount + currency + secret with SHA-256', () => {
    // Vector computed with: sha256("ORDER-1" + "150000" + "COP" + "test_integrity_secret").
    expect(
      integritySignature('ORDER-1', 150000, 'COP', 'test_integrity_secret'),
    ).toBe('0375ca06d38002c73f249a060ec7a7cdbb42b2402485d9a771fd42e7bf0e2009');
  });
});

describe('HttpPaymentGateway', () => {
  describe('createPayment', () => {
    it('posts the signed payment with the private key and returns it', async () => {
      const { gateway, fetchFn } = gatewayAnswering(
        jsonResponse(201, { data: gatewayTransaction }),
      );

      const result = await gateway.createPayment(request);

      expect(result).toEqual(
        ok({
          externalId: 'ext-1',
          reference: 'ORDER-1',
          status: 'PENDING',
          amountInCents: 150000,
          statusMessage: null,
        }),
      );
      const [url, init] = fetchFn.mock.calls[0];
      expect(url).toBe('https://payments.example.test/v1/transactions');
      expect(init?.method).toBe('POST');
      expect(init?.headers).toEqual({
        Authorization: 'Bearer prv_test_fake_key',
        'Content-Type': 'application/json',
      });
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      expect(JSON.parse(init?.body as string)).toEqual({
        amount_in_cents: 150000,
        currency: 'COP',
        reference: 'ORDER-1',
        signature:
          '0375ca06d38002c73f249a060ec7a7cdbb42b2402485d9a771fd42e7bf0e2009',
        customer_email: 'buyer@example.com',
        acceptance_token: 'acceptance-token',
        accept_personal_auth: 'personal-data-token',
        payment_method: {
          type: 'CARD',
          token: 'tok_test_fake_card',
          installments: 2,
        },
      });
    });

    it('rejects with every validation message of a 4xx', async () => {
      const { gateway } = gatewayAnswering(
        jsonResponse(422, {
          error: {
            type: 'INPUT_VALIDATION_ERROR',
            messages: {
              reference: ['The reference was already used'],
              signature: ['Invalid signature', 'Second reason'],
              ignored: 'not a list',
            },
          },
        }),
      );

      expect(await gateway.createPayment(request)).toEqual(
        err({
          code: 'PAYMENT_GATEWAY_REJECTED',
          message:
            'reference: The reference was already used; signature: Invalid signature, Second reason',
        }),
      );
    });

    it('never puts the private key or the card token in an error', async () => {
      const { gateway } = gatewayAnswering(new TypeError('fetch failed'));

      const text = JSON.stringify(await gateway.createPayment(request));

      expect(text).not.toContain(config.privateKey);
      expect(text).not.toContain(request.cardToken);
    });
  });

  describe('getPayment', () => {
    it('gets the payment by its encoded id', async () => {
      const { gateway, fetchFn } = gatewayAnswering(
        jsonResponse(200, {
          data: {
            ...gatewayTransaction,
            status: 'DECLINED',
            status_message: 'Declined by the bank',
          },
        }),
      );

      const result = await gateway.getPayment('ext/1');

      expect(result).toEqual(
        ok({
          externalId: 'ext-1',
          reference: 'ORDER-1',
          status: 'DECLINED',
          amountInCents: 150000,
          statusMessage: 'Declined by the bank',
        }),
      );
      const [url, init] = fetchFn.mock.calls[0];
      expect(url).toBe('https://payments.example.test/v1/transactions/ext%2F1');
      expect(init?.method).toBe('GET');
    });

    it('rejects with the reason of a 404', async () => {
      const { gateway } = gatewayAnswering(
        jsonResponse(404, {
          error: { type: 'NOT_FOUND_ERROR', reason: 'Not found' },
        }),
      );

      expect(await gateway.getPayment('missing')).toEqual(
        err({ code: 'PAYMENT_GATEWAY_REJECTED', message: 'Not found' }),
      );
    });
  });

  describe('when the gateway rejects without a readable reason', () => {
    it.each([
      [
        'a body that is not JSON',
        new Response('<html>Bad request</html>', { status: 400 }),
      ],
      ['an error with no details', jsonResponse(400, { error: {} })],
      [
        'an empty list of messages',
        jsonResponse(422, { error: { messages: {} } }),
      ],
      ['an error that is not an object', jsonResponse(401, { error: 'nope' })],
    ])('uses a generic message for %s', async (_case, response) => {
      const { gateway } = gatewayAnswering(response);

      expect(await gateway.getPayment('ext-1')).toEqual(
        err({
          code: 'PAYMENT_GATEWAY_REJECTED',
          message: `The payment gateway rejected the request (HTTP ${response.status})`,
        }),
      );
    });
  });

  describe('when the gateway is unavailable', () => {
    it('reports a network error', async () => {
      const { gateway } = gatewayAnswering(new TypeError('fetch failed'));

      expect(await gateway.getPayment('ext-1')).toEqual(
        err({
          code: 'PAYMENT_GATEWAY_UNAVAILABLE',
          message: 'The payment gateway could not be reached',
        }),
      );
    });

    it('reports a timeout when the gateway does not answer in time', async () => {
      // A fetch that never answers on its own: only the abort signal ends it.
      const fetchFn = jest.fn<typeof fetch>(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(init.signal?.reason),
            );
          }),
      );
      const gateway = new HttpPaymentGateway(config, fetchFn);

      expect(await gateway.getPayment('ext-1')).toEqual(
        err({
          code: 'PAYMENT_GATEWAY_UNAVAILABLE',
          message: 'The payment gateway did not answer within 50 ms',
        }),
      );
    });

    it('reports a 5xx', async () => {
      const { gateway } = gatewayAnswering(
        jsonResponse(503, { error: { reason: 'Maintenance' } }),
      );

      expect(await gateway.createPayment(request)).toEqual(
        err({
          code: 'PAYMENT_GATEWAY_UNAVAILABLE',
          message: 'The payment gateway failed (HTTP 503)',
        }),
      );
    });

    it('does not trust an unknown payment status', async () => {
      const { gateway } = gatewayAnswering(
        jsonResponse(200, {
          data: { ...gatewayTransaction, status: 'REFUNDED' },
        }),
      );

      expect(await gateway.getPayment('ext-1')).toEqual(
        err({
          code: 'PAYMENT_GATEWAY_UNAVAILABLE',
          message:
            'The payment gateway sent an unknown payment status: REFUNDED',
        }),
      );
    });

    it.each([
      ['malformed JSON', new Response('{"data": ', { status: 200 })],
      ['no data', jsonResponse(200, {})],
      ['a body that is not an object', jsonResponse(200, ['ext-1'])],
      [
        'a missing id',
        jsonResponse(200, { data: { ...gatewayTransaction, id: undefined } }),
      ],
      [
        'a missing reference',
        jsonResponse(200, { data: { ...gatewayTransaction, reference: 7 } }),
      ],
      [
        'a missing status',
        jsonResponse(200, { data: { ...gatewayTransaction, status: null } }),
      ],
      [
        'an amount with decimals',
        jsonResponse(200, {
          data: { ...gatewayTransaction, amount_in_cents: 1500.5 },
        }),
      ],
    ])('does not trust a success with %s', async (_case, response) => {
      const { gateway } = gatewayAnswering(response);

      expect(await gateway.getPayment('ext-1')).toEqual(
        err({
          code: 'PAYMENT_GATEWAY_UNAVAILABLE',
          message: 'The payment gateway sent a response we could not read',
        }),
      );
    });
  });
});
