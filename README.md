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
- AWS CLI v2 with credentials, and the AWS CDK bootstrapped in the target account/region (for deployment only)

## Run locally

```bash
cd backend && npm ci && npm run start:dev    # API on http://localhost:3000/api
cd frontend && npm ci && npm run dev         # SPA on http://localhost:5173 (proxies /api to the API)
```

## Tests

Each package enforces a global coverage threshold of 80% (statements, branches, functions and lines).

```bash
cd backend && npm run test:cov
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
| `PAYMENT_API_URL` | secret | payment gateway API URL (allowed in the CSP `connect-src`) |

### Manual deploy

```bash
cd backend && npm ci && npm run build
cd frontend && npm ci && npm run build
cd infra && npm ci && npx cdk deploy CardCheckoutStoreDeployAccess   # first time only
PAYMENT_API_URL=<gateway url> npx cdk deploy CardCheckoutStore
```
