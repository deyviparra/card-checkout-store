import { describe, expect, it } from '@jest/globals';
import { loadConfig } from './config.js';

const complete = {
  DATABASE_URL: 'postgresql://localhost/checkout',
  PAYMENT_API_URL: 'https://gateway.test/v1/',
  PAYMENT_PRIVATE_KEY: 'prv_test',
  PAYMENT_INTEGRITY_SECRET: 'integrity',
  PAYMENT_EVENTS_SECRET: 'events',
  ADMIN_API_KEY: 'admin',
};

describe('loadConfig', () => {
  it('reads the required values and uses the default fees', () => {
    const config = loadConfig(complete);

    expect(config.payment.apiUrl).toBe('https://gateway.test/v1');
    expect(config.payment.timeoutMs).toBe(10_000);
    expect(config.payment.statusCheckAfterMs).toBe(10_000);
    expect(config.pricing).toEqual({
      baseFeeInCents: 300_000,
      deliveryFeeInCents: 1_000_000,
      minimumTotalInCents: 150_000,
    });
    expect(config.corsOrigins).toEqual([]);
  });

  it('reads optional values', () => {
    const config = loadConfig({
      ...complete,
      BASE_FEE_IN_CENTS: '500000',
      PAYMENT_STATUS_CHECK_AFTER_MS: '5000',
      CORS_ORIGINS: 'http://localhost:5173, https://shop.test',
    });

    expect(config.payment.statusCheckAfterMs).toBe(5_000);
    expect(config.pricing.baseFeeInCents).toBe(500_000);
    expect(config.corsOrigins).toEqual([
      'http://localhost:5173',
      'https://shop.test',
    ]);
  });

  it('lists every missing variable at once', () => {
    expect(() => loadConfig({ DATABASE_URL: 'x' })).toThrow(
      'Missing configuration: PAYMENT_API_URL, PAYMENT_PRIVATE_KEY, PAYMENT_INTEGRITY_SECRET, PAYMENT_EVENTS_SECRET, ADMIN_API_KEY',
    );
  });

  it('rejects an amount that is not a whole number', () => {
    expect(() =>
      loadConfig({ ...complete, DELIVERY_FEE_IN_CENTS: '10.5' }),
    ).toThrow('DELIVERY_FEE_IN_CENTS must be a whole number');
    expect(() =>
      loadConfig({ ...complete, PAYMENT_STATUS_CHECK_AFTER_MS: '-1' }),
    ).toThrow('PAYMENT_STATUS_CHECK_AFTER_MS must be a whole number');
  });
});
