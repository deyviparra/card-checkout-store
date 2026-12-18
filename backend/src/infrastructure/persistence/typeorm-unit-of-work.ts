import type { DataSource } from 'typeorm';
import type { Repositories } from '../../application/ports/repositories.port.js';
import type { UnitOfWork } from '../../application/ports/unit-of-work.port.js';
import type { Result } from '../../domain/shared/result.js';
import { createRepositories } from './typeorm-repositories.js';

/**
 * One database transaction per run(), written step by step with a QueryRunner so each SQL command
 * is visible: BEGIN, the work, then COMMIT or ROLLBACK.
 *
 * Why not `dataSource.transaction(fn)`: it only rolls back when fn throws. Our use cases do not
 * throw for business failures, they return Err (ROP), and an Err must undo the work too. For
 * example, a stock shortage on the third line must give back the units taken for the first two.
 */
export class TypeOrmUnitOfWork implements UnitOfWork {
  constructor(private readonly dataSource: DataSource) {}

  async run<T, E>(
    work: (repositories: Repositories) => PromiseLike<Result<T, E>>,
  ): Promise<Result<T, E>> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      const result = await work(createRepositories(queryRunner.manager));
      if (result.ok) {
        await queryRunner.commitTransaction();
      } else {
        await queryRunner.rollbackTransaction();
      }
      return result;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      // Gives the connection back to the pool, whatever happened.
      await queryRunner.release();
    }
  }
}
