# Card Checkout Store

Full-stack specialty coffee store where a customer browses a catalog, manages a shopping cart, pays with a credit card through a payment gateway sandbox, and sees inventory update according to the payment outcome.

- **Live store:** https://d18s8e93dznjun.cloudfront.net
- **Public API docs (Swagger UI):** https://d18s8e93dznjun.cloudfront.net/api/docs
- **OpenAPI JSON:** https://d18s8e93dznjun.cloudfront.net/api/docs-json

## Overview

- **Catalog & product detail:** Mobile-first storefront (tested down to 375×667 CSS px), self-hosted fonts (`Fraunces` and `Plus Jakarta Sans`), responsive WebP/AVIF product images, and live stock indicators.
- **Cart & stock revalidation:** Normalized Redux cart (`{ productId, quantity }`) that derives prices from the catalog, caps quantities at available stock (max 99 per line), and re-checks availability on open, tab focus, and checkout.
- **Checkout & resilience:** Accessible focus-trapped card/delivery modal (Luhn check, VISA/MasterCard detection, expiry/CVC validation, client-side card tokenization), order summary backdrop with server-computed fees, and live payment status tracking. Cart, step, delivery details, and active `PENDING` transaction survive page refreshes without ever persisting card numbers, CVC, expiry, or card tokens.
- **Backend:** NestJS 12 (ESM) organized with **Hexagonal Architecture** and **Railway-Oriented Programming (ROP)**, backed by PostgreSQL 17 (TypeORM) and deployed on AWS Lambda behind API Gateway + CloudFront.

## Architecture

The backend enforces strict inward dependencies (`infrastructure → application → domain`), verified automatically by `backend/test/architecture.spec.ts`. Use cases are plain TypeScript classes with no NestJS decorators; `AppModule.forRoot(deps)` wires them to PostgreSQL and the HTTP payment gateway in production, or to in-memory adapters in tests.

Business errors are returned as typed `Result<T, E>` / `AsyncResult` values (`backend/src/domain/shared/result.ts`) instead of thrown exceptions, chaining steps with `andThen`/`map` and translating error codes to HTTP status codes in one place (`backend/src/infrastructure/http/api-error.ts`).

```mermaid
flowchart LR
  Browser["React 19 SPA<br/>(S3 + CloudFront)"]
  CF["CloudFront<br/>(HTTPS + Security Headers)"]
  APIGW["API Gateway HTTP API<br/>(/api/*)"]
  Lambda["NestJS 12 Lambda<br/>(arm64, Node 24)"]
  DB["PostgreSQL 17<br/>(Neon)"]
  SSM["AWS SSM<br/>Parameter Store"]
  GW["Payment Gateway<br/>Sandbox"]

  Browser -->|Static assets| CF
  Browser -->|Card tokenization<br/>public key| GW
  Browser -->|/api/* same origin| CF
  CF --> APIGW --> Lambda
  Lambda --> DB
  Lambda -->|Cold-start secrets| SSM
  Lambda -->|Create & query payment<br/>private key + signature| GW
  GW -.->|Signed webhook| CF
```

### Repository layout

```text
card-checkout-store/
├── backend/
│   ├── src/
│   │   ├── domain/                # Pure rules: product, customer, pricing, transaction, delivery, Result
│   │   ├── application/
│   │   │   ├── ports/             # Repository, UnitOfWork, PaymentGateway, EventVerifier, System ports
│   │   │   ├── use-cases/         # Catalog, customer, create/sync transaction, webhook, delivery
│   │   │   └── settle-payment.ts  # Shared payment finalization (stock + delivery)
│   │   ├── infrastructure/
│   │   │   ├── http/              # Nest controllers, DTOs, views, rate-limit guard, error filter
│   │   │   ├── payment-gateway/   # HTTP gateway client, SHA-256 signature & webhook verifier
│   │   │   ├── persistence/       # TypeORM entities, mappers, SQL migration, repositories, UoW, seed
│   │   │   ├── config.ts          # Fail-fast env loader
│   │   │   └── ssm-parameters.ts  # Cold-start SSM SecureString loader
│   │   ├── app.module.ts          # Composition root
│   │   ├── app.setup.ts           # Shared Nest setup (helmet, validation, Swagger)
│   │   ├── main.ts                # Local HTTP entry point
│   │   └── lambda.ts              # AWS Lambda handler
│   └── test/                      # Architecture test, HTTP e2e, Postgres race test, Lambda e2e
├── frontend/
│   └── src/
│       ├── app/                   # Store, router, layout, localStorage persistence
│       ├── features/              # catalog/, cart/, checkout/ (slices, modals, backdrops, validation)
│       ├── services/              # Fetch API client & direct payment gateway tokenization client
│       └── shared/                # Money formatting, focus-trap hook, reusable UI primitives
└── infra/
    ├── bin/app.ts                 # CDK app wiring
    ├── lib/
    │   ├── store-stack.ts         # Main stack (Api + Website constructs)
    │   ├── deploy-access-stack.ts # GitHub Actions OIDC provider & IAM role
    │   └── constructs/            # api.ts (Lambda + HTTP API), website.ts (S3 + CloudFront + CSP)
    └── test/                      # CloudFormation template & CSP assertions
```

## Data model

All monetary values are stored as integer **COP cents** (`*_in_cents`) to avoid floating-point rounding errors. The schema is defined by a hand-written SQL migration (`backend/src/infrastructure/persistence/migrations/1766052000000-initial-schema.ts`) whose `CHECK` and `UNIQUE` constraints back up the domain rules at the database level (`synchronize` is disabled).

```mermaid
erDiagram
  products {
    uuid id PK
    varchar name
    text description
    int price_in_cents
    int stock
    varchar image_url
  }
  customers {
    uuid id PK
    varchar email UK
    varchar full_name
    varchar phone
    timestamptz created_at
  }
  transactions {
    uuid id PK
    varchar reference UK
    varchar idempotency_key UK
    uuid customer_id FK
    varchar status
    int subtotal_in_cents
    int base_fee_in_cents
    int delivery_fee_in_cents
    int total_in_cents
    char currency
    varchar external_id UK
    varchar card_brand
    char card_last_four
    text status_message
    timestamptz created_at
    timestamptz finalized_at
  }
  transaction_items {
    uuid transaction_id PK,FK
    uuid product_id PK,FK
    smallint position
    int quantity
    int unit_price_in_cents
  }
  deliveries {
    uuid id PK
    uuid transaction_id UK,FK
    varchar status
    varchar recipient_name
    varchar phone
    varchar address_line
    varchar city
    varchar region
    timestamptz created_at
    timestamptz updated_at
  }
  payment_events {
    uuid id PK
    varchar event_type
    varchar external_transaction_id
    varchar reference
    varchar checksum UK
    jsonb payload
    timestamptz received_at
  }

  customers ||--o{ transactions : places
  transactions ||--|{ transaction_items : contains
  products ||--o{ transaction_items : priced_in
  transactions ||--|| deliveries : ships_via
```

Key database invariants:
- `products`: `price_in_cents > 0`, `stock >= 0`.
- `transactions`: `total_in_cents = subtotal_in_cents + base_fee_in_cents + delivery_fee_in_cents`, `(status = 'PENDING') = (finalized_at IS NULL)`, unique `reference`, `idempotency_key`, and `external_id`.
- `transaction_items`: composite primary key `(transaction_id, product_id)`, `quantity BETWEEN 1 AND 99`, frozen `unit_price_in_cents`.
- `payment_events`: unique `checksum` (used for atomic webhook deduplication via `INSERT ... ON CONFLICT DO NOTHING RETURNING id`); intentionally no FK to `transactions` so unknown events are still audited.

## API endpoints

Base path: `/api`. Interactive Swagger UI: https://d18s8e93dznjun.cloudfront.net/api/docs.

Every error response uses a single JSON shape: `{ "error": { "code", "message", "details?" } }`.

| Method & path | Purpose | Main responses |
| --- | --- | --- |
| `GET /api/products` | List catalog products | `200` |
| `GET /api/products/:id` | Get a single product by UUID | `200`, `400` invalid UUID, `404` |
| `GET /api/stock?productIds=id1,id2` | Batch stock check for cart lines (unknown IDs report `0`) | `200`, `400` |
| `GET /api/pricing` | Current base fee, delivery fee, and minimum total (COP cents) | `200` |
| `POST /api/customers` | Create a customer or update existing customer by normalized email | `201` created, `200` updated, `400` |
| `GET /api/customers/:id` | Get a customer by UUID | `200`, `400`, `404` |
| `POST /api/transactions` | Reserve stock and create a payment (requires `Idempotency-Key` header) | `201` created, `200` existing key, `400`, `404`, `409` insufficient stock, `422` below minimum, `429` rate limit, `502` gateway |
| `GET /api/transactions/:id` | Poll payment & delivery status (reconciles stale `PENDING` payments with gateway) | `200`, `400`, `404` |
| `POST /api/webhooks/payments` | Receive signed `transaction.updated` events from the payment gateway | `200` processed or ignored, `400` invalid payload, `401` invalid signature |
| `GET /api/deliveries/:id` | Get delivery status by UUID | `200`, `400`, `404` |
| `PATCH /api/deliveries/:id` | Advance delivery (`READY_TO_SHIP → SHIPPED → DELIVERED`); requires `X-Api-Key` | `200`, `400`, `401`, `404`, `409` invalid transition |
| `GET /api/health` | Service health check | `200` |

## Payment flow & stock reservation

```mermaid
sequenceDiagram
  participant U as Browser (React SPA)
  participant GW as Payment Gateway
  participant API as Backend API
  participant DB as PostgreSQL

  U->>GW: GET /merchants/{publicKey} (single-use acceptance tokens)
  U->>GW: POST /tokens/cards (public key, card data)
  GW-->>U: cardToken + brand + lastFour
  U->>API: POST /api/transactions (Idempotency-Key, cart, customer, delivery, tokens)
  API->>DB: UoW: reserve stock (UPDATE ... WHERE stock >= qty) + save PENDING tx & delivery
  API->>GW: POST /transactions (private key + SHA-256 integrity signature)
  GW-->>API: externalId + status PENDING
  API-->>U: 201 PENDING transaction

  alt Primary path: signed webhook
    GW->>API: POST /api/webhooks/payments (SHA-256 checksum)
    API->>DB: UoW: record checksum + settlePayment (APPROVED -> READY_TO_SHIP / other -> release stock + CANCELLED)
    API-->>GW: 200 OK
  else Fallback path: stale PENDING (> PAYMENT_STATUS_CHECK_AFTER_MS)
    U->>API: GET /api/transactions/:id
    API->>GW: GET /transactions/{externalId} (throttled per transaction)
    GW-->>API: final status
    API->>DB: UoW: re-read tx + same settlePayment helper (idempotent with late webhooks)
  end

  U->>API: GET /api/transactions/:id (polls until final status)
  API-->>U: 200 APPROVED / DECLINED / VOIDED / ERROR
```

### Why both webhooks and a status fallback?

Webhooks are the primary notification channel: the gateway pushes `transaction.updated` events signed with `PAYMENT_EVENTS_SECRET`, so final outcomes arrive even if the customer closes the tab. However, the sandbox merchant account is shared across evaluations and only supports a single webhook URL, which another client can overwrite at any time.

To prevent orders from staying `PENDING` (with stock locked) when a webhook does not arrive, `SyncPendingTransactionUseCase` runs on `GET /api/transactions/:id`:
- If a transaction is still `PENDING` past `PAYMENT_STATUS_CHECK_AFTER_MS` (default `10000` ms), it queries the gateway (`GET /transactions/{externalId}`).
- Lookups are throttled per transaction ID in memory (5 s cooldown) so aggressive client polling cannot flood the gateway.
- Gateway failures during the check never break `GET /api/transactions/:id`: the backend logs a warning (without secrets) and returns the stored `PENDING` transaction.
- When the gateway reports a final status, the use case re-reads the transaction inside a database Unit of Work and calls the exact same `settlePayment` helper used by `HandlePaymentEventUseCase`. Both paths are therefore completely idempotent: if the webhook and the fallback race, or a late webhook arrives afterwards, `applyPaymentUpdate` returns `UNCHANGED` (`ALREADY_FINAL`) and stock is never released twice.

### Webhook configuration (required for the primary path)

For the webhook path to work, the gateway's merchant dashboard must point its **events URL** to this backend. In the sandbox dashboard: switch to **Sandbox mode** → main menu → **Developers** → events URL:

```text
https://d18s8e93dznjun.cloudfront.net/api/webhooks/payments
```

For a local backend, expose port 3000 with a tunnel (for example `cloudflared tunnel --url http://localhost:3000`) and register `<tunnel-url>/api/webhooks/payments`.

**Status of this deployment:** the events URL was intentionally **not** registered. The sandbox merchant account provided for this test is shared by every candidate, and it holds a single events URL: changing it would redirect other candidates' events to this store, and anyone can overwrite it at any time. The store therefore runs on the status fallback described above, which was verified live with the sandbox test cards. The webhook endpoint itself is deployed, signature-verified, and covered by unit and e2e tests, so it starts working as soon as the URL is registered on a dedicated merchant account. No code change is needed.

### Sandbox test cards

| Card number | Result |
| --- | --- |
| `4242 4242 4242 4242` | `APPROVED` → delivery `READY_TO_SHIP`, stock stays deducted |
| `4111 1111 1111 1111` | `DECLINED` → delivery `CANCELLED`, reserved stock returned |

Use any future expiry date (for example `08/29`), any 3-digit CVC, and any cardholder name.

### Atomic stock reservation

- Stock is reserved **when the `PENDING` transaction is created**, inside one database transaction (`TypeOrmUnitOfWork`), using `UPDATE products SET stock = stock - :qty WHERE id = :id AND stock >= :qty`.
- Order lines are sorted by `product_id` before updating so concurrent checkouts lock rows in the same order and never deadlock.
- If any line has insufficient stock, every shortage is collected and returned as `Err`, causing the Unit of Work to roll back the entire transaction and reply `409 INSUFFICIENT_STOCK` with the per-line shortage details so the frontend highlights the exact items.
- The HTTP call to the payment gateway runs **outside** the database transaction so row locks are never held across network I/O. If the gateway fails or later declines/voids/errors the payment, `settlePayment` returns the reserved units and marks the delivery `CANCELLED` atomically.

## Security decisions (OWASP)

- **Sensitive card data isolation:** Card numbers and CVC are tokenized directly from the browser using the gateway public key; they never reach the backend, PostgreSQL, logs, or `localStorage`. Only card brand and last four digits are stored for receipts.
- **Server-side pricing:** The backend ignores client totals (`forbidNonWhitelisted: true` on Nest's `ValidationPipe`), computes subtotal, base fee, and delivery fee from its own catalog and configuration, enforces the gateway minimum total, and signs the charge with a SHA-256 integrity signature (`PAYMENT_INTEGRITY_SECRET`).
- **Signed webhooks:** `POST /api/webhooks/payments` verifies the SHA-256 checksum over the event's declared `signature.properties` + `timestamp` + `PAYMENT_EVENTS_SECRET` using constant-time comparison (`crypto.timingSafeEqual`). Approvals with a mismatched amount are rejected (`AMOUNT_MISMATCH`) and never shipped.
- **Secrets management:** Production secrets (`DATABASE_URL`, `PAYMENT_*`, `ADMIN_API_KEY`) live in AWS SSM Parameter Store as `SecureString` parameters under `/card-checkout-store/`. The Lambda reads them once per cold start via a scoped `ssm:GetParametersByPath` IAM policy; no secret is baked into code, bundles, or CloudFormation templates.
- **Idempotency & admin protection:** `POST /api/transactions` requires a well-formed `Idempotency-Key` backed by a unique database constraint (with race-condition retry returning `200`). `PATCH /api/deliveries/:id` requires `X-Api-Key` verified in constant time.
- **Rate limiting:** In-memory fixed-window `RateLimitGuard` (100 req/min default, 10 req/min on `POST /api/transactions`, exempt on `POST /api/webhooks/payments` which is protected by signature verification) backed globally by API Gateway stage throttling (20 rps, burst 40).
- **Transport & browser headers:** CloudFront serves the SPA and `/api/*` from one HTTPS origin (no CORS needed in production) with HSTS (2 years, preload), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and a strict CSP (`default-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'`). A dedicated `/api/docs*` behavior relaxes only `style-src` to `'self' 'unsafe-inline'` so Swagger UI renders without loosening the store's CSP.
- **Safe serialization & error handling:** Responses are mapped through explicit view functions (`views.ts`, preventing accidental exposure of fields such as `idempotencyKey`), and unexpected exceptions return a generic `500 INTERNAL_ERROR` without leaking stack traces.

## Run locally

### Prerequisites

- Node.js 24 LTS (see `.nvmrc`)
- Docker (for local PostgreSQL 17 used in development and persistence tests)
- AWS CLI v2 + bootstrapped CDK environment (only required for manual AWS deployment)

### Start PostgreSQL, backend, and frontend

```bash
# 1. Start PostgreSQL 17 on localhost:5433 (databases: checkout and checkout_test)
docker compose up -d

# 2. Configure backend environment (fill in sandbox gateway keys + ADMIN_API_KEY)
cp backend/.env.example backend/.env

# 3. Build, migrate, seed, and start the backend API (http://localhost:3000/api)
cd backend
npm ci
npm run build
npm run db:migrate
npm run db:seed
npm run start:dev

# 4. In a second terminal, start the frontend SPA (http://localhost:5173, proxies /api)
cd frontend
npm ci
# Set VITE_PAYMENT_API_URL and VITE_PAYMENT_PUBLIC_KEY in frontend/.env.local
npm run dev
```

Optional backend environment variables (defaults in `backend/src/infrastructure/config.ts`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `BASE_FEE_IN_CENTS` | `300000` | Fixed base fee (3,000 COP) |
| `DELIVERY_FEE_IN_CENTS` | `1000000` | Fixed delivery fee (10,000 COP) |
| `MINIMUM_TOTAL_IN_CENTS` | `150000` | Gateway minimum total (1,500 COP) |
| `PAYMENT_TIMEOUT_MS` | `10000` | HTTP timeout for payment gateway calls (ms) |
| `PAYMENT_STATUS_CHECK_AFTER_MS` | `10000` | Wait time before polling the gateway for a `PENDING` payment (ms) |
| `CORS_ORIGINS` | *(empty)* | Comma-separated allowed origins (only needed if SPA and API run on different origins) |

## Tests & coverage

Both `backend/` and `frontend/` enforce an 80% global coverage threshold across statements, branches, functions, and lines (using Jest with V8 coverage). Backend persistence and concurrency tests run against a real PostgreSQL 17 instance (one isolated schema per test file).

```bash
# Backend (start Postgres first so persistence & Lambda e2e tests run)
docker compose up -d
cd backend && TEST_DATABASE_URL=postgresql://checkout:checkout@localhost:5433/checkout_test npm run test:cov

# Frontend
cd frontend && npm run test:cov

# Infrastructure (CDK template & CSP assertions)
cd infra && npm test
```

### Verified test results & coverage

| Package | Suites / Tests | Statements | Branches | Functions | Lines |
| --- | --- | --- | --- | --- | --- |
| `backend/` | 24 suites · 230 tests | **99.59%** (3957/3973) | **97.20%** (591/608) | **99.50%** (203/204) | **99.59%** (3957/3973) |
| `frontend/` | 19 suites · 96 tests | **98.03%** (4745/4840) | **93.35%** (871/933) | **97.05%** (165/170) | **98.03%** (4745/4840) |
| `infra/` | 2 suites · 11 tests | — | — | — | — |

## Deployment (AWS CDK & GitHub Actions OIDC)

Infrastructure lives in `infra/` as two AWS CDK stacks targeting `us-east-2`:

- **`CardCheckoutStore`:** Private S3 bucket + CloudFront distribution (`/` SPA with CloudFront Function SPA routing, `/api/docs*` with Swagger-compatible CSP, `/api/*` uncached proxy) + API Gateway HTTP API + Node.js 24 (`arm64`) Lambda bundled from `backend/dist/lambda.js` (with `swagger-ui-dist` included for Swagger UI). PostgreSQL 17 is hosted on Neon.
- **`CardCheckoutStoreDeployAccess`:** Deployed once manually to provision the GitHub OpenID Connect provider and the `GitHubDeployRole` restricted to this repository's immutable subject and the `production` environment.

### Continuous deployment

Every pull request runs `Backend`, `Frontend`, and `Infra` checks in `.github/workflows/ci.yml`. Merges to `main` trigger the `Deploy to AWS` job (authenticated via short-lived OIDC tokens — no long-lived AWS keys in GitHub), which builds the backend, runs idempotent `db:migrate` and `db:seed`, builds the frontend, and runs `cdk deploy CardCheckoutStore`.

Environment configuration in GitHub (`production` environment, restricted to `main`):

| Name | Kind | Purpose |
| --- | --- | --- |
| `AWS_DEPLOY_ROLE_ARN` | Variable | ARN of `GitHubDeployRole` |
| `AWS_REGION` | Variable | Target AWS region (`us-east-2`) |
| `VITE_PAYMENT_PUBLIC_KEY` | Variable | Public key used by the browser to tokenize cards |
| `PAYMENT_API_URL` | Secret | Payment gateway base URL (injected into frontend build and CSP `connect-src`) |
| `DATABASE_URL` | Secret | Neon PostgreSQL connection string for pre-deploy migrations and seeding |

### Manual deploy

Before the first deploy, create the runtime secrets the Lambda reads at cold start (one `SecureString` per variable, under `/card-checkout-store/`):

```bash
for name in DATABASE_URL PAYMENT_API_URL PAYMENT_PRIVATE_KEY PAYMENT_EVENTS_SECRET PAYMENT_INTEGRITY_SECRET ADMIN_API_KEY; do
  read -rsp "$name: " value; echo
  aws ssm put-parameter --region us-east-2 --type SecureString --overwrite \
    --name "/card-checkout-store/$name" --value "$value"
done
```

Then build and deploy from the repository root:

```bash
(cd backend && npm ci && npm run build)
(cd frontend && npm ci && npm run build)   # needs VITE_PAYMENT_API_URL and VITE_PAYMENT_PUBLIC_KEY
cd infra && npm ci
npx cdk deploy CardCheckoutStoreDeployAccess                # first time only
PAYMENT_API_URL=<gateway-url> npx cdk deploy CardCheckoutStore
```

After deploying, register the webhook URL as described in [Webhook configuration](#webhook-configuration-required-for-the-primary-path).
