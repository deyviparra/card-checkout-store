import { err } from '../shared/result.js';
import {
  MAX_ORDER_LINES,
  validateOrderLines,
  type OrderLine,
} from './order-line.js';

const line = (productId: string, quantity = 1): OrderLine => ({
  productId,
  quantity,
});

describe('validateOrderLines', () => {
  it('accepts a valid cart', () => {
    const lines = [line('a', 2), line('b', 99)];
    expect(validateOrderLines(lines).ok).toBe(true);
  });

  it('rejects an empty cart', () => {
    expect(validateOrderLines([])).toEqual(
      err({ code: 'INVALID_ORDER', message: 'The order has no products' }),
    );
  });

  it(`rejects more than ${MAX_ORDER_LINES} lines`, () => {
    const lines = Array.from({ length: MAX_ORDER_LINES + 1 }, (_, index) =>
      line(`p${index}`),
    );
    expect(validateOrderLines(lines).ok).toBe(false);
  });

  it('rejects the same product twice', () => {
    const result = validateOrderLines([line('a'), line('a')]);
    expect(
      result.match({ ok: () => '', err: (error) => error.message }),
    ).toMatch(/only once/);
  });

  it.each([0, -1, 100, 1.5])('rejects quantity %p', (quantity) => {
    const result = validateOrderLines([line('a', quantity)]);
    expect(
      result.match({ ok: () => '', err: (error) => error.message }),
    ).toMatch(/product a must be between 1 and 99/);
  });
});
