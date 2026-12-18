import type { Product } from '../product/product.js';
import { err } from '../shared/result.js';
import {
  ensureMinimumTotal,
  priceOrder,
  type PricedOrder,
  type PricingPolicy,
} from './pricing.js';

const policy: PricingPolicy = {
  baseFeeInCents: 300_000, // 3.000 COP
  deliveryFeeInCents: 1_000_000, // 10.000 COP
  minimumTotalInCents: 150_000, // 1.500 COP
};

const product = (id: string, priceInCents: number): Product => ({
  id,
  name: `Product ${id}`,
  description: '',
  priceInCents,
  stock: 10,
  imageUrl: '',
});

describe('priceOrder', () => {
  const products = [product('a', 5_000_000), product('b', 1_250_000)];

  it('uses the store prices and adds both fees', () => {
    const result = priceOrder(
      [
        { productId: 'a', quantity: 2 },
        { productId: 'b', quantity: 1 },
      ],
      products,
      policy,
    );

    expect(result.ok && result.value).toEqual({
      lines: [
        {
          productId: 'a',
          quantity: 2,
          unitPriceInCents: 5_000_000,
          lineTotalInCents: 10_000_000,
        },
        {
          productId: 'b',
          quantity: 1,
          unitPriceInCents: 1_250_000,
          lineTotalInCents: 1_250_000,
        },
      ],
      subtotalInCents: 11_250_000,
      baseFeeInCents: 300_000,
      deliveryFeeInCents: 1_000_000,
      totalInCents: 12_550_000,
    });
  });

  it('reports every product that does not exist', () => {
    const result = priceOrder(
      [
        { productId: 'a', quantity: 1 },
        { productId: 'x', quantity: 1 },
        { productId: 'y', quantity: 1 },
      ],
      products,
      policy,
    );

    expect(result).toEqual(
      err({
        code: 'PRODUCT_NOT_FOUND',
        message: 'Product not found: x, y',
        productIds: ['x', 'y'],
      }),
    );
  });
});

describe('ensureMinimumTotal', () => {
  const orderWithTotal = (totalInCents: number): PricedOrder => ({
    lines: [],
    subtotalInCents: 0,
    baseFeeInCents: 0,
    deliveryFeeInCents: 0,
    totalInCents,
  });

  it('accepts a total equal to the minimum', () => {
    expect(ensureMinimumTotal(orderWithTotal(150_000), policy).ok).toBe(true);
  });

  it('rejects a total below the minimum', () => {
    expect(ensureMinimumTotal(orderWithTotal(149_999), policy)).toEqual(
      err({
        code: 'BELOW_MINIMUM_AMOUNT',
        message: 'The total must be at least 150000 cents',
        totalInCents: 149_999,
        minimumTotalInCents: 150_000,
      }),
    );
  });
});
