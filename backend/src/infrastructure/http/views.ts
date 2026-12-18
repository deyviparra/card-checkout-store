import type { TransactionWithDelivery } from '../../application/use-cases/transaction-delivery.use-cases.js';
import type { Customer } from '../../domain/customer/customer.js';
import type { Delivery } from '../../domain/delivery/delivery.js';

/**
 * What the API returns. Written by hand instead of serializing domain objects, so adding a field to
 * the domain never leaks it to clients by accident (for example, the idempotency key).
 */

export function toCustomerView(customer: Customer) {
  return {
    id: customer.id,
    email: customer.email,
    fullName: customer.fullName,
    phone: customer.phone,
  };
}

export function toDeliveryView(delivery: Delivery) {
  return {
    id: delivery.id,
    transactionId: delivery.transactionId,
    status: delivery.status,
    recipientName: delivery.recipientName,
    phone: delivery.phone,
    addressLine: delivery.addressLine,
    city: delivery.city,
    region: delivery.region,
    createdAt: delivery.createdAt,
    updatedAt: delivery.updatedAt,
  };
}

export function toTransactionView({
  transaction,
  delivery,
}: TransactionWithDelivery) {
  return {
    id: transaction.id,
    reference: transaction.reference,
    status: transaction.status,
    items: transaction.items,
    subtotalInCents: transaction.subtotalInCents,
    baseFeeInCents: transaction.baseFeeInCents,
    deliveryFeeInCents: transaction.deliveryFeeInCents,
    totalInCents: transaction.totalInCents,
    currency: transaction.currency,
    card: transaction.card,
    statusMessage: transaction.statusMessage,
    createdAt: transaction.createdAt,
    finalizedAt: transaction.finalizedAt,
    delivery: toDeliveryView(delivery),
  };
}
