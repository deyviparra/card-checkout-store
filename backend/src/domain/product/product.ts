import type { DomainError } from '../shared/domain-error.js';
import type { Cents } from '../shared/money.js';

export interface Product {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly priceInCents: Cents;
  /** Units available to buy. Units of PENDING payments are already subtracted (reserved). */
  readonly stock: number;
  readonly imageUrl: string;
}

export interface StockShortage {
  readonly productId: string;
  readonly requested: number;
  readonly available: number;
}

export interface ProductNotFoundError extends DomainError<'PRODUCT_NOT_FOUND'> {
  readonly productIds: readonly string[];
}

/** Carries every line without enough stock, so the cart can flag each one. */
export interface InsufficientStockError extends DomainError<'INSUFFICIENT_STOCK'> {
  readonly shortages: readonly StockShortage[];
}

export function productNotFound(
  productIds: readonly string[],
): ProductNotFoundError {
  return {
    code: 'PRODUCT_NOT_FOUND',
    message: `Product not found: ${productIds.join(', ')}`,
    productIds,
  };
}

export function insufficientStock(
  shortages: readonly StockShortage[],
): InsufficientStockError {
  return {
    code: 'INSUFFICIENT_STOCK',
    message: 'Some products do not have enough stock',
    shortages,
  };
}
