#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { App } from 'aws-cdk-lib';
import { DeployAccessStack } from '../lib/deploy-access-stack';
import { StoreStack } from '../lib/store-stack';

const root = join(__dirname, '..', '..');
const backendEntry = join(root, 'backend', 'dist', 'lambda.js');
const siteDirectory = join(root, 'frontend', 'dist');

for (const [name, path] of [
  ['backend (npm run build in backend/)', backendEntry],
  ['frontend (npm run build in frontend/)', siteDirectory],
]) {
  if (!existsSync(path)) {
    throw new Error(`Missing ${name} build output: ${path}`);
  }
}

// Origin of the payment gateway the browser calls directly (CSP connect-src), e.g. https://host.
const paymentApiOrigin = process.env.PAYMENT_API_URL ? new URL(process.env.PAYMENT_API_URL).origin : undefined;

const app = new App();
const env = { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION };

// Deployed once from a developer machine; GitHub Actions only deploys CardCheckoutStore.
new DeployAccessStack(app, 'CardCheckoutStoreDeployAccess', {
  env,
  description: 'Card checkout store: role GitHub Actions assumes (OIDC) to deploy',
  // Immutable subject of deyviparra/card-checkout-store (owner and repository IDs).
  githubSubjectPrefix: 'repo:deyviparra@53543475/card-checkout-store@1501750952',
  githubEnvironment: 'production',
});

new StoreStack(app, 'CardCheckoutStore', {
  env,
  description: 'Card checkout store: SPA on S3 + CloudFront, NestJS API on Lambda',
  backendEntry,
  backendLockFile: join(root, 'backend', 'package-lock.json'),
  siteDirectory,
  connectSources: paymentApiOrigin ? [paymentApiOrigin] : [],
});
