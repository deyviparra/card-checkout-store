import type { Context } from 'aws-lambda';
import { handler } from '../src/lambda.js';

const apiGatewayEvent = {
  version: '2.0',
  routeKey: '$default',
  rawPath: '/api/health',
  rawQueryString: '',
  headers: { host: 'example.com' },
  requestContext: {
    http: {
      method: 'GET',
      path: '/api/health',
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

describe('Lambda handler', () => {
  it('serves the Nest app through an API Gateway HTTP API event', async () => {
    const response = await handler(
      apiGatewayEvent,
      {} as Context,
      () => undefined,
    );

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ status: 'ok' });
  });
});
