import type { Customer } from '../../domain/customer/customer.js';
import type { Delivery } from '../../domain/delivery/delivery.js';
import type {
  InsufficientStockError,
  Product,
} from '../../domain/product/product.js';
import type { Result } from '../../domain/shared/result.js';
import type { OrderLine } from '../../domain/transaction/order-line.js';
import type { Transaction } from '../../domain/transaction/transaction.js';
import type { PaymentEvent } from './payment-event-verifier.port.js';

/**
 * Persistence ports. The application only knows these interfaces; the database adapters
 * (TypeORM) implement them, and the tests use in-memory versions.
 */

export interface ProductRepository {
  findAll(): Promise<Product[]>;
  findById(id: string): Promise<Product | null>;
  /** Missing ids are simply absent from the answer. */
  findByIds(ids: readonly string[]): Promise<Product[]>;
  /**
   * Takes the units of every line out of the stock, all or nothing, so they cannot be sold twice
   * while the payment is pending (D-006). Fails with every line that does not have enough stock.
   */
  reserveStock(
    lines: readonly OrderLine[],
  ): Promise<Result<void, InsufficientStockError>>;
  /** Puts the units back when a payment is not approved. */
  releaseStock(lines: readonly OrderLine[]): Promise<void>;
}

export interface CustomerRepository {
  findById(id: string): Promise<Customer | null>;
  /** Expects a normalized email. */
  findByEmail(email: string): Promise<Customer | null>;
  /** Inserts or updates. */
  save(customer: Customer): Promise<void>;
}

export interface TransactionRepository {
  findById(id: string): Promise<Transaction | null>;
  findByIdempotencyKey(key: string): Promise<Transaction | null>;
  findByExternalId(externalId: string): Promise<Transaction | null>;
  findByReference(reference: string): Promise<Transaction | null>;
  /** Inserts or updates. */
  save(transaction: Transaction): Promise<void>;
}

export interface DeliveryRepository {
  findById(id: string): Promise<Delivery | null>;
  findByTransactionId(transactionId: string): Promise<Delivery | null>;
  /** Inserts or updates. */
  save(delivery: Delivery): Promise<void>;
}

export interface PaymentEventRepository {
  /** Stores the event once. Returns false when an event with the same checksum was already stored. */
  recordIfNew(event: PaymentEvent, receivedAt: Date): Promise<boolean>;
}

export interface Repositories {
  readonly products: ProductRepository;
  readonly customers: CustomerRepository;
  readonly transactions: TransactionRepository;
  readonly deliveries: DeliveryRepository;
  readonly paymentEvents: PaymentEventRepository;
}
