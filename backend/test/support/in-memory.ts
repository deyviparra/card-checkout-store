import type { PaymentEvent } from '../../src/application/ports/payment-event-verifier.port.js';
import type {
  CustomerRepository,
  DeliveryRepository,
  PaymentEventRepository,
  ProductRepository,
  Repositories,
  TransactionRepository,
} from '../../src/application/ports/repositories.port.js';
import type {
  Clock,
  IdGenerator,
} from '../../src/application/ports/system.port.js';
import type { UnitOfWork } from '../../src/application/ports/unit-of-work.port.js';
import type { Customer } from '../../src/domain/customer/customer.js';
import type { Delivery } from '../../src/domain/delivery/delivery.js';
import {
  insufficientStock,
  type InsufficientStockError,
  type Product,
  type StockShortage,
} from '../../src/domain/product/product.js';
import { err, ok, type Result } from '../../src/domain/shared/result.js';
import type { OrderLine } from '../../src/domain/transaction/order-line.js';
import type { Transaction } from '../../src/domain/transaction/transaction.js';

/**
 * In-memory implementations of the ports, for use case tests. They behave like the database
 * adapters must: atomic stock reservation, unique event checksums and real rollbacks.
 */
export interface StoreState {
  products: Map<string, Product>;
  customers: Map<string, Customer>;
  transactions: Map<string, Transaction>;
  deliveries: Map<string, Delivery>;
  eventChecksums: Set<string>;
}

export class InMemoryStore implements Repositories {
  state: StoreState = {
    products: new Map(),
    customers: new Map(),
    transactions: new Map(),
    deliveries: new Map(),
    eventChecksums: new Set(),
  };

  readonly products: ProductRepository = {
    findAll: async () => [...this.state.products.values()],
    findById: async (id) => this.state.products.get(id) ?? null,
    findByIds: async (ids) =>
      ids.flatMap((id) => {
        const product = this.state.products.get(id);
        return product ? [product] : [];
      }),
    reserveStock: async (lines) => this.reserveStock(lines),
    releaseStock: async (lines) => {
      for (const line of lines) {
        const product = this.state.products.get(line.productId);
        if (product) {
          this.state.products.set(product.id, {
            ...product,
            stock: product.stock + line.quantity,
          });
        }
      }
    },
  };

  readonly customers: CustomerRepository = {
    findById: async (id) => this.state.customers.get(id) ?? null,
    findByEmail: async (email) =>
      [...this.state.customers.values()].find((c) => c.email === email) ?? null,
    save: async (customer) => {
      this.state.customers.set(customer.id, customer);
    },
  };

  readonly transactions: TransactionRepository = {
    findById: async (id) => this.state.transactions.get(id) ?? null,
    findByIdempotencyKey: async (key) =>
      this.findTransaction((t) => t.idempotencyKey === key),
    findByExternalId: async (externalId) =>
      this.findTransaction((t) => t.externalId === externalId),
    findByReference: async (reference) =>
      this.findTransaction((t) => t.reference === reference),
    save: async (transaction) => {
      this.state.transactions.set(transaction.id, transaction);
    },
  };

  readonly deliveries: DeliveryRepository = {
    findById: async (id) => this.state.deliveries.get(id) ?? null,
    findByTransactionId: async (transactionId) =>
      [...this.state.deliveries.values()].find(
        (d) => d.transactionId === transactionId,
      ) ?? null,
    save: async (delivery) => {
      this.state.deliveries.set(delivery.id, delivery);
    },
  };

  readonly paymentEvents: PaymentEventRepository = {
    recordIfNew: async (event: PaymentEvent) => {
      if (this.state.eventChecksums.has(event.checksum)) return false;
      this.state.eventChecksums.add(event.checksum);
      return true;
    },
  };

  addProduct(product: Product): void {
    this.state.products.set(product.id, product);
  }

  stockOf(productId: string): number | undefined {
    return this.state.products.get(productId)?.stock;
  }

  private findTransaction(
    predicate: (transaction: Transaction) => boolean,
  ): Transaction | null {
    return [...this.state.transactions.values()].find(predicate) ?? null;
  }

  /** Same rule as the SQL `UPDATE ... WHERE stock >= qty`, line by line, collecting every shortage. */
  private reserveStock(
    lines: readonly OrderLine[],
  ): Result<void, InsufficientStockError> {
    const shortages: StockShortage[] = [];
    for (const line of lines) {
      const product = this.state.products.get(line.productId);
      const available = product?.stock ?? 0;
      if (!product || available < line.quantity) {
        shortages.push({
          productId: line.productId,
          requested: line.quantity,
          available,
        });
        continue;
      }
      this.state.products.set(product.id, {
        ...product,
        stock: available - line.quantity,
      });
    }
    return shortages.length > 0
      ? err(insufficientStock(shortages))
      : ok(undefined);
  }
}

/** Copies the state before the work and puts it back on Err or on an exception, like a ROLLBACK. */
export class InMemoryUnitOfWork implements UnitOfWork {
  commits = 0;
  rollbacks = 0;

  constructor(private readonly store: InMemoryStore) {}

  async run<T, E>(
    work: (repositories: Repositories) => PromiseLike<Result<T, E>>,
  ): Promise<Result<T, E>> {
    const snapshot = structuredClone(this.store.state);
    try {
      const result = await work(this.store);
      if (result.ok) {
        this.commits += 1;
      } else {
        this.store.state = snapshot;
        this.rollbacks += 1;
      }
      return result;
    } catch (error) {
      this.store.state = snapshot;
      this.rollbacks += 1;
      throw error;
    }
  }
}

export class FixedClock implements Clock {
  constructor(public current = new Date('2026-12-18T10:00:00Z')) {}

  now(): Date {
    return this.current;
  }
}

export class SequentialIds implements IdGenerator {
  private next = 1;

  newId(): string {
    return `id-${this.next++}`;
  }

  newReference(): string {
    return `REF-${this.next++}`;
  }
}
