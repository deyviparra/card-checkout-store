import type { CardBrand } from './apiClient';

export interface PaymentGatewayConfig {
  readonly apiUrl: string;
  readonly publicKey: string;
}

export interface GatewayAcceptanceTokens {
  readonly acceptanceToken: string;
  readonly acceptancePermalink: string;
  readonly personalDataAuthToken: string;
  readonly personalDataAuthPermalink: string;
}

export interface CardTokenizationInput {
  readonly number: string;
  readonly cvc: string;
  readonly expMonth: string;
  readonly expYear: string;
  readonly cardHolder: string;
}

export interface TokenizedCard {
  readonly token: string;
  readonly brand: CardBrand;
  readonly lastFour: string;
}

/**
 * Typed error for direct browser-to-payment-gateway calls.
 * Never includes sensitive card fields in its message or metadata.
 */
export class PaymentGatewayError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'PaymentGatewayError';
    this.status = status;
    this.code = code;
  }
}

interface GlobalProcessEnv {
  readonly process?: {
    readonly env?: Record<string, string | undefined>;
  };
}

function readEnvValue(key: 'VITE_PAYMENT_API_URL' | 'VITE_PAYMENT_PUBLIC_KEY'): string {
  // Vite replaces import.meta.env.VITE_* statically; Jest (CommonJS) falls back to process.env.
  if (typeof import.meta !== 'undefined' && import.meta.env) {
    const value =
      key === 'VITE_PAYMENT_API_URL'
        ? import.meta.env.VITE_PAYMENT_API_URL
        : import.meta.env.VITE_PAYMENT_PUBLIC_KEY;
    if (typeof value === 'string' && value.trim().length > 0) {
      return value.trim();
    }
  }

  const processEnv = (globalThis as GlobalProcessEnv).process?.env;
  const fallback = processEnv?.[key];
  return typeof fallback === 'string' ? fallback.trim() : '';
}

export function getPaymentGatewayConfig(): PaymentGatewayConfig {
  const apiUrl = readEnvValue('VITE_PAYMENT_API_URL').replace(/\/+$/, '');
  const publicKey = readEnvValue('VITE_PAYMENT_PUBLIC_KEY');

  if (!apiUrl || !publicKey) {
    throw new PaymentGatewayError(
      0,
      'GATEWAY_NOT_CONFIGURED',
      'Payment gateway configuration is missing. Please configure VITE_PAYMENT_API_URL and VITE_PAYMENT_PUBLIC_KEY.',
    );
  }

  return { apiUrl, publicKey };
}

function extractGatewayErrorMessage(payload: unknown, fallback: string): string {
  if (typeof payload !== 'object' || payload === null || !('error' in payload)) {
    return fallback;
  }
  const errorObj = (payload as { error: unknown }).error;
  if (typeof errorObj !== 'object' || errorObj === null) {
    return fallback;
  }
  const candidate = errorObj as { reason?: unknown; messages?: unknown };
  if (typeof candidate.reason === 'string' && candidate.reason.trim().length > 0) {
    return candidate.reason;
  }
  if (typeof candidate.messages === 'object' && candidate.messages !== null) {
    const firstList = Object.values(candidate.messages as Record<string, unknown>).find(
      (value): value is string[] => Array.isArray(value) && typeof value[0] === 'string',
    );
    if (firstList?.[0]) {
      return firstList[0];
    }
  }
  return fallback;
}

interface MerchantResponse {
  readonly data?: {
    readonly presigned_acceptance?: {
      readonly acceptance_token?: unknown;
      readonly permalink?: unknown;
    };
    readonly presigned_personal_data_auth?: {
      readonly acceptance_token?: unknown;
      readonly permalink?: unknown;
    };
  };
}

/**
 * Fetches fresh single-use legal acceptance tokens and PDF permalinks directly from
 * the payment gateway before confirming payment.
 */
export async function fetchAcceptanceTokens(
  config: PaymentGatewayConfig = getPaymentGatewayConfig(),
): Promise<GatewayAcceptanceTokens> {
  let response: Response;
  try {
    response = await fetch(
      `${config.apiUrl}/merchants/${encodeURIComponent(config.publicKey)}`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
    );
  } catch {
    throw new PaymentGatewayError(
      0,
      'GATEWAY_NETWORK_ERROR',
      'Unable to reach the payment gateway. Please check your connection and try again.',
    );
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    throw new PaymentGatewayError(
      response.status,
      'GATEWAY_ACCEPTANCE_ERROR',
      extractGatewayErrorMessage(payload, 'Unable to load payment terms from the gateway.'),
    );
  }

  const data = (payload as MerchantResponse | null)?.data;
  const acceptanceToken = data?.presigned_acceptance?.acceptance_token;
  const acceptancePermalink = data?.presigned_acceptance?.permalink;
  const personalDataAuthToken = data?.presigned_personal_data_auth?.acceptance_token;
  const personalDataAuthPermalink = data?.presigned_personal_data_auth?.permalink;

  if (
    typeof acceptanceToken !== 'string' ||
    typeof acceptancePermalink !== 'string' ||
    typeof personalDataAuthToken !== 'string' ||
    typeof personalDataAuthPermalink !== 'string'
  ) {
    throw new PaymentGatewayError(
      response.status,
      'GATEWAY_INVALID_RESPONSE',
      'The payment gateway returned incomplete acceptance terms.',
    );
  }

  return {
    acceptanceToken,
    acceptancePermalink,
    personalDataAuthToken,
    personalDataAuthPermalink,
  };
}

interface TokenizeCardResponse {
  readonly data?: {
    readonly id?: unknown;
    readonly brand?: unknown;
    readonly last_four?: unknown;
  };
}

function normalizeGatewayBrand(rawBrand: unknown, cardNumber: string): CardBrand {
  if (typeof rawBrand === 'string') {
    const upper = rawBrand.toUpperCase();
    if (upper === 'MASTERCARD') {
      return 'MASTERCARD';
    }
    if (upper === 'VISA') {
      return 'VISA';
    }
  }
  return cardNumber.startsWith('4') ? 'VISA' : 'MASTERCARD';
}

/**
 * Tokenizes a card directly from the browser against the payment gateway using only
 * the public key, so the full PAN and CVC never touch our backend.
 */
export async function tokenizeCard(
  input: CardTokenizationInput,
  config: PaymentGatewayConfig = getPaymentGatewayConfig(),
): Promise<TokenizedCard> {
  const digitsOnly = input.number.replace(/\D/g, '');
  let response: Response;

  try {
    response = await fetch(`${config.apiUrl}/tokens/cards`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.publicKey}`,
      },
      body: JSON.stringify({
        number: digitsOnly,
        cvc: input.cvc.trim(),
        exp_month: input.expMonth.trim(),
        exp_year: input.expYear.trim(),
        card_holder: input.cardHolder.trim(),
      }),
    });
  } catch {
    throw new PaymentGatewayError(
      0,
      'GATEWAY_NETWORK_ERROR',
      'Unable to reach the payment gateway to tokenize your card. Please try again.',
    );
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    throw new PaymentGatewayError(
      response.status,
      'CARD_TOKENIZATION_FAILED',
      extractGatewayErrorMessage(
        payload,
        'Your card could not be verified by the payment gateway. Please check the details.',
      ),
    );
  }

  const data = (payload as TokenizeCardResponse | null)?.data;
  if (typeof data?.id !== 'string' || data.id.length === 0) {
    throw new PaymentGatewayError(
      response.status,
      'GATEWAY_INVALID_RESPONSE',
      'The payment gateway did not return a valid card token.',
    );
  }

  const lastFour =
    typeof data.last_four === 'string' && data.last_four.length === 4
      ? data.last_four
      : digitsOnly.slice(-4);

  return {
    token: data.id,
    brand: normalizeGatewayBrand(data.brand, digitsOnly),
    lastFour,
  };
}
