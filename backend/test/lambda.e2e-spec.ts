import { afterAll, beforeAll, expect, it } from '@jest/globals';
import type { Context } from 'aws-lambda';
import type { DataSource } from 'typeorm';
import {
  createTestDataSource,
  describeWithPostgres,
} from './support/postgres.js';

const apiGatewayEvent = {
  version: '2.0',
  routeKey: '$default',
  rawPath: '/api/products',
  rawQueryString: '',
  headers: { host: 'example.com' },
  requestContext: {
    http: {
      method: 'GET',
      path: '/api/products',
      protocol: 'HTTP/1.1',
      sourceIp: '127.0.0.1',
      userAgent: 'jest',
    },
    requestId: 'test',
    routeKey: '$default',
    stage: '$default',
  },
  isBase64Encoded: false,
};

/**
 * The real production wiring: configuration from the environment, Postgres through TypeORM, Nest
 * behind the Lambda adapter. Only the database is the test one.
 */
describeWithPostgres('Lambda handler', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    // Its own schema with the migrations applied; the handler connects to it through search_path.
    dataSource = await createTestDataSource('test_lambda');
    const url = new URL(process.env.TEST_DATABASE_URL ?? '');
    url.searchParams.set('options', '-c search_path=test_lambda');
    Object.assign(process.env, {
      DATABASE_URL: url.toString(),
      PAYMENT_API_URL: 'https://gateway.test/v1/',
      PAYMENT_PRIVATE_KEY: 'prv_test',
      PAYMENT_INTEGRITY_SECRET: 'integrity',
      PAYMENT_EVENTS_SECRET: 'events',
      ADMIN_API_KEY: 'admin',
    });
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  it('serves the Nest app through an API Gateway HTTP API event', async () => {
    const { handler } = await import('../src/lambda.js');
    const response = await handler(
      apiGatewayEvent,
      {} as Context,
      () => undefined,
    );

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual([]);
    // A real cold start: reading the configuration, connecting to Postgres and starting Nest.
  }, 30_000);
});
