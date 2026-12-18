import type { Cents } from '../shared/lib/money';

export interface Product {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly priceInCents: Cents;
  readonly stock: number;
  readonly imageUrl: string;
}

export interface StockItem {
  readonly productId: string;
  readonly available: number;
}

export interface PricingConfig {
  readonly baseFeeInCents: Cents;
  readonly deliveryFeeInCents: Cents;
  readonly minimumTotalInCents: Cents;
  readonly currency: string;
}

export interface CustomerInput {
  readonly email: string;
  readonly fullName: string;
  readonly phone: string;
}

export interface Customer extends CustomerInput {
  readonly id: string;
}

export type CardBrand = 'VISA' | 'MASTERCARD';

export interface DeliveryInput {
  readonly recipientName: string;
  readonly phone: string;
  readonly addressLine: string;
  readonly city: string;
  readonly region: string;
}

export interface OrderItemInput {
  readonly productId: string;
  readonly quantity: number;
}

export interface CreateTransactionPaymentInput {
  readonly cardToken: string;
  readonly installments: number;
  readonly acceptanceToken: string;
  readonly personalDataAuthToken: string;
  readonly card: {
    readonly brand: CardBrand;
    readonly lastFour: string;
  };
}

export interface CreateTransactionRequest {
  readonly customerId: string;
  readonly items: readonly OrderItemInput[];
  readonly delivery: DeliveryInput;
  readonly payment: CreateTransactionPaymentInput;
}

export type TransactionStatus = 'PENDING' | 'APPROVED' | 'DECLINED' | 'VOIDED' | 'ERROR';

export interface TransactionItem {
  readonly productId: string;
  readonly quantity: number;
  readonly unitPriceInCents: Cents;
}

export interface TransactionDelivery extends DeliveryInput {
  readonly id: string;
  readonly status: string;
}

export interface TransactionView {
  readonly id: string;
  readonly reference: string;
  readonly status: TransactionStatus;
  readonly items: readonly TransactionItem[];
  readonly subtotalInCents: Cents;
  readonly baseFeeInCents: Cents;
  readonly deliveryFeeInCents: Cents;
  readonly totalInCents: Cents;
  readonly currency: string;
  readonly card: {
    readonly brand: string;
    readonly lastFour: string;
  };
  readonly statusMessage: string | null;
  readonly createdAt: string;
  readonly finalizedAt: string | null;
  readonly delivery: TransactionDelivery;
}

export interface InsufficientStockDetail {
  readonly productId: string;
  readonly requested: number;
  readonly available: number;
}

/** Extracts typed stock shortfall items from a 409 INSUFFICIENT_STOCK error payload. */
export function parseInsufficientStockDetails(details: unknown): InsufficientStockDetail[] {
  if (!Array.isArray(details)) {
    return [];
  }

  return details.filter((entry): entry is InsufficientStockDetail => {
    if (typeof entry !== 'object' || entry === null) {
      return false;
    }
    const candidate = entry as Record<string, unknown>;
    return (
      typeof candidate.productId === 'string' &&
      typeof candidate.requested === 'number' &&
      typeof candidate.available === 'number'
    );
  });
}

interface ApiErrorPayload {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details?: unknown;
  };
}

/**
 * Typed error raised by the API client so slices and screens can branch on stable
 * backend error codes (e.g. PRODUCT_NOT_FOUND, INSUFFICIENT_STOCK) without parsing JSON.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const API_BASE = '/api';

function isApiErrorPayload(value: unknown): value is ApiErrorPayload {
  if (typeof value !== 'object' || value === null || !('error' in value)) {
    return false;
  }
  const inner = (value as { error: unknown }).error;
  return (
    typeof inner === 'object' &&
    inner !== null &&
    'code' in inner &&
    typeof (inner as { code: unknown }).code === 'string' &&
    'message' in inner &&
    typeof (inner as { message: unknown }).message === 'string'
  );
}

/**
 * Small typed wrapper over fetch targeting our same-origin `/api` prefix.
 * Components talk to slices/services instead of calling fetch directly.
 */
export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set('Accept', 'application/json');
  if (init?.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Unable to reach the server. Please check your connection and try again.',
    );
  }

  if (!response.ok) {
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (isApiErrorPayload(payload)) {
      throw new ApiError(
        response.status,
        payload.error.code,
        payload.error.message,
        payload.error.details,
      );
    }

    throw new ApiError(
      response.status,
      'HTTP_ERROR',
      response.statusText || `Request failed with status ${response.status}`,
    );
  }

  return (await response.json()) as T;
}

export function getProducts(): Promise<Product[]> {
  return apiRequest<Product[]>('/products');
}

export function getProductById(id: string): Promise<Product> {
  return apiRequest<Product>(`/products/${encodeURIComponent(id)}`);
}

export function getStock(productIds: readonly string[]): Promise<StockItem[]> {
  if (productIds.length === 0) {
    return Promise.resolve([]);
  }
  const encodedIds = productIds.map((id) => encodeURIComponent(id)).join(',');
  return apiRequest<StockItem[]>(`/stock?productIds=${encodedIds}`);
}

export function getPricing(): Promise<PricingConfig> {
  return apiRequest<PricingConfig>('/pricing');
}

export function createCustomer(input: CustomerInput): Promise<Customer> {
  return apiRequest<Customer>('/customers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function createTransaction(
  input: CreateTransactionRequest,
  idempotencyKey: string,
): Promise<TransactionView> {
  return apiRequest<TransactionView>('/transactions', {
    method: 'POST',
    headers: {
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(input),
  });
}

export function getTransactionById(id: string): Promise<TransactionView> {
  return apiRequest<TransactionView>(`/transactions/${encodeURIComponent(id)}`);
}
