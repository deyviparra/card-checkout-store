import { describe } from '@jest/globals';
import { DataSource } from 'typeorm';
import { createDataSource } from '../../src/infrastructure/persistence/data-source.js';

/**
 * Helpers for the tests that need a real Postgres (stock reservation under concurrency, rollbacks,
 * unique constraints: things an in-memory fake cannot prove).
 *
 * They run when TEST_DATABASE_URL is set: locally with `docker compose up -d` (see README), and in
 * CI with a Postgres service container. Without it they are skipped, so `npm test` still works
 * offline; `npm run test:cov` then misses the 80 % threshold, which is the signal that they did not run.
 */
const url = process.env.TEST_DATABASE_URL;

/** `describe` when a test database is configured, `describe.skip` otherwise. */
export function describeWithPostgres(name: string, tests: () => void): void {
  if (url) {
    describe(name, tests);
  } else {
    describe.skip(name, tests);
  }
}

/** A fresh schema with all the migrations applied, used only by one test file. */
export async function createTestDataSource(
  schema: string,
): Promise<DataSource> {
  if (!url) throw new Error('TEST_DATABASE_URL is not set');

  const admin = await new DataSource({ type: 'postgres', url }).initialize();
  await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await admin.destroy();

  const dataSource = await createDataSource({ url, schema }).initialize();
  await dataSource.runMigrations();
  return dataSource;
}

/** Empties every table between tests. CASCADE follows the foreign keys. */
export async function truncateAll(dataSource: DataSource): Promise<void> {
  await dataSource.query(
    'TRUNCATE products, customers, transactions, transaction_items, deliveries, payment_events CASCADE',
  );
}
