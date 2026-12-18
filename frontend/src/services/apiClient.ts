import type { Cents } from '../shared/lib/money';

export interface Product {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly priceInCents: Cents;
  readonly stock: number;
  readonly imageUrl: string;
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
