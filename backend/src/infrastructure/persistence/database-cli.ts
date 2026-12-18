import { createDataSource } from './data-source.js';
import { seedProducts } from './seed.js';

/**
 * Command line entry point: `npm run db:migrate`, `npm run db:revert` and `npm run db:seed`.
 * Reads DATABASE_URL from the environment and prints only counts, never the URL.
 */
async function main(command: string | undefined): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is not set');
  }

  const dataSource = await createDataSource({ url, poolSize: 1 }).initialize();
  try {
    if (command === 'migrate') {
      const applied = await dataSource.runMigrations({ transaction: 'each' });
      console.log(`Migrations applied: ${applied.length}`);
    } else if (command === 'revert') {
      await dataSource.undoLastMigration({ transaction: 'each' });
      console.log('Last migration reverted');
    } else if (command === 'seed') {
      console.log(`Products inserted: ${await seedProducts(dataSource)}`);
    } else {
      throw new Error('Usage: database-cli <migrate|revert|seed>');
    }
  } finally {
    await dataSource.destroy();
  }
}

await main(process.argv[2]);
