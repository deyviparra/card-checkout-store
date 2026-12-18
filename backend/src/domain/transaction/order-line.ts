import type { DomainError } from '../shared/domain-error.js';
import { err, ok, type Result } from '../shared/result.js';

/** What the customer asks to buy. Prices never come from the client (D-005). */
export interface OrderLine {
  readonly productId: string;
  readonly quantity: number;
}

export const MAX_ORDER_LINES = 20;
export const MAX_QUANTITY_PER_LINE = 99;

export type InvalidOrderError = DomainError<'INVALID_ORDER'>;

function invalidOrder(message: string): InvalidOrderError {
  return { code: 'INVALID_ORDER', message };
}

/** Checks the cart shape: 1 to 20 lines, each product once, whole quantities from 1 to 99. */
export function validateOrderLines(
  lines: readonly OrderLine[],
): Result<readonly OrderLine[], InvalidOrderError> {
  if (lines.length === 0) {
    return err(invalidOrder('The order has no products'));
  }
  if (lines.length > MAX_ORDER_LINES) {
    return err(
      invalidOrder(
        `The order cannot have more than ${MAX_ORDER_LINES} products`,
      ),
    );
  }

  const productIds = new Set(lines.map((line) => line.productId));
  if (productIds.size !== lines.length) {
    return err(invalidOrder('Each product can appear only once in the order'));
  }

  const badLine = lines.find(
    (line) =>
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > MAX_QUANTITY_PER_LINE,
  );
  if (badLine) {
    return err(
      invalidOrder(
        `Quantity for product ${badLine.productId} must be between 1 and ${MAX_QUANTITY_PER_LINE}`,
      ),
    );
  }

  return ok(lines);
}
