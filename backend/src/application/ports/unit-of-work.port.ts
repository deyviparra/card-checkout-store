import type { Result } from '../../domain/shared/result.js';
import type { Repositories } from './repositories.port.js';

/**
 * One database transaction. "Reserve stock + save the transaction + create the delivery" must be all
 * or nothing, without the use case knowing about TypeORM.
 */
export interface UnitOfWork {
  /**
   * Runs `work` with repositories bound to one database transaction. Commits when it returns Ok and
   * rolls back when it returns Err or throws.
   */
  run<T, E>(
    work: (repositories: Repositories) => PromiseLike<Result<T, E>>,
  ): Promise<Result<T, E>>;
}
