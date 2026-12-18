import { ApiError, apiRequest, getProductById, getProducts, type Product } from './apiClient';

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
});
