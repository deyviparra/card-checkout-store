import { afterAll, beforeAll, expect, it } from '@jest/globals';
import type { DataSource } from 'typeorm';
import {
  createTestDataSource,
  describeWithPostgres,
} from '../../../test/support/postgres.js';
import { SEED_PRODUCTS, seedProducts } from './seed.js';

describeWithPostgres('seed and migrations (Postgres)', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = await createTestDataSource('test_seed');
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  it('inserts the catalog once and keeps the current stock on a second run', async () => {
    expect(await seedProducts(dataSource)).toBe(SEED_PRODUCTS.length);

    await dataSource.query('UPDATE products SET stock = 0 WHERE id = $1', [
      SEED_PRODUCTS[0].id,
    ]);
    expect(await seedProducts(dataSource)).toBe(0);

    const [row] = await dataSource.query<{ stock: number }[]>(
      'SELECT stock FROM products WHERE id = $1',
      [SEED_PRODUCTS[0].id],
    );
    expect(row.stock).toBe(0);
  });

  it('can undo the migration and apply it again', async () => {
    await dataSource.undoLastMigration();
    const tablesAfterUndo = await dataSource.query<{ table_name: string }[]>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'test_seed' AND table_name = 'products'",
    );
    expect(tablesAfterUndo).toHaveLength(0);

    const applied = await dataSource.runMigrations();
    expect(applied).toHaveLength(1);
  });
});
