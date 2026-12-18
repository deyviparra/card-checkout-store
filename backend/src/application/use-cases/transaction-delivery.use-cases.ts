import {
  changeDeliveryStatus,
  type Delivery,
  type InvalidDeliveryTransitionError,
} from '../../domain/delivery/delivery.js';
import {
  AsyncResult,
  err,
  ok,
  type Result,
} from '../../domain/shared/result.js';
import type { Transaction } from '../../domain/transaction/transaction.js';
import {
  deliveryNotFound,
  transactionNotFound,
  type DeliveryNotFoundError,
  type TransactionNotFoundError,
} from '../errors.js';
import type {
  DeliveryRepository,
  TransactionRepository,
} from '../ports/repositories.port.js';
import type { Clock } from '../ports/system.port.js';

export interface TransactionWithDelivery {
  readonly transaction: Transaction;
  readonly delivery: Delivery;
}

/** The frontend polls this until the payment reaches a final status. */
export class GetTransactionUseCase {
  constructor(
    private readonly transactions: TransactionRepository,
    private readonly deliveries: DeliveryRepository,
  ) {}

  async execute(
    id: string,
  ): Promise<Result<TransactionWithDelivery, TransactionNotFoundError>> {
    const transaction = await this.transactions.findById(id);
    if (!transaction) {
      return err(transactionNotFound(id));
    }
    const delivery = await this.deliveries.findByTransactionId(id);
    if (!delivery) {
      // Every transaction is saved together with its delivery, so this means corrupted data.
      throw new Error(`Transaction ${id} has no delivery`);
    }
    return ok({ transaction, delivery });
  }
}

export class GetDeliveryUseCase {
  constructor(private readonly deliveries: DeliveryRepository) {}

  async execute(id: string): Promise<Result<Delivery, DeliveryNotFoundError>> {
    const delivery = await this.deliveries.findById(id);
    return delivery ? ok(delivery) : err(deliveryNotFound(id));
  }
}

/** Only the store moves a paid order forward; the payment moves the earlier statuses. */
export type StoreDeliveryStatus = 'SHIPPED' | 'DELIVERED';

export class UpdateDeliveryStatusUseCase {
  constructor(
    private readonly deliveries: DeliveryRepository,
    private readonly clock: Clock,
  ) {}

  /** Find → check the move is allowed → save. The first failure (404 or 409) ends the chain. */
  async execute(
    id: string,
    status: StoreDeliveryStatus,
  ): Promise<
    Result<Delivery, DeliveryNotFoundError | InvalidDeliveryTransitionError>
  > {
    return await AsyncResult.from(this.find(id))
      .andThen((delivery) =>
        changeDeliveryStatus(delivery, status, this.clock.now()),
      )
      .map(async (changed) => {
        await this.deliveries.save(changed);
        return changed;
      });
  }

  private async find(
    id: string,
  ): Promise<Result<Delivery, DeliveryNotFoundError>> {
    const delivery = await this.deliveries.findById(id);
    return delivery ? ok(delivery) : err(deliveryNotFound(id));
  }
}
