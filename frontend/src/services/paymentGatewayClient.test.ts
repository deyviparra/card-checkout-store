import {
  fetchAcceptanceTokens,
  getPaymentGatewayConfig,
  PaymentGatewayError,
  tokenizeCard,
} from './paymentGatewayClient';

const testConfig = {
  apiUrl: 'https://sandbox.payment-gateway.test/v1',
  publicKey: 'pub_test_12345',
};

function mockFetchResponse(response: Partial<Response>) {
  globalThis.fetch = jest.fn(() => Promise.resolve(response as Response)) as typeof fetch;
}

const testEnv = (
  globalThis as unknown as { process: { env: Record<string, string | undefined> } }
).process.env;

describe('paymentGatewayClient', () => {
  const originalUrl = testEnv.VITE_PAYMENT_API_URL;
  const originalKey = testEnv.VITE_PAYMENT_PUBLIC_KEY;

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalUrl === undefined) {
      delete testEnv.VITE_PAYMENT_API_URL;
    } else {
      testEnv.VITE_PAYMENT_API_URL = originalUrl;
    }
    if (originalKey === undefined) {
      delete testEnv.VITE_PAYMENT_PUBLIC_KEY;
    } else {
      testEnv.VITE_PAYMENT_PUBLIC_KEY = originalKey;
    }
  });

  it('reads payment gateway config from env and strips trailing slashes', () => {
    testEnv.VITE_PAYMENT_API_URL = 'https://sandbox.example/v1///';
    testEnv.VITE_PAYMENT_PUBLIC_KEY = 'pub_test_abc';

    expect(getPaymentGatewayConfig()).toEqual({
      apiUrl: 'https://sandbox.example/v1',
      publicKey: 'pub_test_abc',
    });
  });

  it('throws GATEWAY_NOT_CONFIGURED when env variables are empty', () => {
    delete testEnv.VITE_PAYMENT_API_URL;
    delete testEnv.VITE_PAYMENT_PUBLIC_KEY;

    expect(() => getPaymentGatewayConfig()).toThrow(PaymentGatewayError);
    try {
      getPaymentGatewayConfig();
    } catch (err) {
      expect((err as PaymentGatewayError).code).toBe('GATEWAY_NOT_CONFIGURED');
    }
  });

  it('fetches acceptance tokens and permalinks from /merchants/:publicKey', async () => {
    mockFetchResponse({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          data: {
            presigned_acceptance: {
              acceptance_token: 'jwt-terms',
              permalink: 'https://sandbox.payment-gateway.test/terms.pdf',
            },
            presigned_personal_data_auth: {
              acceptance_token: 'jwt-privacy',
              permalink: 'https://sandbox.payment-gateway.test/privacy.pdf',
            },
          },
        }),
    });

    const result = await fetchAcceptanceTokens(testConfig);

    expect(result).toEqual({
      acceptanceToken: 'jwt-terms',
      acceptancePermalink: 'https://sandbox.payment-gateway.test/terms.pdf',
      personalDataAuthToken: 'jwt-privacy',
      personalDataAuthPermalink: 'https://sandbox.payment-gateway.test/privacy.pdf',
    });
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://sandbox.payment-gateway.test/v1/merchants/pub_test_12345',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('handles gateway acceptance errors, malformed payloads, and network errors', async () => {
    mockFetchResponse({
      ok: false,
      status: 404,
      json: () => Promise.resolve({ error: { reason: 'Merchant not found' } }),
    });
    await expect(fetchAcceptanceTokens(testConfig)).rejects.toMatchObject({
      code: 'GATEWAY_ACCEPTANCE_ERROR',
      message: 'Merchant not found',
    });

    mockFetchResponse({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ data: {} }),
    });
    await expect(fetchAcceptanceTokens(testConfig)).rejects.toMatchObject({
      code: 'GATEWAY_INVALID_RESPONSE',
    });

    globalThis.fetch = jest.fn(() => Promise.reject(new TypeError('Offline'))) as typeof fetch;
    await expect(fetchAcceptanceTokens(testConfig)).rejects.toMatchObject({
      code: 'GATEWAY_NETWORK_ERROR',
    });
  });

  it('tokenizes a card directly against /tokens/cards with the public key', async () => {
    mockFetchResponse({
      ok: true,
      status: 201,
      json: () =>
        Promise.resolve({
          data: {
            id: 'tok_stagtest_123',
            brand: 'VISA',
            last_four: '4242',
          },
        }),
    });

    const tokenized = await tokenizeCard(
      {
        number: '4242 4242 4242 4242',
        cvc: '123',
        expMonth: '08',
        expYear: '29',
        cardHolder: 'Ada Lovelace',
      },
      testConfig,
    );

    expect(tokenized).toEqual({
      token: 'tok_stagtest_123',
      brand: 'VISA',
      lastFour: '4242',
    });

    const [url, init] = (globalThis.fetch as jest.Mock).mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://sandbox.payment-gateway.test/v1/tokens/cards');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer pub_test_12345');
    expect(JSON.parse(init.body as string)).toEqual({
      number: '4242424242424242',
      cvc: '123',
      exp_month: '08',
      exp_year: '29',
      card_holder: 'Ada Lovelace',
    });
  });

  it('falls back to detected brand and last four when gateway omits optional metadata', async () => {
    mockFetchResponse({
      ok: true,
      status: 201,
      json: () =>
        Promise.resolve({
          data: { id: 'tok_mc_1' },
        }),
    });

    const tokenized = await tokenizeCard(
      {
        number: '5555555555554444',
        cvc: '456',
        expMonth: '11',
        expYear: '30',
        cardHolder: 'Grace Hopper',
      },
      testConfig,
    );

    expect(tokenized).toEqual({
      token: 'tok_mc_1',
      brand: 'MASTERCARD',
      lastFour: '4444',
    });
  });

  it('surfaces gateway validation messages and network failures during tokenization', async () => {
    mockFetchResponse({
      ok: false,
      status: 422,
      json: () =>
        Promise.resolve({
          error: {
            messages: {
              number: ['Card number is not accepted in the test environment.'],
            },
          },
        }),
    });

    await expect(
      tokenizeCard(
        {
          number: '5555555555554444',
          cvc: '123',
          expMonth: '08',
          expYear: '29',
          cardHolder: 'Grace Hopper',
        },
        testConfig,
      ),
    ).rejects.toMatchObject({
      code: 'CARD_TOKENIZATION_FAILED',
      message: 'Card number is not accepted in the test environment.',
    });

    mockFetchResponse({
      ok: true,
      status: 201,
      json: () => Promise.resolve({ data: {} }),
    });
    await expect(
      tokenizeCard(
        {
          number: '4242424242424242',
          cvc: '123',
          expMonth: '08',
          expYear: '29',
          cardHolder: 'Grace Hopper',
        },
        testConfig,
      ),
    ).rejects.toMatchObject({ code: 'GATEWAY_INVALID_RESPONSE' });

    globalThis.fetch = jest.fn(() => Promise.reject(new TypeError('Offline'))) as typeof fetch;
    await expect(
      tokenizeCard(
        {
          number: '4242424242424242',
          cvc: '123',
          expMonth: '08',
          expYear: '29',
          cardHolder: 'Grace Hopper',
        },
        testConfig,
      ),
    ).rejects.toMatchObject({ code: 'GATEWAY_NETWORK_ERROR' });
  });
});
