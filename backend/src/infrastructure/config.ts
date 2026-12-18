import type { PricingPolicy } from '../domain/pricing/pricing.js';

export interface AppConfig {
  readonly databaseUrl: string;
  readonly payment: {
    readonly apiUrl: string;
    readonly privateKey: string;
    readonly integritySecret: string;
    readonly eventsSecret: string;
    readonly timeoutMs: number;
    /** Wait this long after creation before asking the gateway for a still-PENDING payment. */
    readonly statusCheckAfterMs: number;
  };
  /** Protects the store-only endpoint that moves a delivery forward (PATCH /deliveries/:id). */
  readonly adminApiKey: string;
  readonly pricing: PricingPolicy;
  /** Origins allowed by CORS. Empty in production: the SPA and the API share one domain. */
  readonly corsOrigins: readonly string[];
}

const REQUIRED = [
  'DATABASE_URL',
  'PAYMENT_API_URL',
  'PAYMENT_PRIVATE_KEY',
  'PAYMENT_INTEGRITY_SECRET',
  'PAYMENT_EVENTS_SECRET',
  'ADMIN_API_KEY',
] as const;

type Environment = Readonly<Record<string, string | undefined>>;

/** Reads a whole number (cents, milliseconds), or the default when the variable is not set. */
function wholeNumber(env: Environment, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${name} must be a whole number`);
  }
  return value;
}

/**
 * Builds the configuration from environment variables and fails at start-up, listing every missing
 * variable, instead of failing later in the middle of a payment. Values are never logged.
 */
export function loadConfig(env: Environment): AppConfig {
  const missing = REQUIRED.filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(`Missing configuration: ${missing.join(', ')}`);
  }
  const value = (name: (typeof REQUIRED)[number]): string => env[name] ?? '';

  return {
    databaseUrl: value('DATABASE_URL'),
    payment: {
      // Without a trailing slash, so paths can be appended as `${apiUrl}/transactions`.
      apiUrl: value('PAYMENT_API_URL').replace(/\/+$/, ''),
      privateKey: value('PAYMENT_PRIVATE_KEY'),
      integritySecret: value('PAYMENT_INTEGRITY_SECRET'),
      eventsSecret: value('PAYMENT_EVENTS_SECRET'),
      timeoutMs: wholeNumber(env, 'PAYMENT_TIMEOUT_MS', 10_000),
      statusCheckAfterMs: wholeNumber(
        env,
        'PAYMENT_STATUS_CHECK_AFTER_MS',
        10_000,
      ),
    },
    adminApiKey: value('ADMIN_API_KEY'),
    // Store settings (D-005). Defaults: 3.000 COP base fee, 10.000 COP delivery, 1.500 COP minimum.
    pricing: {
      baseFeeInCents: wholeNumber(env, 'BASE_FEE_IN_CENTS', 300_000),
      deliveryFeeInCents: wholeNumber(env, 'DELIVERY_FEE_IN_CENTS', 1_000_000),
      minimumTotalInCents: wholeNumber(env, 'MINIMUM_TOTAL_IN_CENTS', 150_000),
    },
    corsOrigins: (env.CORS_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin !== ''),
  };
}
