import {
  normalizeEmail,
  type Customer,
} from '../../domain/customer/customer.js';
import { err, ok, type Result } from '../../domain/shared/result.js';
import { customerNotFound, type CustomerNotFoundError } from '../errors.js';
import type { CustomerRepository } from '../ports/repositories.port.js';
import type { Clock, IdGenerator } from '../ports/system.port.js';

export interface UpsertCustomerCommand {
  readonly email: string;
  readonly fullName: string;
  readonly phone: string;
}

export interface UpsertedCustomer {
  readonly customer: Customer;
  /** false when the email already existed (HTTP 200 instead of 201). */
  readonly created: boolean;
}

/**
 * The checkout has no login: the email identifies the customer (D-010). Buying again with the same
 * email reuses the customer and keeps the latest name and phone.
 */
export class UpsertCustomerUseCase {
  constructor(
    private readonly customers: CustomerRepository,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async execute(command: UpsertCustomerCommand): Promise<UpsertedCustomer> {
    const email = normalizeEmail(command.email);
    const existing = await this.customers.findByEmail(email);

    const customer: Customer = existing
      ? { ...existing, fullName: command.fullName, phone: command.phone }
      : {
          id: this.ids.newId(),
          email,
          fullName: command.fullName,
          phone: command.phone,
          createdAt: this.clock.now(),
        };

    await this.customers.save(customer);
    return { customer, created: !existing };
  }
}

export class GetCustomerUseCase {
  constructor(private readonly customers: CustomerRepository) {}

  async execute(id: string): Promise<Result<Customer, CustomerNotFoundError>> {
    const customer = await this.customers.findById(id);
    return customer ? ok(customer) : err(customerNotFound(id));
  }
}
