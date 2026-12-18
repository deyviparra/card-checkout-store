import { setupStore } from '../../app/store';
import type { Product, TransactionView } from '../../services/apiClient';
import { selectProductById } from '../catalog/catalogSlice';
import {
  clearStockAlert,
  closeCheckout,
  failPayment,
  fetchGatewayAcceptance,
  fetchPricing,
  markPollingTimedOut,
  openCheckoutForm,
  proceedToSummary,
  recordStockLevels,
  resetCheckout,
  resumeStatusPolling,
  returnToCartWithStockAlert,
  returnToCheckoutForm,
  revalidateStock,
  selectCheckoutAcceptance,
  selectCheckoutAcceptanceStatus,
  selectCheckoutCardSummary,
  selectCheckoutCustomer,
  selectCheckoutDelivery,
  selectCheckoutError,
  selectCheckoutErrorCode,
  selectCheckoutIdempotencyKey,
  selectCheckoutNeedsCardReentry,
  selectCheckoutPollingTimedOut,
  selectCheckoutPricing,
  selectCheckoutPricingStatus,
  selectCheckoutStep,
  selectCheckoutTransaction,
  selectCheckoutTransactionId,
  selectStockAlertMessage,
  selectStockByProductId,
  selectStockStatus,
  setTransaction,
  startPaymentProcessing,
  updateContactDraft,
} from './checkoutSlice';

const testEnv = (
  globalThis as unknown as { process: { env: Record<string, string | undefined> } }
).process.env;

const sampleProduct: Product = {
  id: 'prod-1',
  name: 'Ceramic Dripper',
  description: 'Handcrafted.',
  priceInCents: 12_500_000,
  stock: 5,
  imageUrl: '/images/dripper.webp',
};

const sampleTransaction: TransactionView = {
  id: 'tx-1',
  reference: 'ORD-1001',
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

describe('checkoutSlice', () => {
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

  it('transitions cleanly across checkout steps without storing sensitive card data', () => {
    const store = setupStore();

    store.dispatch(openCheckoutForm());
    expect(selectCheckoutStep(store.getState())).toBe('form');

    store.dispatch(
      proceedToSummary({
        customer: { email: 'ada@example.com', fullName: 'Ada Lovelace', phone: '3001234567' },
        delivery: {
          recipientName: 'Ada Lovelace',
          phone: '3001234567',
          addressLine: 'Calle 10 # 20-30',
          city: 'Bogota',
          region: 'Cundinamarca',
        },
        cardSummary: { brand: 'VISA', lastFour: '4242', installments: 1 },
        idempotencyKey: 'idem-1',
      }),
    );

    expect(selectCheckoutStep(store.getState())).toBe('summary');
    expect(selectCheckoutIdempotencyKey(store.getState())).toBe('idem-1');
    expect(selectCheckoutCustomer(store.getState()).email).toBe('ada@example.com');
    expect(selectCheckoutDelivery(store.getState()).city).toBe('Bogota');
    expect(selectCheckoutCardSummary(store.getState())).toEqual({
      brand: 'VISA',
      lastFour: '4242',
      installments: 1,
    });

    store.dispatch(startPaymentProcessing());
    expect(selectCheckoutStep(store.getState())).toBe('processing');

    store.dispatch(setTransaction(sampleTransaction));
    expect(selectCheckoutStep(store.getState())).toBe('processing');
    expect(selectCheckoutTransactionId(store.getState())).toBe('tx-1');
    expect(selectCheckoutIdempotencyKey(store.getState())).toBe('idem-1');

    store.dispatch(setTransaction({ ...sampleTransaction, status: 'APPROVED' }));
    expect(selectCheckoutStep(store.getState())).toBe('result');
    expect(selectCheckoutTransaction(store.getState())?.status).toBe('APPROVED');
    expect(selectCheckoutIdempotencyKey(store.getState())).toBeNull();

    store.dispatch(resetCheckout());
    expect(selectCheckoutStep(store.getState())).toBe('idle');
    expect(selectCheckoutTransactionId(store.getState())).toBeNull();
  });

  it('handles failure, polling timeout, resume, close, and stock alerts', () => {
    const store = setupStore();

    store.dispatch(startPaymentProcessing());
    store.dispatch(markPollingTimedOut());
    expect(selectCheckoutStep(store.getState())).toBe('result');
    expect(selectCheckoutPollingTimedOut(store.getState())).toBe(true);

    store.dispatch(resumeStatusPolling());
    expect(selectCheckoutStep(store.getState())).toBe('processing');
    expect(selectCheckoutPollingTimedOut(store.getState())).toBe(false);

    store.dispatch(failPayment({ code: 'PAYMENT_GATEWAY_REJECTED', message: 'Gateway rejected' }));
    expect(selectCheckoutStep(store.getState())).toBe('result');
    expect(selectCheckoutErrorCode(store.getState())).toBe('PAYMENT_GATEWAY_REJECTED');
    expect(selectCheckoutError(store.getState())).toBe('Gateway rejected');

    store.dispatch(returnToCheckoutForm());
    expect(selectCheckoutStep(store.getState())).toBe('form');
    expect(selectCheckoutError(store.getState())).toBeNull();

    store.dispatch(recordStockLevels([{ productId: 'prod-1', available: 1 }]));
    expect(selectStockByProductId(store.getState())['prod-1']).toBe(1);

    store.dispatch(returnToCartWithStockAlert('Insufficient stock'));
    expect(selectCheckoutStep(store.getState())).toBe('idle');
    expect(selectStockAlertMessage(store.getState())).toBe('Insufficient stock');

    store.dispatch(clearStockAlert());
    expect(selectStockAlertMessage(store.getState())).toBeNull();

    store.dispatch(openCheckoutForm());
    store.dispatch(
      updateContactDraft({
        customer: { email: 'draft@example.com', fullName: 'Draft User', phone: '3001112233' },
        delivery: {
          recipientName: 'Draft User',
          phone: '3001112233',
          addressLine: 'Calle 1',
          city: 'Cali',
          region: 'Valle',
        },
      }),
    );
    expect(selectCheckoutCustomer(store.getState()).email).toBe('draft@example.com');
    expect(selectCheckoutDelivery(store.getState()).city).toBe('Cali');
    expect(selectCheckoutNeedsCardReentry(store.getState())).toBe(false);

    store.dispatch(closeCheckout());
    expect(selectCheckoutStep(store.getState())).toBe('idle');
  });

  it('revalidates stock and updates catalog product stock', async () => {
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve([{ productId: 'prod-1', available: 2 }]),
      } as Response),
    ) as typeof fetch;

    const store = setupStore({
      catalog: {
        items: [sampleProduct],
        status: 'succeeded',
        error: null,
        detailProductId: null,
        detailStatus: 'idle',
        detailError: null,
        detailErrorCode: null,
      },
    });

    await store.dispatch(revalidateStock(['prod-1']));

    expect(selectStockStatus(store.getState())).toBe('succeeded');
    expect(selectStockByProductId(store.getState())['prod-1']).toBe(2);
    expect(selectProductById(store.getState(), 'prod-1')?.stock).toBe(2);
  });

  it('loads pricing and gateway acceptance tokens and handles rejections', async () => {
    testEnv.VITE_PAYMENT_API_URL = 'https://sandbox.example/v1';
    testEnv.VITE_PAYMENT_PUBLIC_KEY = 'pub_test_1';

    globalThis.fetch = jest.fn((input: string | URL | Request) => {
      const url = String(input);
      if (url === '/api/pricing') {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              baseFeeInCents: 200_000,
              deliveryFeeInCents: 800_000,
              minimumTotalInCents: 150_000,
              currency: 'COP',
            }),
        } as Response);
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            data: {
              presigned_acceptance: {
                acceptance_token: 'acc-jwt',
                permalink: 'https://sandbox.example/terms.pdf',
              },
              presigned_personal_data_auth: {
                acceptance_token: 'pda-jwt',
                permalink: 'https://sandbox.example/privacy.pdf',
              },
            },
          }),
      } as Response);
    }) as typeof fetch;

    const store = setupStore();
    await store.dispatch(fetchPricing());
    await store.dispatch(fetchGatewayAcceptance());

    expect(selectCheckoutPricingStatus(store.getState())).toBe('succeeded');
    expect(selectCheckoutPricing(store.getState())?.baseFeeInCents).toBe(200_000);
    expect(selectCheckoutAcceptanceStatus(store.getState())).toBe('succeeded');
    expect(selectCheckoutAcceptance(store.getState())?.acceptanceToken).toBe('acc-jwt');

    globalThis.fetch = jest.fn(() => Promise.reject(new TypeError('Offline'))) as typeof fetch;
    await store.dispatch(fetchPricing());
    await store.dispatch(fetchGatewayAcceptance());
    await store.dispatch(revalidateStock(['prod-1']));

    expect(selectCheckoutPricingStatus(store.getState())).toBe('failed');
    expect(selectCheckoutAcceptanceStatus(store.getState())).toBe('failed');
    expect(selectStockStatus(store.getState())).toBe('failed');
  });
});
