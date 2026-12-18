import { In, type EntityManager, type FindOptionsWhere } from 'typeorm';
import type { PaymentEvent } from '../../application/ports/payment-event-verifier.port.js';
import type {
  CustomerRepository,
  DeliveryRepository,
  PaymentEventRepository,
  ProductRepository,
  Repositories,
  TransactionRepository,
} from '../../application/ports/repositories.port.js';
import type { Customer } from '../../domain/customer/customer.js';
import type { Delivery } from '../../domain/delivery/delivery.js';
import {
  insufficientStock,
  type InsufficientStockError,
  type Product,
  type StockShortage,
} from '../../domain/product/product.js';
import { err, ok, type Result } from '../../domain/shared/result.js';
import type { OrderLine } from '../../domain/transaction/order-line.js';
import type { Transaction } from '../../domain/transaction/transaction.js';
import {
  CustomerEntity,
  DeliveryEntity,
  PaymentEventEntity,
  ProductEntity,
  TransactionEntity,
  TransactionItemEntity,
} from './entities.js';
import {
  toCustomer,
  toCustomerRow,
  toDelivery,
  toDeliveryRow,
  toProduct,
  toTransaction,
  toTransactionItemRows,
  toTransactionRow,
} from './mappers.js';

/**
 * Database adapters for the persistence ports. Each one works with the EntityManager it receives:
 * the default one (each statement on its own) or the one of an open transaction (TypeOrmUnitOfWork).
 * The use cases cannot tell the difference, which is the point of the ports.
 */

/** Same order for everyone, so two purchases never lock the same rows in opposite order (deadlock). */
function byProductId(a: OrderLine, b: OrderLine): number {
  return a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0;
}

export class TypeOrmProductRepository implements ProductRepository {
  constructor(private readonly manager: EntityManager) {}

  async findAll(): Promise<Product[]> {
    const rows = await this.manager.find(ProductEntity, {
      order: { name: 'ASC' },
    });
    return rows.map(toProduct);
  }

  async findById(id: string): Promise<Product | null> {
    const row = await this.manager.findOneBy(ProductEntity, { id });
    return row ? toProduct(row) : null;
  }

  async findByIds(ids: readonly string[]): Promise<Product[]> {
    if (ids.length === 0) return [];
    const rows = await this.manager.findBy(ProductEntity, { id: In([...ids]) });
    return rows.map(toProduct);
  }

  /**
   * One conditional UPDATE per line: `stock = stock - qty WHERE stock >= qty`. Postgres locks the
   * row and checks the condition again with the latest value, so two buyers can never take the same
   * last unit (D-006). Lines that did not fit are collected; the Unit of Work then rolls back the
   * lines that did, which makes the whole reservation all or nothing. Call it inside run().
   */
  async reserveStock(
    lines: readonly OrderLine[],
  ): Promise<Result<void, InsufficientStockError>> {
    const shortages: StockShortage[] = [];
    for (const line of [...lines].sort(byProductId)) {
      const result = await this.manager
        .createQueryBuilder()
        .update(ProductEntity)
        .set({
          stock: () => 'stock - :quantity',
          updatedAt: () => 'now()',
        })
        .where('id = :id AND stock >= :quantity', {
          id: line.productId,
          quantity: line.quantity,
        })
        .execute();

      if (result.affected === 0) {
        const product = await this.manager.findOneBy(ProductEntity, {
          id: line.productId,
        });
        shortages.push({
          productId: line.productId,
          requested: line.quantity,
          available: product?.stock ?? 0,
        });
      }
    }
    return shortages.length > 0
      ? err(insufficientStock(shortages))
      : ok(undefined);
  }

  async releaseStock(lines: readonly OrderLine[]): Promise<void> {
    for (const line of [...lines].sort(byProductId)) {
      await this.manager
        .createQueryBuilder()
        .update(ProductEntity)
        .set({
          stock: () => 'stock + :quantity',
          updatedAt: () => 'now()',
        })
        .where('id = :id', { id: line.productId, quantity: line.quantity })
        .execute();
    }
  }
}

export class TypeOrmCustomerRepository implements CustomerRepository {
  constructor(private readonly manager: EntityManager) {}

  async findById(id: string): Promise<Customer | null> {
    const row = await this.manager.findOneBy(CustomerEntity, { id });
    return row ? toCustomer(row) : null;
  }

  async findByEmail(email: string): Promise<Customer | null> {
    const row = await this.manager.findOneBy(CustomerEntity, { email });
    return row ? toCustomer(row) : null;
  }

  /** INSERT ... ON CONFLICT (id) DO UPDATE: one statement for "create or update". */
  async save(customer: Customer): Promise<void> {
    await this.manager.upsert(CustomerEntity, toCustomerRow(customer), ['id']);
  }
}

export class TypeOrmTransactionRepository implements TransactionRepository {
  constructor(private readonly manager: EntityManager) {}

  findById(id: string): Promise<Transaction | null> {
    return this.findOne({ id });
  }

  findByIdempotencyKey(idempotencyKey: string): Promise<Transaction | null> {
    return this.findOne({ idempotencyKey });
  }

  findByExternalId(externalId: string): Promise<Transaction | null> {
    return this.findOne({ externalId });
  }

  findByReference(reference: string): Promise<Transaction | null> {
    return this.findOne({ reference });
  }

  /**
   * Upserts the header. The items never change after a purchase is created (prices are frozen), so
   * they are inserted only the first time; `ON CONFLICT DO NOTHING` skips them on later saves.
   */
  async save(transaction: Transaction): Promise<void> {
    await this.manager.upsert(
      TransactionEntity,
      toTransactionRow(transaction),
      ['id'],
    );
    await this.manager
      .createQueryBuilder()
      .insert()
      .into(TransactionItemEntity)
      .values(toTransactionItemRows(transaction))
      .orIgnore()
      .execute();
  }

  private async findOne(
    where: FindOptionsWhere<TransactionEntity>,
  ): Promise<Transaction | null> {
    const row = await this.manager.findOneBy(TransactionEntity, where);
    if (!row) return null;
    const items = await this.manager.findBy(TransactionItemEntity, {
      transactionId: row.id,
    });
    return toTransaction(row, items);
  }
}

export class TypeOrmDeliveryRepository implements DeliveryRepository {
  constructor(private readonly manager: EntityManager) {}

  async findById(id: string): Promise<Delivery | null> {
    const row = await this.manager.findOneBy(DeliveryEntity, { id });
    return row ? toDelivery(row) : null;
  }

  async findByTransactionId(transactionId: string): Promise<Delivery | null> {
    const row = await this.manager.findOneBy(DeliveryEntity, { transactionId });
    return row ? toDelivery(row) : null;
  }

  async save(delivery: Delivery): Promise<void> {
    await this.manager.upsert(DeliveryEntity, toDeliveryRow(delivery), ['id']);
  }
}

export class TypeOrmPaymentEventRepository implements PaymentEventRepository {
  constructor(private readonly manager: EntityManager) {}

  /**
   * `INSERT ... ON CONFLICT (checksum) DO NOTHING RETURNING id`: the unique index decides, so two
   * copies of the same event arriving at the same moment cannot both be processed.
   */
  async recordIfNew(event: PaymentEvent, receivedAt: Date): Promise<boolean> {
    const result = await this.manager
      .createQueryBuilder()
      .insert()
      .into(PaymentEventEntity)
      .values({
        eventType: event.eventType,
        externalTransactionId: event.externalId,
        reference: event.reference,
        checksum: event.checksum,
        payload: { ...event, sentAt: event.sentAt.toISOString() },
        receivedAt,
      })
      .orIgnore()
      .returning('id')
      .execute();
    return (result.raw as unknown[]).length === 1;
  }
}

/** The five repositories, all bound to the same EntityManager. */
export function createRepositories(manager: EntityManager): Repositories {
  return {
    products: new TypeOrmProductRepository(manager),
    customers: new TypeOrmCustomerRepository(manager),
    transactions: new TypeOrmTransactionRepository(manager),
    deliveries: new TypeOrmDeliveryRepository(manager),
    paymentEvents: new TypeOrmPaymentEventRepository(manager),
  };
}
