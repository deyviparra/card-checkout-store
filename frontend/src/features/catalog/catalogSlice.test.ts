import { setupStore } from '../../app/store';
import type { Product } from '../../services/apiClient';
import {
  catalogReducer,
  fetchProductById,
  fetchProducts,
  selectCatalogError,
  selectCatalogItems,
  selectCatalogStatus,
  selectDetailError,
  selectDetailErrorCode,
  selectDetailProductId,
  selectDetailStatus,
  selectProductById,
} from './catalogSlice';

const dripper: Product = {
  id: 'prod-1',
  name: 'Ceramic Pour-Over Dripper',
  description: 'Handcrafted dripper.',
  priceInCents: 12_500_000,
  stock: 5,
  imageUrl: '/images/dripper.webp',
};

const kettle: Product = {
  id: 'prod-2',
  name: 'Gooseneck Kettle',
  description: 'Precision pouring spout.',
  priceInCents: 24_000_000,
  stock: 0,
  imageUrl: '/images/kettle.webp',
};

describe('catalogSlice', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('starts idle with empty items and no error', () => {
    const store = setupStore();
    const state = store.getState();

    expect(selectCatalogItems(state)).toEqual([]);
    expect(selectCatalogStatus(state)).toBe('idle');
    expect(selectCatalogError(state)).toBeNull();
    expect(selectDetailStatus(state)).toBe('idle');
    expect(selectDetailProductId(state)).toBeNull();
    expect(selectDetailError(state)).toBeNull();
    expect(selectDetailErrorCode(state)).toBeNull();
  });

  it('loads products on fetchProducts success', async () => {
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve([dripper, kettle]),
      } as Response),
    ) as typeof fetch;

    const store = setupStore();
    await store.dispatch(fetchProducts());

    const state = store.getState();
    expect(selectCatalogStatus(state)).toBe('succeeded');
    expect(selectCatalogItems(state)).toEqual([dripper, kettle]);
    expect(selectProductById(state, 'prod-1')).toEqual(dripper);
    expect(selectProductById(state, 'missing')).toBeUndefined();
    expect(selectCatalogError(state)).toBeNull();
  });

  it('stores the API error message when fetchProducts fails', async () => {
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        json: () =>
          Promise.resolve({
            error: { code: 'INTERNAL_ERROR', message: 'Database unavailable' },
          }),
      } as Response),
    ) as typeof fetch;

    const store = setupStore();
    await store.dispatch(fetchProducts());

    const state = store.getState();
    expect(selectCatalogStatus(state)).toBe('failed');
    expect(selectCatalogError(state)).toBe('Database unavailable');
  });

  it('fetches and upserts a single product via fetchProductById', async () => {
    const updatedDripper: Product = { ...dripper, stock: 2 };
    globalThis.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.resolve(dripper),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.resolve(updatedDripper),
      } as Response) as typeof fetch;

    const store = setupStore();
    await store.dispatch(fetchProductById('prod-1'));

    expect(selectDetailStatus(store.getState())).toBe('succeeded');
    expect(selectProductById(store.getState(), 'prod-1')).toEqual(dripper);

    await store.dispatch(fetchProductById('prod-1'));
    expect(selectCatalogItems(store.getState())).toEqual([updatedDripper]);
  });

  it('records error code and message when fetchProductById fails', async () => {
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        json: () =>
          Promise.resolve({
            error: { code: 'PRODUCT_NOT_FOUND', message: 'Product not found' },
          }),
      } as Response),
    ) as typeof fetch;

    const store = setupStore();
    await store.dispatch(fetchProductById('missing-id'));

    const state = store.getState();
    expect(selectDetailProductId(state)).toBe('missing-id');
    expect(selectDetailStatus(state)).toBe('failed');
    expect(selectDetailErrorCode(state)).toBe('PRODUCT_NOT_FOUND');
    expect(selectDetailError(state)).toBe('Product not found');
  });

  it('ignores stale fetchProductById rejections for a previous product id', () => {
    const initial = catalogReducer(undefined, { type: 'init' });
    const loadingSecond = catalogReducer(initial, fetchProductById.pending('req-2', 'prod-2'));
    const afterStaleReject = catalogReducer(
      loadingSecond,
      fetchProductById.rejected(new Error('old error'), 'req-1', 'prod-1', {
        code: 'NETWORK_ERROR',
        message: 'old error',
      }),
    );

    expect(afterStaleReject.detailProductId).toBe('prod-2');
    expect(afterStaleReject.detailStatus).toBe('loading');
    expect(afterStaleReject.detailError).toBeNull();
  });
});
