import {
  ApiError,
  apiRequest,
  createCustomer,
  createTransaction,
  getPricing,
  getProductById,
  getProducts,
  getStock,
  getTransactionById,
  parseInsufficientStockDetails,
  type Product,
} from './apiClient';

const sampleProduct: Product = {
  id: 'prod-1',
  name: 'Ceramic Pour-Over Dripper',
  description: 'Handcrafted ceramic dripper for clean pour-over coffee.',
  priceInCents: 12_500_000,
  stock: 4,
  imageUrl: '/images/dripper.webp',
};

function mockFetchResponse(response: Partial<Response>) {
  globalThis.fetch = jest.fn(() => Promise.resolve(response as Response)) as typeof fetch;
}

describe('apiClient', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('fetches the product list from /api/products', async () => {
    mockFetchResponse({
      ok: true,
      status: 200,
      json: () => Promise.resolve([sampleProduct]),
    });

    const products = await getProducts();

    expect(products).toEqual([sampleProduct]);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      '/api/products',
      expect.objectContaining({
        headers: expect.any(Headers),
      }),
    );
  });

  it('fetches a single product by encoded id', async () => {
    mockFetchResponse({
      ok: true,
      status: 200,
      json: () => Promise.resolve(sampleProduct),
    });

    const product = await getProductById('prod/1');

    expect(product).toEqual(sampleProduct);
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/products/prod%2F1', expect.any(Object));
  });

  it('sets Content-Type automatically when sending a body', async () => {
    mockFetchResponse({
      ok: true,
      status: 201,
      json: () => Promise.resolve({ ok: true }),
    });

    await apiRequest('/customers', {
      method: 'POST',
      body: JSON.stringify({ email: 'buyer@example.com' }),
    });

    const callInit = (globalThis.fetch as jest.Mock).mock.calls[0][1] as RequestInit;
    const headers = callInit.headers as Headers;
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('Accept')).toBe('application/json');
  });

  it('maps the backend error envelope into ApiError with details', async () => {
    const details = [{ productId: 'prod-1', requested: 3, available: 1 }];
    mockFetchResponse({
      ok: false,
      status: 409,
      statusText: 'Conflict',
      json: () =>
        Promise.resolve({
          error: {
            code: 'INSUFFICIENT_STOCK',
            message: 'Some products do not have enough stock',
            details,
          },
        }),
    });

    await expect(getProducts()).rejects.toMatchObject({
      name: 'ApiError',
      status: 409,
      code: 'INSUFFICIENT_STOCK',
      message: 'Some products do not have enough stock',
      details,
    });
  });

  it('falls back to HTTP_ERROR when the error response is not valid API JSON', async () => {
    mockFetchResponse({
      ok: false,
      status: 502,
      statusText: 'Bad Gateway',
      json: () => Promise.reject(new SyntaxError('Unexpected token <')),
    });

    await expect(getProducts()).rejects.toEqual(new ApiError(502, 'HTTP_ERROR', 'Bad Gateway'));
  });

  it('uses status number in fallback message when statusText is empty', async () => {
    mockFetchResponse({
      ok: false,
      status: 500,
      statusText: '',
      json: () => Promise.resolve({ unexpected: true }),
    });

    await expect(getProducts()).rejects.toMatchObject({
      status: 500,
      code: 'HTTP_ERROR',
      message: 'Request failed with status 500',
    });
  });

  it('wraps network failures into a NETWORK_ERROR ApiError', async () => {
    globalThis.fetch = jest.fn(() => Promise.reject(new TypeError('Failed to fetch'))) as typeof fetch;

    await expect(getProducts()).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
      code: 'NETWORK_ERROR',
    });
  });

  it('fetches stock for comma-separated encoded product ids and returns empty for empty input', async () => {
    expect(await getStock([])).toEqual([]);

    mockFetchResponse({
      ok: true,
      status: 200,
      json: () => Promise.resolve([{ productId: 'prod-1', available: 2 }]),
    });

    const result = await getStock(['prod-1', 'prod/2']);
    expect(result).toEqual([{ productId: 'prod-1', available: 2 }]);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      '/api/stock?productIds=prod-1,prod%2F2',
      expect.any(Object),
    );
  });

  it('fetches pricing, creates customers, creates transactions with Idempotency-Key, and polls transactions', async () => {
    mockFetchResponse({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          baseFeeInCents: 200_000,
          deliveryFeeInCents: 800_000,
          minimumTotalInCents: 150_000,
          currency: 'COP',
        }),
    });

    const pricing = await getPricing();
    expect(pricing.baseFeeInCents).toBe(200_000);
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/pricing', expect.any(Object));

    mockFetchResponse({
      ok: true,
      status: 201,
      json: () =>
        Promise.resolve({
          id: 'cust-1',
          email: 'ada@example.com',
          fullName: 'Ada Lovelace',
          phone: '3001234567',
        }),
    });

    const customer = await createCustomer({
      email: 'ada@example.com',
      fullName: 'Ada Lovelace',
      phone: '3001234567',
    });
    expect(customer.id).toBe('cust-1');
    expect(globalThis.fetch).toHaveBeenCalledWith(
      '/api/customers',
      expect.objectContaining({ method: 'POST' }),
    );

    const txView = {
      id: 'tx-1',
      reference: 'REF-1',
      status: 'PENDING',
      items: [{ productId: 'prod-1', quantity: 1, unitPriceInCents: 12_500_000 }],
      subtotalInCents: 12_500_000,
      baseFeeInCents: 200_000,
      deliveryFeeInCents: 800_000,
      totalInCents: 13_500_000,
      currency: 'COP',
      card: { brand: 'VISA', lastFour: '4242' },
      statusMessage: null,
      createdAt: '2026-12-18T00:00:00Z',
      finalizedAt: null,
      delivery: {
        id: 'del-1',
        status: 'PENDING',
        recipientName: 'Ada Lovelace',
        phone: '3001234567',
        addressLine: 'Calle 10 # 20-30',
        city: 'Bogota',
        region: 'Cundinamarca',
      },
    };

    mockFetchResponse({
      ok: true,
      status: 201,
      json: () => Promise.resolve(txView),
    });

    const created = await createTransaction(
      {
        customerId: 'cust-1',
        items: [{ productId: 'prod-1', quantity: 1 }],
        delivery: {
          recipientName: 'Ada Lovelace',
          phone: '3001234567',
          addressLine: 'Calle 10 # 20-30',
          city: 'Bogota',
          region: 'Cundinamarca',
        },
        payment: {
          cardToken: 'tok_test_1',
          installments: 1,
          acceptanceToken: 'acc_1',
          personalDataAuthToken: 'pda_1',
          card: { brand: 'VISA', lastFour: '4242' },
        },
      },
      'idem-uuid-1',
    );
    expect(created.id).toBe('tx-1');
    const txInit = (globalThis.fetch as jest.Mock).mock.calls[0][1] as RequestInit;
    expect((txInit.headers as Headers).get('Idempotency-Key')).toBe('idem-uuid-1');

    mockFetchResponse({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ ...txView, status: 'APPROVED' }),
    });

    const fetched = await getTransactionById('tx/1');
    expect(fetched.status).toBe('APPROVED');
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/transactions/tx%2F1', expect.any(Object));
  });

  it('parses insufficient stock error details safely', () => {
    expect(parseInsufficientStockDetails(null)).toEqual([]);
    expect(
      parseInsufficientStockDetails([
        { productId: 'p1', requested: 3, available: 1 },
        { invalid: true },
        null,
      ]),
    ).toEqual([{ productId: 'p1', requested: 3, available: 1 }]);
  });
});
