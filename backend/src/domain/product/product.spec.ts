import { insufficientStock, productNotFound } from './product.js';

describe('product errors', () => {
  it('product not found lists the ids', () => {
    expect(productNotFound(['a', 'b'])).toEqual({
      code: 'PRODUCT_NOT_FOUND',
      message: 'Product not found: a, b',
      productIds: ['a', 'b'],
    });
  });

  it('insufficient stock keeps one entry per line, for the cart', () => {
    const shortages = [{ productId: 'a', requested: 3, available: 1 }];
    expect(insufficientStock(shortages)).toEqual({
      code: 'INSUFFICIENT_STOCK',
      message: 'Some products do not have enough stock',
      shortages,
    });
  });
});
