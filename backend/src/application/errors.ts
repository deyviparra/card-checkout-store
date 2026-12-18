import type { DomainError } from '../domain/shared/domain-error.js';

export type CustomerNotFoundError = DomainError<'CUSTOMER_NOT_FOUND'>;
export type TransactionNotFoundError = DomainError<'TRANSACTION_NOT_FOUND'>;
export type DeliveryNotFoundError = DomainError<'DELIVERY_NOT_FOUND'>;

export function customerNotFound(id: string): CustomerNotFoundError {
  return { code: 'CUSTOMER_NOT_FOUND', message: `Customer not found: ${id}` };
}

export function transactionNotFound(id: string): TransactionNotFoundError {
  return {
    code: 'TRANSACTION_NOT_FOUND',
    message: `Transaction not found: ${id}`,
  };
}

export function deliveryNotFound(id: string): DeliveryNotFoundError {
  return { code: 'DELIVERY_NOT_FOUND', message: `Delivery not found: ${id}` };
}
