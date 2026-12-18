import { addItem, clearCart } from '../features/cart/cartSlice';
import { applyStockSnapshot } from '../features/catalog/catalogSlice';
import {
  failPayment,
  markPollingTimedOut,
  openCheckoutForm,
  proceedToSummary,
  resetCheckout,
  setTransaction,
  startPaymentProcessing,
  updateContactDraft,
} from '../features/checkout/checkoutSlice';
import type { TransactionStatus, TransactionView } from '../services/apiClient';
import {
  PERSISTENCE_SCHEMA_VERSION,
  PERSISTENCE_STORAGE_KEY,
  loadPersistedState,
  savePersistedState,
  subscribeToPersistence,
  type StorageAdapter,
} from './persistence';
import { setupStore } from './store';

const sampleCustomer = {
  email: 'ada@example.com',
  fullName: 'Ada Lovelace',
  phone: '3001234567',
};

const sampleDelivery = {
  recipientName: 'Ada Lovelace',
  phone: '3001234567',
  addressLine: 'Carrera 7 # 71-21',
  city: 'Bogota',
  region: 'Cundinamarca',
};

function makeTransaction(status: TransactionStatus): TransactionView {
  return {
    id: 'tx-500',
    reference: 'ORD-2026-500',
    status,
    items: [{ productId: 'prod-1', quantity: 2, unitPriceInCents: 12_500_000 }],
    subtotalInCents: 25_000_000,
    baseFeeInCents: 200_000,
    deliveryFeeInCents: 800_000,
    totalInCents: 26_000_000,
    currency: 'COP',
    card: { brand: 'VISA', lastFour: '4242' },
    statusMessage: null,
    createdAt: '2026-12-18T00:00:00Z',
    finalizedAt: status === 'PENDING' ? null : '2026-12-18T00:00:05Z',
    delivery: {
      id: 'del-500',
      status: status === 'APPROVED' ? 'SCHEDULED' : 'PENDING',
      ...sampleDelivery,
    },
  };
}

describe('persistence', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    window.localStorage.clear();
    jest.restoreAllMocks();
  });

  it('saves and restores cart lines without persisting catalog or pricing', () => {
    const store = setupStore();
    store.dispatch(addItem({ productId: 'prod-1', quantity: 2, availableStock: 5 }));
    store.dispatch(addItem({ productId: 'prod-2', quantity: 1, availableStock: 3 }));

    savePersistedState(store.getState());

    const raw = window.localStorage.getItem(PERSISTENCE_STORAGE_KEY);
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw!)).toEqual({
      version: PERSISTENCE_SCHEMA_VERSION,
      cart: {
        items: [
          { productId: 'prod-1', quantity: 2 },
          { productId: 'prod-2', quantity: 1 },
        ],
      },
      checkout: null,
    });

    const preloaded = loadPersistedState();
    expect(preloaded).toEqual({
      cart: {
        items: [
          { productId: 'prod-1', quantity: 2 },
          { productId: 'prod-2', quantity: 1 },
        ],
      },
    });
  });

  it('restores form and summary steps back to form with customer/delivery prefilled and card reentry notice', () => {
    const store = setupStore();
    store.dispatch(addItem({ productId: 'prod-1', quantity: 1, availableStock: 5 }));
    store.dispatch(openCheckoutForm());
    store.dispatch(
      proceedToSummary({
        customer: sampleCustomer,
        delivery: sampleDelivery,
        cardSummary: { brand: 'VISA', lastFour: '4242', installments: 3 },
        idempotencyKey: 'idem-summary-1',
      }),
    );

    savePersistedState(store.getState());
    const raw = window.localStorage.getItem(PERSISTENCE_STORAGE_KEY)!;

    // Sensitive card fields and even transient card summary/acceptance tokens must not be stored.
    expect(raw).not.toContain('4242');
    expect(raw).not.toContain('cardNumber');
    expect(raw).not.toContain('cvc');
    expect(raw).not.toContain('expiry');
    expect(raw).not.toContain('cardSummary');

    const preloaded = loadPersistedState();
    expect(preloaded?.checkout?.step).toBe('form');
    expect(preloaded?.checkout?.idempotencyKey).toBe('idem-summary-1');
    expect(preloaded?.checkout?.customer).toEqual(sampleCustomer);
    expect(preloaded?.checkout?.delivery).toEqual(sampleDelivery);
    expect(preloaded?.checkout?.needsCardReentry).toBe(true);
  });

  it('downgrades processing without a transactionId back to form while keeping the Idempotency-Key', () => {
    const store = setupStore();
    store.dispatch(addItem({ productId: 'prod-1', quantity: 1, availableStock: 5 }));
    store.dispatch(
      proceedToSummary({
        customer: sampleCustomer,
        delivery: sampleDelivery,
        cardSummary: { brand: 'VISA', lastFour: '4242', installments: 1 },
        idempotencyKey: 'idem-inflight-1',
      }),
    );
    store.dispatch(startPaymentProcessing());

    savePersistedState(store.getState());
    const preloaded = loadPersistedState();

    expect(preloaded?.checkout?.step).toBe('form');
    expect(preloaded?.checkout?.idempotencyKey).toBe('idem-inflight-1');
    expect(preloaded?.checkout?.transactionId).toBeNull();
    expect(preloaded?.checkout?.needsCardReentry).toBe(true);
  });

  it('persists and restores a PENDING transactionId (including after polling timeout) to resume polling', () => {
    const store = setupStore();
    store.dispatch(addItem({ productId: 'prod-1', quantity: 2, availableStock: 5 }));
    store.dispatch(
      proceedToSummary({
        customer: sampleCustomer,
        delivery: sampleDelivery,
        cardSummary: { brand: 'VISA', lastFour: '4242', installments: 1 },
        idempotencyKey: 'idem-tx-1',
      }),
    );
    store.dispatch(startPaymentProcessing());
    store.dispatch(setTransaction(makeTransaction('PENDING')));

    savePersistedState(store.getState());
    const restoredPending = loadPersistedState();
    expect(restoredPending?.checkout?.step).toBe('processing');
    expect(restoredPending?.checkout?.transactionId).toBe('tx-500');
    expect(restoredPending?.checkout?.idempotencyKey).toBe('idem-tx-1');
    expect(restoredPending?.checkout?.needsCardReentry).toBe(false);

    // Even if polling timed out before reaching a final status, reload resumes polling.
    store.dispatch(markPollingTimedOut());
    savePersistedState(store.getState());

    const restoredAfterTimeout = loadPersistedState();
    expect(restoredAfterTimeout?.checkout?.step).toBe('processing');
    expect(restoredAfterTimeout?.checkout?.transactionId).toBe('tx-500');
  });

  it('clears persisted checkout state on any final status and removes key when cart is also empty', () => {
    const store = setupStore();
    const unsubscribe = subscribeToPersistence(store);

    store.dispatch(addItem({ productId: 'prod-1', quantity: 1, availableStock: 5 }));
    store.dispatch(openCheckoutForm());
    store.dispatch(updateContactDraft({ customer: sampleCustomer, delivery: sampleDelivery }));
    expect(JSON.parse(window.localStorage.getItem(PERSISTENCE_STORAGE_KEY)!).checkout).not.toBeNull();

    // Declined payment clears persisted checkout while keeping the cart.
    store.dispatch(setTransaction(makeTransaction('DECLINED')));
    expect(JSON.parse(window.localStorage.getItem(PERSISTENCE_STORAGE_KEY)!)).toEqual({
      version: PERSISTENCE_SCHEMA_VERSION,
      cart: { items: [{ productId: 'prod-1', quantity: 1 }] },
      checkout: null,
    });

    // Failed payment before transaction creation also clears persisted checkout.
    store.dispatch(openCheckoutForm());
    expect(JSON.parse(window.localStorage.getItem(PERSISTENCE_STORAGE_KEY)!).checkout).not.toBeNull();
    store.dispatch(failPayment({ code: 'GATEWAY_ERROR', message: 'Failed' }));
    expect(JSON.parse(window.localStorage.getItem(PERSISTENCE_STORAGE_KEY)!).checkout).toBeNull();

    // Approved payment + empty cart removes the storage entry completely.
    store.dispatch(openCheckoutForm());
    store.dispatch(setTransaction(makeTransaction('APPROVED')));
    store.dispatch(clearCart());
    expect(window.localStorage.getItem(PERSISTENCE_STORAGE_KEY)).toBeNull();

    unsubscribe();
  });

  it('ignores corrupted JSON, old schema versions, and malformed payloads safely', () => {
    const malformedPayloads = [
      'not-valid-json{',
      JSON.stringify(null),
      JSON.stringify({ version: 99, cart: { items: [] }, checkout: null }),
      JSON.stringify({ version: PERSISTENCE_SCHEMA_VERSION, cart: null, checkout: null }),
      JSON.stringify({
        version: PERSISTENCE_SCHEMA_VERSION,
        cart: { items: 'not-an-array' },
        checkout: null,
      }),
      JSON.stringify({
        version: PERSISTENCE_SCHEMA_VERSION,
        cart: { items: [{ productId: '', quantity: 1 }] },
        checkout: null,
      }),
      JSON.stringify({
        version: PERSISTENCE_SCHEMA_VERSION,
        cart: { items: [{ productId: 'prod-1', quantity: 0 }] },
        checkout: null,
      }),
      JSON.stringify({
        version: PERSISTENCE_SCHEMA_VERSION,
        cart: { items: [{ productId: 'prod-1', quantity: 1.5 }] },
        checkout: null,
      }),
      JSON.stringify({
        version: PERSISTENCE_SCHEMA_VERSION,
        cart: { items: [{ productId: 'prod-1', quantity: 100 }] },
        checkout: null,
      }),
      JSON.stringify({
        version: PERSISTENCE_SCHEMA_VERSION,
        cart: {
          items: [
            { productId: 'prod-1', quantity: 1 },
            { productId: 'prod-1', quantity: 2 },
          ],
        },
        checkout: null,
      }),
      JSON.stringify({
        version: PERSISTENCE_SCHEMA_VERSION,
        cart: { items: [null] },
        checkout: null,
      }),
      JSON.stringify({
        version: PERSISTENCE_SCHEMA_VERSION,
        cart: { items: [] },
        checkout: 'bad',
      }),
      JSON.stringify({
        version: PERSISTENCE_SCHEMA_VERSION,
        cart: { items: [] },
        checkout: {
          step: 'result',
          idempotencyKey: null,
          transactionId: null,
          customer: sampleCustomer,
          delivery: sampleDelivery,
        },
      }),
      JSON.stringify({
        version: PERSISTENCE_SCHEMA_VERSION,
        cart: { items: [] },
        checkout: {
          step: 'form',
          idempotencyKey: '',
          transactionId: null,
          customer: sampleCustomer,
          delivery: sampleDelivery,
        },
      }),
      JSON.stringify({
        version: PERSISTENCE_SCHEMA_VERSION,
        cart: { items: [] },
        checkout: {
          step: 'form',
          idempotencyKey: null,
          transactionId: null,
          customer: { email: 123, fullName: 'Ada', phone: '3001234567' },
          delivery: sampleDelivery,
        },
      }),
      JSON.stringify({
        version: PERSISTENCE_SCHEMA_VERSION,
        cart: { items: [] },
        checkout: {
          step: 'form',
          idempotencyKey: null,
          transactionId: null,
          customer: sampleCustomer,
          delivery: { recipientName: 'Ada', phone: '300', addressLine: 'St', city: 'Bog' },
        },
      }),
    ];

    for (const payload of malformedPayloads) {
      window.localStorage.setItem(PERSISTENCE_STORAGE_KEY, payload);
      expect(loadPersistedState()).toBeUndefined();
    }
  });

  it('does not reopen an orphaned form when cart is empty, but still resumes a pending transaction', () => {
    window.localStorage.setItem(
      PERSISTENCE_STORAGE_KEY,
      JSON.stringify({
        version: PERSISTENCE_SCHEMA_VERSION,
        cart: { items: [] },
        checkout: {
          step: 'form',
          idempotencyKey: null,
          transactionId: null,
          customer: sampleCustomer,
          delivery: sampleDelivery,
        },
      }),
    );

    expect(loadPersistedState()).toEqual({ cart: { items: [] } });

    window.localStorage.setItem(
      PERSISTENCE_STORAGE_KEY,
      JSON.stringify({
        version: PERSISTENCE_SCHEMA_VERSION,
        cart: { items: [] },
        checkout: {
          step: 'processing',
          idempotencyKey: 'idem-1',
          transactionId: 'tx-900',
          customer: sampleCustomer,
          delivery: sampleDelivery,
        },
      }),
    );

    const restored = loadPersistedState();
    expect(restored?.checkout?.step).toBe('processing');
    expect(restored?.checkout?.transactionId).toBe('tx-900');
  });

  it('deduplicates storage writes on unrelated actions and tolerates storage errors', () => {
    const backing = new Map<string, string>();
    const setItem = jest.fn((key: string, value: string) => {
      backing.set(key, value);
    });
    const removeItem = jest.fn((key: string) => {
      backing.delete(key);
    });
    const getItem = jest.fn((key: string) => backing.get(key) ?? null);
    const mockStorage: StorageAdapter = { getItem, setItem, removeItem };

    const store = setupStore();
    const unsubscribe = subscribeToPersistence(store, mockStorage);

    // Unrelated catalog dispatch must not write to storage.
    store.dispatch(applyStockSnapshot([{ productId: 'prod-1', available: 3 }]));
    expect(setItem).not.toHaveBeenCalled();

    store.dispatch(addItem({ productId: 'prod-1', quantity: 1, availableStock: 5 }));
    expect(setItem).toHaveBeenCalledTimes(1);

    // Repeating an unrelated action still causes zero extra writes.
    store.dispatch(applyStockSnapshot([{ productId: 'prod-1', available: 2 }]));
    expect(setItem).toHaveBeenCalledTimes(1);

    // Clearing everything removes the key.
    store.dispatch(clearCart());
    store.dispatch(resetCheckout());
    expect(removeItem).toHaveBeenCalledTimes(1);
    unsubscribe();

    // Throwing storage adapter never crashes load, save, or subscribe.
    const failingStorage: StorageAdapter = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    expect(loadPersistedState(failingStorage)).toBeUndefined();
    expect(() => savePersistedState(store.getState(), failingStorage)).not.toThrow();

    const storeWithFailingStorage = setupStore();
    const unsubFailing = subscribeToPersistence(storeWithFailingStorage, failingStorage);
    expect(() =>
      storeWithFailingStorage.dispatch(
        addItem({ productId: 'prod-1', quantity: 1, availableStock: 5 }),
      ),
    ).not.toThrow();
    unsubFailing();

    // Null storage is a safe no-op.
    expect(loadPersistedState(null)).toBeUndefined();
    expect(() => savePersistedState(store.getState(), null)).not.toThrow();
    const unsubNull = subscribeToPersistence(store, null);
    expect(() => unsubNull()).not.toThrow();
  });
});
