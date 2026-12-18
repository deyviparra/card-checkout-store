import {
  productNotFound,
  type Product,
  type ProductNotFoundError,
} from '../product/product.js';
import type { DomainError } from '../shared/domain-error.js';
import type { Cents } from '../shared/money.js';
import { err, ok, type Result } from '../shared/result.js';
import type { OrderLine } from '../transaction/order-line.js';

/** Store configuration, never sent by the client (D-005). */
export interface PricingPolicy {
  /** Charged on every order. */
  readonly baseFeeInCents: Cents;
  readonly deliveryFeeInCents: Cents;
  /** Smallest total the payment gateway accepts. */
  readonly minimumTotalInCents: Cents;
}

export interface PricedLine {
  readonly productId: string;
  readonly quantity: number;
  /** Price at the moment of the purchase, frozen in the transaction. */
  readonly unitPriceInCents: Cents;
  readonly lineTotalInCents: Cents;
}

export interface PricedOrder {
  readonly lines: readonly PricedLine[];
  readonly subtotalInCents: Cents;
  readonly baseFeeInCents: Cents;
  readonly deliveryFeeInCents: Cents;
  /** subtotal + base fee + delivery fee */
  readonly totalInCents: Cents;
}

export interface BelowMinimumAmountError extends DomainError<'BELOW_MINIMUM_AMOUNT'> {
  readonly totalInCents: Cents;
  readonly minimumTotalInCents: Cents;
}

/** Prices every line with the store's own prices and adds the fees. Fails if a product does not exist. */
export function priceOrder(
  lines: readonly OrderLine[],
  products: readonly Product[],
  policy: PricingPolicy,
): Result<PricedOrder, ProductNotFoundError> {
  const productsById = new Map(
    products.map((product) => [product.id, product]),
  );

  const pricedLines: PricedLine[] = [];
  const missingIds: string[] = [];
  for (const line of lines) {
    const product = productsById.get(line.productId);
    if (!product) {
      missingIds.push(line.productId);
      continue;
    }
    pricedLines.push({
      productId: line.productId,
      quantity: line.quantity,
      unitPriceInCents: product.priceInCents,
      lineTotalInCents: product.priceInCents * line.quantity,
    });
  }

  if (missingIds.length > 0) {
    return err(productNotFound(missingIds));
  }

  const subtotalInCents = pricedLines.reduce(
    (sum, line) => sum + line.lineTotalInCents,
    0,
  );

  return ok({
    lines: pricedLines,
    subtotalInCents,
    baseFeeInCents: policy.baseFeeInCents,
    deliveryFeeInCents: policy.deliveryFeeInCents,
    totalInCents:
      subtotalInCents + policy.baseFeeInCents + policy.deliveryFeeInCents,
  });
}

export function ensureMinimumTotal(
  order: PricedOrder,
  policy: PricingPolicy,
): Result<PricedOrder, BelowMinimumAmountError> {
  if (order.totalInCents < policy.minimumTotalInCents) {
    return err({
      code: 'BELOW_MINIMUM_AMOUNT',
      message: `The total must be at least ${policy.minimumTotalInCents} cents`,
      totalInCents: order.totalInCents,
      minimumTotalInCents: policy.minimumTotalInCents,
    });
  }
  return ok(order);
}
