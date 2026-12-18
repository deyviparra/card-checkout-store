# Card Checkout Store

Single-page store where a customer builds a cart, pays with a credit card through a payment gateway sandbox, and sees the stock update after the payment result.

> Work in progress. This README is completed as each part of the project lands.

## Repository layout

| Folder | Content |
| --- | --- |
| `backend/` | NestJS API (hexagonal architecture) |
| `frontend/` | React + Redux Toolkit SPA |
| `infra/` | AWS CDK infrastructure as code |

## Requirements

- Node.js 24 LTS (see `.nvmrc`)
- Docker (for the local Postgres used in development and by the backend persistence tests)
- AWS CLI v2 with credentials, and the AWS CDK bootstrapped in the target account/region (for deployment only)

## Run locally

```bash
docker compose up -d                         # Postgres 17 on localhost:5433 (databases checkout and checkout_test)
cp backend/.env.example backend/.env         # local connection strings
cd backend && npm ci && npm run build
npm run db:migrate                           # applies the migrations (reads DATABASE_URL from backend/.env)
npm run db:seed                              # inserts the catalog once; running it again changes nothing
npm run start:dev    # API on http://localhost:3000/api
cd frontend && npm ci && npm run dev         # SPA on http://localhost:5173 (proxies /api to the API)
```

## API

Base path `/api`. Interactive documentation (Swagger UI) at `/api/docs`, OpenAPI JSON at `/api/docs-json`. Amounts are integers in COP cents. Every error has the shape `{ "error": { "code", "message", "details?" } }`.

| Method and path | Purpose | Main responses |
| --- | --- | --- |
| `GET /products` · `GET /products/:id` | Catalog | 200 · 400 invalid id · 404 |
| `GET /stock?productIds=a,b` | Re-check the cart stock | 200 `[{productId, available}]` |
| `GET /pricing` | Fees shown in the summary | 200 |
| `POST /customers` · `GET /customers/:id` | Create or update a customer by email | 201 new · 200 existing · 400 · 404 |
| `POST /transactions` | Pay a cart (header `Idempotency-Key`) | 201 · 200 same key · 400 · 404 · 409 no stock · 422 below minimum · 502 gateway · 429 |
| `GET /transactions/:id` | Poll the payment status | 200 · 404 |
| `POST /webhooks/payments` | Signed events from the payment gateway | 200 processed or ignored · 400 · 401 bad checksum |
| `GET /deliveries/:id` · `PATCH /deliveries/:id` | Delivery; the store moves it with `X-Api-Key` | 200 · 401 · 404 · 409 invalid transition |
| `GET /health` | Health check | 200 |

## Tests

Each package enforces a global coverage threshold of 80% (statements, branches, functions and lines).

The backend persistence tests run against a real Postgres (stock reservation under concurrency, rollbacks, constraints). They need `TEST_DATABASE_URL`; without it they are skipped and the coverage threshold fails. CI provides it with a Postgres service container.

```bash
docker compose up -d
cd backend && TEST_DATABASE_URL=postgresql://checkout:checkout@localhost:5433/checkout_test npm run test:cov
cd frontend && npm run test:cov
cd infra && npm test
```

## Deploy (AWS CDK)

The app defines two stacks:

- `CardCheckoutStore` serves the SPA from a private S3 bucket through CloudFront and routes `/api/*` to the NestJS API running on AWS Lambda behind an API Gateway HTTP API, all under one HTTPS domain.
- `CardCheckoutStoreDeployAccess` creates the GitHub OpenID Connect provider and the role GitHub Actions assumes to deploy. It is deployed once by hand.

### Continuous deployment

Every push to `main` runs the checks and, if they pass, the `deploy` job in `.github/workflows/ci.yml` deploys `CardCheckoutStore`. The job gets short-lived AWS credentials through OIDC, so no AWS access keys are stored in GitHub. The `production` environment only accepts the `main` branch and holds:

| Name | Kind | Value |
|---|---|---|
| `AWS_DEPLOY_ROLE_ARN` | variable | `DeployRoleArn` output of `CardCheckoutStoreDeployAccess` |
| `AWS_REGION` | variable | region of the stacks |
| `PAYMENT_API_URL` | secret | payment gateway API URL (allowed in the CSP `connect-src`, and used by the browser) |
| `DATABASE_URL` | secret | Postgres connection string, used to run the migrations before each deploy |
| `VITE_PAYMENT_PUBLIC_KEY` | variable | gateway public key the browser uses to tokenize the card |

The API itself reads its secrets at start-up from SSM Parameter Store, path `/card-checkout-store/` (SecureString parameters `DATABASE_URL`, `PAYMENT_API_URL`, `PAYMENT_PUBLIC_KEY`, `PAYMENT_PRIVATE_KEY`, `PAYMENT_EVENTS_SECRET`, `PAYMENT_INTEGRITY_SECRET`, `ADMIN_API_KEY`), so no secret is stored in the template or in the Lambda configuration.

### Manual deploy

```bash
cd backend && npm ci && npm run build
cd frontend && npm ci && npm run build
cd infra && npm ci && npx cdk deploy CardCheckoutStoreDeployAccess   # first time only
PAYMENT_API_URL=<gateway url> npx cdk deploy CardCheckoutStore
```
