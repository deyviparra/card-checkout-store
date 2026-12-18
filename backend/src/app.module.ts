import { Logger, Module, type DynamicModule } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import type { PaymentEventVerifier } from './application/ports/payment-event-verifier.port.js';
import type { PaymentGateway } from './application/ports/payment-gateway.port.js';
import type { Repositories } from './application/ports/repositories.port.js';
import type { Clock, IdGenerator } from './application/ports/system.port.js';
import type { UnitOfWork } from './application/ports/unit-of-work.port.js';
import {
  GetProductUseCase,
  GetStockAvailabilityUseCase,
  ListProductsUseCase,
} from './application/use-cases/catalog.use-cases.js';
import { CreateTransactionUseCase } from './application/use-cases/create-transaction.use-case.js';
import {
  GetCustomerUseCase,
  UpsertCustomerUseCase,
} from './application/use-cases/customer.use-cases.js';
import { HandlePaymentEventUseCase } from './application/use-cases/handle-payment-event.use-case.js';
import {
  DEFAULT_STATUS_CHECK_AFTER_MS,
  DEFAULT_STATUS_CHECK_COOLDOWN_MS,
  SyncPendingTransactionUseCase,
} from './application/use-cases/sync-pending-transaction.use-case.js';
import {
  GetDeliveryUseCase,
  GetTransactionUseCase,
  UpdateDeliveryStatusUseCase,
} from './application/use-cases/transaction-delivery.use-cases.js';
import type { PricingPolicy } from './domain/pricing/pricing.js';
import { CatalogController } from './infrastructure/http/catalog.controller.js';
import { CustomersController } from './infrastructure/http/customers.controller.js';
import {
  AdminApiKeyGuard,
  DeliveriesController,
} from './infrastructure/http/deliveries.controller.js';
import { HealthController } from './infrastructure/http/health.controller.js';
import { RateLimitGuard } from './infrastructure/http/rate-limit.guard.js';
import { ADMIN_API_KEY, PRICING } from './infrastructure/http/tokens.js';
import { TransactionsController } from './infrastructure/http/transactions.controller.js';
import { WebhooksController } from './infrastructure/http/webhooks.controller.js';

/** Everything the use cases need, already built. This is the hexagon's list of adapters. */
export interface AppDependencies {
  readonly repositories: Repositories;
  readonly unitOfWork: UnitOfWork;
  readonly gateway: PaymentGateway;
  readonly verifier: PaymentEventVerifier;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly pricing: PricingPolicy;
  readonly adminApiKey: string;
  readonly statusCheckAfterMs?: number;
  readonly statusCheckCooldownMs?: number;
}

/**
 * Composition root. The use cases are plain classes (no Nest decorators, so the application layer
 * does not depend on the framework); here each one is built with its adapters and registered under
 * its own class, which is what the controllers ask for in their constructors.
 * Production passes Postgres and the real gateway; the HTTP tests pass in-memory adapters.
 */
@Module({})
export class AppModule {
  static forRoot(deps: AppDependencies): DynamicModule {
    const { repositories: repos, unitOfWork, clock, ids } = deps;
    const getTransaction = new GetTransactionUseCase(
      repos.transactions,
      repos.deliveries,
    );
    const syncLogger = new Logger(SyncPendingTransactionUseCase.name);
    return {
      module: AppModule,
      controllers: [
        HealthController,
        CatalogController,
        CustomersController,
        TransactionsController,
        WebhooksController,
        DeliveriesController,
      ],
      providers: [
        {
          // Every route is rate limited unless it says otherwise (@RateLimited).
          provide: APP_GUARD,
          useFactory: (reflector: Reflector) =>
            new RateLimitGuard(reflector, clock),
          inject: [Reflector],
        },
        { provide: PRICING, useValue: deps.pricing },
        { provide: ADMIN_API_KEY, useValue: deps.adminApiKey },
        AdminApiKeyGuard,
        {
          provide: ListProductsUseCase,
          useValue: new ListProductsUseCase(repos.products),
        },
        {
          provide: GetProductUseCase,
          useValue: new GetProductUseCase(repos.products),
        },
        {
          provide: GetStockAvailabilityUseCase,
          useValue: new GetStockAvailabilityUseCase(repos.products),
        },
        {
          provide: UpsertCustomerUseCase,
          useValue: new UpsertCustomerUseCase(repos.customers, clock, ids),
        },
        {
          provide: GetCustomerUseCase,
          useValue: new GetCustomerUseCase(repos.customers),
        },
        {
          provide: CreateTransactionUseCase,
          useValue: new CreateTransactionUseCase({
            unitOfWork,
            products: repos.products,
            customers: repos.customers,
            transactions: repos.transactions,
            deliveries: repos.deliveries,
            gateway: deps.gateway,
            clock,
            ids,
            pricing: deps.pricing,
          }),
        },
        {
          provide: GetTransactionUseCase,
          useValue: getTransaction,
        },
        {
          provide: SyncPendingTransactionUseCase,
          useValue: new SyncPendingTransactionUseCase({
            getTransaction,
            unitOfWork,
            gateway: deps.gateway,
            clock,
            logger: { warn: (message) => syncLogger.warn(message) },
            checkAfterMs:
              deps.statusCheckAfterMs ?? DEFAULT_STATUS_CHECK_AFTER_MS,
            cooldownMs:
              deps.statusCheckCooldownMs ?? DEFAULT_STATUS_CHECK_COOLDOWN_MS,
          }),
        },
        {
          provide: HandlePaymentEventUseCase,
          useValue: new HandlePaymentEventUseCase({
            verifier: deps.verifier,
            unitOfWork,
            clock,
          }),
        },
        {
          provide: GetDeliveryUseCase,
          useValue: new GetDeliveryUseCase(repos.deliveries),
        },
        {
          provide: UpdateDeliveryStatusUseCase,
          useValue: new UpdateDeliveryStatusUseCase(repos.deliveries, clock),
        },
      ],
    };
  }
}
