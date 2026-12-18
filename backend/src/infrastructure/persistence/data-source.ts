import { DataSource } from 'typeorm';
import { ENTITIES } from './entities.js';
import { InitialSchema1766052000000 } from './migrations/1766052000000-initial-schema.js';

export interface DatabaseOptions {
  /** Postgres connection string. Neon's includes `sslmode=require`, so TLS comes from the URL. */
  readonly url: string;
  /**
   * Postgres schema to work in. Only the tests set it: each test file gets its own schema, so files
   * can run in parallel against one database without touching each other's rows.
   */
  readonly schema?: string;
  /** Connections kept open. A Lambda serves one request at a time, so it needs very few (D-038). */
  readonly poolSize?: number;
}

/** Migrations are listed by hand, in order: no file globbing, so the bundle knows exactly what runs. */
export const MIGRATIONS = [InitialSchema1766052000000];

/**
 * Builds the TypeORM DataSource. `synchronize` is off on purpose: the schema changes only through
 * migrations, never because an entity class changed.
 */
export function createDataSource(options: DatabaseOptions): DataSource {
  return new DataSource({
    type: 'postgres',
    url: options.url,
    entities: ENTITIES,
    migrations: MIGRATIONS,
    synchronize: false,
    migrationsRun: false,
    logging: false,
    extra: {
      max: options.poolSize ?? 5,
      // `search_path` makes unqualified names (the migration SQL, the entities) use this schema.
      ...(options.schema
        ? { options: `-c search_path=${options.schema}` }
        : {}),
    },
  });
}
