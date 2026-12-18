import type { Customer } from '../../domain/customer/customer.js';
import {
  isDeliveryStatus,
  type Delivery,
} from '../../domain/delivery/delivery.js';
import type { Product } from '../../domain/product/product.js';
import { CURRENCY } from '../../domain/shared/money.js';
import {
  isTransactionStatus,
  type TransactionStatus,
} from '../../domain/transaction/transaction-status.js';
import type {
  Transaction,
  TransactionItem,
} from '../../domain/transaction/transaction.js';
import type {
  CustomerEntity,
  DeliveryEntity,
  ProductEntity,
  TransactionEntity,
  TransactionItemEntity,
} from './entities.js';

/**
 * Translates between table rows (entities) and domain objects. Plain functions, one per direction,
 * so each column has exactly one place where it is read and one where it is written.
 *
 * Reading a status the database CHECK would never allow means the data is corrupted: that is a bug,
 * not a business case, so it throws instead of returning a Result.
 */

export function toProduct(row: ProductEntity): Product {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    priceInCents: row.priceInCents,
    stock: row.stock,
    imageUrl: row.imageUrl,
  };
}

export function toCustomer(row: CustomerEntity): Customer {
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    phone: row.phone,
    createdAt: row.createdAt,
  };
}

export function toCustomerRow(customer: Customer): CustomerEntity {
  return {
    id: customer.id,
    email: customer.email,
    fullName: customer.fullName,
    phone: customer.phone,
    createdAt: customer.createdAt,
  };
}

function toTransactionStatus(value: string): TransactionStatus {
  if (!isTransactionStatus(value)) {
    throw new Error(`Unknown transaction status in the database: ${value}`);
  }
  return value;
}

export function toTransaction(
  row: TransactionEntity,
  itemRows: readonly TransactionItemEntity[],
): Transaction {
  if (row.currency !== CURRENCY) {
    throw new Error(`Unknown currency in the database: ${row.currency}`);
  }
  const items: TransactionItem[] = [...itemRows]
    .sort((a, b) => a.position - b.position)
    .map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
      unitPriceInCents: item.unitPriceInCents,
    }));
  return {
    id: row.id,
    reference: row.reference,
    idempotencyKey: row.idempotencyKey,
    customerId: row.customerId,
    status: toTransactionStatus(row.status),
    items,
    subtotalInCents: row.subtotalInCents,
    baseFeeInCents: row.baseFeeInCents,
    deliveryFeeInCents: row.deliveryFeeInCents,
    totalInCents: row.totalInCents,
    currency: row.currency,
    externalId: row.externalId,
    card: { brand: row.cardBrand, lastFour: row.cardLastFour },
    statusMessage: row.statusMessage,
    createdAt: row.createdAt,
    finalizedAt: row.finalizedAt,
  };
}

export function toTransactionRow(transaction: Transaction): TransactionEntity {
  return {
    id: transaction.id,
    reference: transaction.reference,
    idempotencyKey: transaction.idempotencyKey,
    customerId: transaction.customerId,
    status: transaction.status,
    subtotalInCents: transaction.subtotalInCents,
    baseFeeInCents: transaction.baseFeeInCents,
    deliveryFeeInCents: transaction.deliveryFeeInCents,
    totalInCents: transaction.totalInCents,
    currency: transaction.currency,
    externalId: transaction.externalId,
    cardBrand: transaction.card.brand,
    cardLastFour: transaction.card.lastFour,
    statusMessage: transaction.statusMessage,
    createdAt: transaction.createdAt,
    finalizedAt: transaction.finalizedAt,
  };
}

export function toTransactionItemRows(
  transaction: Transaction,
): TransactionItemEntity[] {
  return transaction.items.map((item, index) => ({
    transactionId: transaction.id,
    productId: item.productId,
    position: index,
    quantity: item.quantity,
    unitPriceInCents: item.unitPriceInCents,
  }));
}

export function toDelivery(row: DeliveryEntity): Delivery {
  if (!isDeliveryStatus(row.status)) {
    throw new Error(`Unknown delivery status in the database: ${row.status}`);
  }
  return {
    id: row.id,
    transactionId: row.transactionId,
    status: row.status,
    recipientName: row.recipientName,
    phone: row.phone,
    addressLine: row.addressLine,
    city: row.city,
    region: row.region,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toDeliveryRow(delivery: Delivery): DeliveryEntity {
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
