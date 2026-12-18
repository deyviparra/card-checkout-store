import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it } from '@jest/globals';
import type { DataSource } from 'typeorm';
import type { IdGenerator } from '../../application/ports/system.port.js';
import { CreateTransactionUseCase } from '../../application/use-cases/create-transaction.use-case.js';
import type { Customer } from '../../domain/customer/customer.js';
import { err, ok } from '../../domain/shared/result.js';
import { FixedClock } from '../../../test/support/in-memory.js';
import {
  command,
  fakeGateway,
  pricing,
} from '../../../test/support/fixtures.js';
import {
  createTestDataSource,
  describeWithPostgres,
  truncateAll,
} from '../../../test/support/postgres.js';
import { SEED_PRODUCTS, seedProducts } from './seed.js';
import { createRepositories } from './typeorm-repositories.js';
import { TypeOrmUnitOfWork } from './typeorm-unit-of-work.js';

const [dripper, , , , kettle, grinder] = SEED_PRODUCTS;

class RandomIds implements IdGenerator {
  newId(): string {
    return randomUUID();
  }

  newReference(): string {
    return `REF-${randomUUID()}`;
  }
}

const customer: Customer = {
  id: '7a2b1c3d-0000-4000-8000-000000000001',
  email: 'ana@mail.com',
  fullName: 'Ana Gómez',
  phone: '3001234567',
  createdAt: new Date('2026-12-01T00:00:00Z'),
};

describeWithPostgres('TypeOrmUnitOfWork (Postgres)', () => {
  let dataSource: DataSource;
  let unitOfWork: TypeOrmUnitOfWork;

  async function stockOf(productId: string): Promise<number | undefined> {
    const product = await createRepositories(
      dataSource.manager,
    ).products.findById(productId);
    return product?.stock;
  }

  beforeAll(async () => {
    dataSource = await createTestDataSource('test_unit_of_work');
    unitOfWork = new TypeOrmUnitOfWork(dataSource);
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await truncateAll(dataSource);
    await seedProducts(dataSource);
  });

  it('commits the work when it returns Ok', async () => {
    const result = await unitOfWork.run(async (repositories) => {
      await repositories.customers.save(customer);
      return ok('saved');
    });

    expect(result).toEqual(ok('saved'));
    const repositories = createRepositories(dataSource.manager);
    expect(await repositories.customers.findById(customer.id)).toEqual(
      customer,
    );
  });

  it('rolls back the lines that fit when another line has no stock (all or nothing)', async () => {
    const result = await unitOfWork.run((repositories) =>
      repositories.products.reserveStock([
        { productId: dripper.id, quantity: 2 },
        { productId: grinder.id, quantity: 4 },
      ]),
    );

    expect(result.ok).toBe(false);
    expect(await stockOf(dripper.id)).toBe(dripper.stock);
    expect(await stockOf(grinder.id)).toBe(grinder.stock);
  });

  it('rolls back and rethrows when the work throws', async () => {
    await expect(
      unitOfWork.run(async (repositories) => {
        await repositories.products.reserveStock([
          { productId: kettle.id, quantity: 1 },
        ]);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    expect(await stockOf(kettle.id)).toBe(kettle.stock);
  });

  it('rolls back a plain Err even when nothing failed in the database', async () => {
    const result = await unitOfWork.run(async (repositories) => {
      await repositories.customers.save(customer);
      return err({ code: 'SOMETHING_ELSE', message: 'changed my mind' });
    });

    expect(result.ok).toBe(false);
    const repositories = createRepositories(dataSource.manager);
    expect(await repositories.customers.findById(customer.id)).toBeNull();
  });

  it('never sells the same unit twice when buyers race for the last units', async () => {
    // 3 grinders in stock and 8 buyers wanting one each, all at the same time.
    const attempts = await Promise.all(
      Array.from({ length: 8 }, () =>
        unitOfWork.run((repositories) =>
          repositories.products.reserveStock([
            { productId: grinder.id, quantity: 1 },
          ]),
        ),
      ),
    );

    expect(attempts.filter((attempt) => attempt.ok)).toHaveLength(3);
    expect(await stockOf(grinder.id)).toBe(0);
  });

  it('runs the whole purchase against Postgres: stock, transaction and delivery', async () => {
    await createRepositories(dataSource.manager).customers.save(customer);
    const repositories = createRepositories(dataSource.manager);
    const createTransaction = new CreateTransactionUseCase({
      unitOfWork,
      products: repositories.products,
      customers: repositories.customers,
      transactions: repositories.transactions,
      deliveries: repositories.deliveries,
      gateway: fakeGateway(),
      clock: new FixedClock(),
      ids: new RandomIds(),
      pricing,
    });

    const result = await createTransaction.execute(
      command({
        customerId: customer.id,
        items: [
          { productId: kettle.id, quantity: 1 },
          { productId: dripper.id, quantity: 2 },
        ],
      }),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { transaction, delivery } = result.value;
    expect(await repositories.transactions.findById(transaction.id)).toEqual(
      transaction,
    );
    expect(await repositories.deliveries.findById(delivery.id)).toEqual(
      delivery,
    );
    expect(transaction.externalId).toBe(`ext-${transaction.reference}`);
    expect(await stockOf(kettle.id)).toBe(kettle.stock - 1);
    expect(await stockOf(dripper.id)).toBe(dripper.stock - 2);
  });
});
