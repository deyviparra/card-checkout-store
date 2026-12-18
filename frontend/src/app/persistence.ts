import {
  MAX_QUANTITY_PER_LINE,
  type CartLine,
  type CartState,
} from '../features/cart/cartSlice';
import {
  initialCheckoutState,
  type CheckoutState,
} from '../features/checkout/checkoutSlice';
import type { CustomerInput, DeliveryInput } from '../services/apiClient';

/** Single versioned localStorage key for non-sensitive cart and checkout progress. */
export const PERSISTENCE_STORAGE_KEY = 'card-checkout-store:state';
export const PERSISTENCE_SCHEMA_VERSION = 1;

export type StorageAdapter = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type PersistedCheckoutStep = 'form' | 'summary' | 'processing';

/**
 * Whitelisted checkout fields persisted across refreshes.
 * Security invariant: card number, CVC, expiry, and cardholder name are NEVER included here.
 */
export interface PersistedCheckout {
  readonly step: PersistedCheckoutStep;
  readonly idempotencyKey: string | null;
  readonly transactionId: string | null;
  readonly customer: CustomerInput;
  readonly delivery: DeliveryInput;
}

export interface PersistedSnapshot {
  readonly version: typeof PERSISTENCE_SCHEMA_VERSION;
  readonly cart: {
    readonly items: readonly CartLine[];
  };
  readonly checkout: PersistedCheckout | null;
}

export interface PersistableState {
  readonly cart: CartState;
  readonly checkout: CheckoutState;
}

export interface PersistedPreloadedState {
  readonly cart: CartState;
  readonly checkout?: CheckoutState;
}

interface PersistableStore {
  getState(): PersistableState;
  subscribe(listener: () => void): () => void;
}

function getBrowserStorage(): StorageAdapter | null {
  try {
    return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNullableNonEmptyString(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && value.trim().length > 0);
}

function parseCustomer(value: unknown): CustomerInput | null {
  if (!isPlainObject(value)) {
    return null;
  }
  if (
    typeof value.email !== 'string' ||
    typeof value.fullName !== 'string' ||
    typeof value.phone !== 'string'
  ) {
    return null;
  }
  return {
    email: value.email,
    fullName: value.fullName,
    phone: value.phone,
  };
}

function parseDelivery(value: unknown): DeliveryInput | null {
  if (!isPlainObject(value)) {
    return null;
  }
  if (
    typeof value.recipientName !== 'string' ||
    typeof value.phone !== 'string' ||
    typeof value.addressLine !== 'string' ||
    typeof value.city !== 'string' ||
    typeof value.region !== 'string'
  ) {
    return null;
  }
  return {
    recipientName: value.recipientName,
    phone: value.phone,
    addressLine: value.addressLine,
    city: value.city,
    region: value.region,
  };
}

function parseCartItems(value: unknown): CartLine[] | null {
  if (!Array.isArray(value)) {
    return null;
  }

  const seenProductIds = new Set<string>();
  const items: CartLine[] = [];

  for (const entry of value) {
    if (!isPlainObject(entry)) {
      return null;
    }
    const { productId, quantity } = entry;
    if (
      typeof productId !== 'string' ||
      productId.trim().length === 0 ||
      typeof quantity !== 'number' ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_QUANTITY_PER_LINE
    ) {
      return null;
    }
    if (seenProductIds.has(productId)) {
      return null;
    }
    seenProductIds.add(productId);
    items.push({ productId, quantity });
  }

  return items;
}

function parsePersistedCheckout(value: unknown): PersistedCheckout | null | 'invalid' {
  if (value === null) {
    return null;
  }
  if (!isPlainObject(value)) {
    return 'invalid';
  }

  const { step, idempotencyKey, transactionId, customer, delivery } = value;
  if (step !== 'form' && step !== 'summary' && step !== 'processing') {
    return 'invalid';
  }
  if (!isNullableNonEmptyString(idempotencyKey) || !isNullableNonEmptyString(transactionId)) {
    return 'invalid';
  }

  const parsedCustomer = parseCustomer(customer);
  const parsedDelivery = parseDelivery(delivery);
  if (!parsedCustomer || !parsedDelivery) {
    return 'invalid';
  }

  return {
    step,
    idempotencyKey,
    transactionId,
    customer: parsedCustomer,
    delivery: parsedDelivery,
  };
}

/**
 * Extracts a strict, whitelisted snapshot from Redux state.
 * Finalized payments always clear persisted checkout so a refresh never reopens an old result.
 */
export function buildPersistedSnapshot(state: PersistableState): PersistedSnapshot {
  const items: CartLine[] = state.cart.items.map((line) => ({
    productId: line.productId,
    quantity: line.quantity,
  }));

  const { checkout } = state;
  const hasFinalTransaction =
    checkout.transaction !== null && checkout.transaction.status !== 'PENDING';
  const isTimedOutPending =
    checkout.step === 'result' &&
    checkout.pollingTimedOut &&
    checkout.transactionId !== null &&
    !hasFinalTransaction;

  let persistedCheckout: PersistedCheckout | null = null;

  if (
    checkout.step !== 'idle' &&
    !hasFinalTransaction &&
    (checkout.step !== 'result' || isTimedOutPending)
  ) {
    const persistedStep: PersistedCheckoutStep =
      checkout.transactionId !== null
        ? 'processing'
        : checkout.step === 'summary'
          ? 'summary'
          : checkout.step === 'processing'
            ? 'processing'
            : 'form';

    persistedCheckout = {
      step: persistedStep,
      idempotencyKey: checkout.idempotencyKey,
      transactionId: checkout.transactionId,
      customer: {
        email: checkout.customer.email,
        fullName: checkout.customer.fullName,
        phone: checkout.customer.phone,
      },
      delivery: {
        recipientName: checkout.delivery.recipientName,
        phone: checkout.delivery.phone,
        addressLine: checkout.delivery.addressLine,
        city: checkout.delivery.city,
        region: checkout.delivery.region,
      },
    };
  }

  return {
    version: PERSISTENCE_SCHEMA_VERSION,
    cart: { items },
    checkout: persistedCheckout,
  };
}

function serializeSnapshot(snapshot: PersistedSnapshot): string | null {
  if (snapshot.cart.items.length === 0 && snapshot.checkout === null) {
    return null;
  }
  return JSON.stringify(snapshot);
}

/**
 * Reads and validates the persisted snapshot for Redux `preloadedState`.
 * Corrupted JSON, unknown schema versions, or malformed fields are silently ignored.
 */
export function loadPersistedState(
  storage: StorageAdapter | null = getBrowserStorage(),
): PersistedPreloadedState | undefined {
  if (!storage) {
    return undefined;
  }

  let raw: string | null;
  try {
    raw = storage.getItem(PERSISTENCE_STORAGE_KEY);
  } catch {
    return undefined;
  }

  if (!raw) {
    return undefined;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }

  if (!isPlainObject(parsed) || parsed.version !== PERSISTENCE_SCHEMA_VERSION) {
    return undefined;
  }
  if (!isPlainObject(parsed.cart)) {
    return undefined;
  }

  const cartItems = parseCartItems(parsed.cart.items);
  const checkout = parsePersistedCheckout(parsed.checkout);
  if (cartItems === null || checkout === 'invalid') {
    return undefined;
  }

  const cart: CartState = { items: cartItems };

  if (checkout === null) {
    return { cart };
  }

  // If a transaction already exists, resume polling its status instead of creating a second payment.
  if (checkout.transactionId !== null) {
    return {
      cart,
      checkout: {
        ...initialCheckoutState,
        step: 'processing',
        idempotencyKey: checkout.idempotencyKey,
        transactionId: checkout.transactionId,
        customer: checkout.customer,
        delivery: checkout.delivery,
        needsCardReentry: false,
      },
    };
  }

  // Do not reopen an empty checkout form if the persisted cart has no items.
  if (cartItems.length === 0) {
    return { cart };
  }

  // Card fields are never persisted, so both `form` and `summary` (and pre-tx `processing`)
  // restore to `form` with customer/delivery prefilled and prompt the user to re-enter the card.
  return {
    cart,
    checkout: {
      ...initialCheckoutState,
      step: 'form',
      idempotencyKey: checkout.idempotencyKey,
      transactionId: null,
      customer: checkout.customer,
      delivery: checkout.delivery,
      needsCardReentry: true,
    },
  };
}

/** Writes the whitelisted snapshot or removes the key when both cart and checkout are empty. */
export function savePersistedState(
  state: PersistableState,
  storage: StorageAdapter | null = getBrowserStorage(),
): void {
  if (!storage) {
    return;
  }

  const serialized = serializeSnapshot(buildPersistedSnapshot(state));
  try {
    if (serialized === null) {
      storage.removeItem(PERSISTENCE_STORAGE_KEY);
    } else {
      storage.setItem(PERSISTENCE_STORAGE_KEY, serialized);
    }
  } catch {
    // Storage quota or private-browsing restrictions must never interrupt checkout.
  }
}

/**
 * Persists cart and checkout changes synchronously whenever the whitelisted snapshot changes.
 *
 * Why synchronous (with string-equality deduplication) instead of debounced:
 * the snapshot is tiny (<1 KB), catalog actions cause zero writes because the serialized string
 * is unchanged, and synchronous writes guarantee that critical transitions (receiving a
 * transactionId or clearing state on final payment status) are flushed before an immediate refresh.
 */
export function subscribeToPersistence(
  store: PersistableStore,
  storage: StorageAdapter | null = getBrowserStorage(),
): () => void {
  if (!storage) {
    return () => undefined;
  }

  let lastSerialized = serializeSnapshot(buildPersistedSnapshot(store.getState()));

  return store.subscribe(() => {
    const nextSerialized = serializeSnapshot(buildPersistedSnapshot(store.getState()));
    if (nextSerialized === lastSerialized) {
      return;
    }
    lastSerialized = nextSerialized;

    try {
      if (nextSerialized === null) {
        storage.removeItem(PERSISTENCE_STORAGE_KEY);
      } else {
        storage.setItem(PERSISTENCE_STORAGE_KEY, nextSerialized);
      }
    } catch {
      // Ignore storage write errors so the app remains usable in restricted browsers.
    }
  });
}
