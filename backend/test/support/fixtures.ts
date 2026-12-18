import { jest } from '@jest/globals';
import type {
  GatewayPayment,
  PaymentGateway,
  PaymentGatewayError,
} from '../../src/application/ports/payment-gateway.port.js';
import {
  CreateTransactionUseCase,
  type CreateTransactionCommand,
} from '../../src/application/use-cases/create-transaction.use-case.js';
import type { Customer } from '../../src/domain/customer/customer.js';
import type { PricingPolicy } from '../../src/domain/pricing/pricing.js';
import type { Product } from '../../src/domain/product/product.js';
import { err, ok, type Result } from '../../src/domain/shared/result.js';
import {
  FixedClock,
  InMemoryStore,
  InMemoryUnitOfWork,
  SequentialIds,
} from './in-memory.js';

export const pricing: PricingPolicy = {
  baseFeeInCents: 300_000,
  deliveryFeeInCents: 1_000_000,
  minimumTotalInCents: 150_000,
};

export function product(
  id: string,
  priceInCents: number,
  stock: number,
): Product {
  return {
    id,
    name: `Product ${id}`,
    description: '',
    priceInCents,
    stock,
    imageUrl: '',
  };
}

export const customer: Customer = {
  id: 'customer-1',
  email: 'ana@mail.com',
  fullName: 'Ana Gómez',
  phone: '3001234567',
  createdAt: new Date('2026-12-01T00:00:00Z'),
};

export function command(
  overrides: Partial<CreateTransactionCommand> = {},
): CreateTransactionCommand {
  return {
    idempotencyKey: 'key-1',
    customerId: customer.id,
    items: [
      { productId: 'a', quantity: 2 },
      { productId: 'b', quantity: 1 },
    ],
    delivery: {
      recipientName: 'Ana Gómez',
      phone: '3001234567',
      addressLine: 'Calle 10 # 20-30',
      city: 'Medellín',
      region: 'Antioquia',
    },
    payment: {
      cardToken: 'tok_test_123',
      installments: 1,
      acceptanceToken: 'acceptance',
      personalDataAuthToken: 'personal-data',
      card: { brand: 'VISA', lastFour: '4242' },
    },
    ...overrides,
  };
}

type GatewayAnswer = Result<GatewayPayment, PaymentGatewayError>;

/** A gateway that answers createPayment with `answer` (by default: accepted, still PENDING). */
export function fakeGateway(
  answer?: (reference: string, amountInCents: number) => GatewayAnswer,
) {
  const respond =
    answer ??
    ((reference: string, amountInCents: number) =>
      ok({
        externalId: `ext-${reference}`,
        reference,
        status: 'PENDING' as const,
        amountInCents,
        statusMessage: null,
      }));
  return {
    createPayment: jest.fn<PaymentGateway['createPayment']>(async (request) =>
      respond(request.reference, request.amountInCents),
    ),
    getPayment: jest.fn<PaymentGateway['getPayment']>(async () =>
      err({ code: 'PAYMENT_GATEWAY_UNAVAILABLE', message: 'not used' }),
    ),
  };
}

/** A store with products a (50.000 COP, 5 units) and b (12.500 COP, 3 units) and one customer. */
export function setup(
  gateway = fakeGateway(),
  policy: PricingPolicy = pricing,
) {
  const store = new InMemoryStore();
  store.addProduct(product('a', 5_000_000, 5));
  store.addProduct(product('b', 1_250_000, 3));
  store.state.customers.set(customer.id, customer);
  const unitOfWork = new InMemoryUnitOfWork(store);
  const clock = new FixedClock();
  const createTransaction = new CreateTransactionUseCase({
    unitOfWork,
    products: store.products,
    customers: store.customers,
    transactions: store.transactions,
    deliveries: store.deliveries,
    gateway,
    clock,
    ids: new SequentialIds(),
    pricing: policy,
  });
  return { store, unitOfWork, clock, gateway, createTransaction };
}
