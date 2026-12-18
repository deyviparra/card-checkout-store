import type { CardBrand, CustomerInput, DeliveryInput } from '../../services/apiClient';

export interface CardDraft {
  readonly number: string;
  readonly expiry: string;
  readonly cvc: string;
  readonly cardHolder: string;
  readonly installments: number;
}

export interface ParsedCardData {
  readonly number: string;
  readonly cvc: string;
  readonly expMonth: string;
  readonly expYear: string;
  readonly cardHolder: string;
  readonly brand: CardBrand;
  readonly lastFour: string;
  readonly installments: number;
}

export interface CheckoutFormErrors {
  readonly cardNumber?: string;
  readonly cardExpiry?: string;
  readonly cardCvc?: string;
  readonly cardHolder?: string;
  readonly installments?: string;
  readonly customerEmail?: string;
  readonly customerFullName?: string;
  readonly customerPhone?: string;
  readonly deliveryRecipientName?: string;
  readonly deliveryPhone?: string;
  readonly deliveryAddressLine?: string;
  readonly deliveryCity?: string;
  readonly deliveryRegion?: string;
}

export function stripNonDigits(value: string): string {
  return value.replace(/\D/g, '');
}

/**
 * Detects VISA (prefix 4) or MasterCard (51-55 and 2221-2720) as soon as the prefix is typed.
 */
export function detectCardBrand(value: string): CardBrand | null {
  const digits = stripNonDigits(value);
  if (digits.length === 0) {
    return null;
  }
  if (digits.startsWith('4')) {
    return 'VISA';
  }
  if (/^5[1-5]/.test(digits)) {
    return 'MASTERCARD';
  }
  if (/^2(?:22[1-9]|2[3-9]\d|[3-6]\d{2}|7[01]\d|720)/.test(digits)) {
    return 'MASTERCARD';
  }
  return null;
}

/** Validates card number structure using the Luhn checksum algorithm. */
export function isValidLuhn(value: string): boolean {
  const digits = stripNonDigits(value);
  if (digits.length < 13 || digits.length > 19) {
    return false;
  }

  let sum = 0;
  let shouldDouble = false;

  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }

  return sum % 10 === 0;
}

/** Formats raw card input into 4-digit groups capped at 19 digits. */
export function formatCardNumber(value: string): string {
  const digits = stripNonDigits(value).slice(0, 19);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

/** Formats raw expiry input into MM/YY as the user types. */
export function formatExpiry(value: string): string {
  const digits = stripNonDigits(value).slice(0, 4);
  if (digits.length <= 2) {
    return digits;
  }
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

export function validateCardNumber(value: string): string | null {
  const digits = stripNonDigits(value);
  if (digits.length === 0) {
    return 'Card number is required.';
  }

  const brand = detectCardBrand(digits);
  if (!brand) {
    return 'Only VISA and MasterCard cards are supported.';
  }

  const validLength =
    brand === 'MASTERCARD'
      ? digits.length === 16
      : digits.length === 13 || digits.length === 16 || digits.length === 19;

  if (!validLength || !isValidLuhn(digits)) {
    return 'Enter a valid card number.';
  }

  return null;
}

export type ExpiryParseResult =
  | { readonly ok: true; readonly expMonth: string; readonly expYear: string }
  | { readonly ok: false; readonly error: string };

/**
 * Validates MM/YY format and ensures the expiration month is not in the past.
 * Accepts an explicit clock date so unit tests stay deterministic.
 */
export function parseExpiry(value: string, now: Date = new Date()): ExpiryParseResult {
  const trimmed = value.trim();
  const match = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(trimmed);
  if (!match) {
    return { ok: false, error: 'Use MM/YY format (e.g. 08/29).' };
  }

  const expMonth = match[1];
  const expYear = match[2];
  const monthNumber = Number(expMonth);
  const fullYear = 2000 + Number(expYear);
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  if (fullYear < currentYear || (fullYear === currentYear && monthNumber < currentMonth)) {
    return { ok: false, error: 'This card has expired.' };
  }

  return { ok: true, expMonth, expYear };
}

export function validateCvc(value: string): string | null {
  const trimmed = value.trim();
  if (!/^\d{3,4}$/.test(trimmed)) {
    return 'Enter a 3 or 4 digit security code.';
  }
  return null;
}

export function validateCardHolder(value: string): string | null {
  // Payment gateway rejects card_holder values shorter than 5 characters.
  if (value.trim().length < 5) {
    return 'Enter the cardholder name (at least 5 characters).';
  }
  return null;
}

export function validateInstallments(installments: number): string | null {
  if (!Number.isInteger(installments) || installments < 1 || installments > 36) {
    return 'Installments must be between 1 and 36.';
  }
  return null;
}

export function validateEmail(value: string): string | null {
  const trimmed = value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return 'Enter a valid email address.';
  }
  return null;
}

export function validateFullName(value: string): string | null {
  if (value.trim().length < 2) {
    return 'Enter your full name.';
  }
  return null;
}

export function validateColombianPhone(value: string): string | null {
  const digits = stripNonDigits(value);
  if (!/^3\d{9}$/.test(digits)) {
    return 'Enter a 10-digit Colombian mobile number starting with 3.';
  }
  return null;
}

export function validateRecipientName(value: string): string | null {
  if (value.trim().length < 2) {
    return 'Enter the recipient name.';
  }
  return null;
}

export function validateAddressLine(value: string): string | null {
  if (value.trim().length < 5) {
    return 'Enter a delivery address (at least 5 characters).';
  }
  return null;
}

export function validateCity(value: string): string | null {
  if (value.trim().length < 2) {
    return 'Enter the delivery city.';
  }
  return null;
}

export function validateRegion(value: string): string | null {
  if (value.trim().length < 2) {
    return 'Enter the department or region.';
  }
  return null;
}

export function validateCheckoutForm(
  card: CardDraft,
  customer: CustomerInput,
  delivery: DeliveryInput,
  now: Date = new Date(),
): {
  readonly errors: CheckoutFormErrors;
  readonly parsedCard: ParsedCardData | null;
  readonly normalizedCustomer: CustomerInput;
  readonly normalizedDelivery: DeliveryInput;
} {
  const errors: Record<string, string> = {};

  const cardNumberError = validateCardNumber(card.number);
  if (cardNumberError) {
    errors.cardNumber = cardNumberError;
  }

  const expiryResult = parseExpiry(card.expiry, now);
  if (!expiryResult.ok) {
    errors.cardExpiry = expiryResult.error;
  }

  const cvcError = validateCvc(card.cvc);
  if (cvcError) {
    errors.cardCvc = cvcError;
  }

  const cardHolderError = validateCardHolder(card.cardHolder);
  if (cardHolderError) {
    errors.cardHolder = cardHolderError;
  }

  const installmentsError = validateInstallments(card.installments);
  if (installmentsError) {
    errors.installments = installmentsError;
  }

  const emailError = validateEmail(customer.email);
  if (emailError) {
    errors.customerEmail = emailError;
  }

  const fullNameError = validateFullName(customer.fullName);
  if (fullNameError) {
    errors.customerFullName = fullNameError;
  }

  const customerPhoneError = validateColombianPhone(customer.phone);
  if (customerPhoneError) {
    errors.customerPhone = customerPhoneError;
  }

  const recipientError = validateRecipientName(delivery.recipientName);
  if (recipientError) {
    errors.deliveryRecipientName = recipientError;
  }

  const deliveryPhoneError = validateColombianPhone(delivery.phone);
  if (deliveryPhoneError) {
    errors.deliveryPhone = deliveryPhoneError;
  }

  const addressError = validateAddressLine(delivery.addressLine);
  if (addressError) {
    errors.deliveryAddressLine = addressError;
  }

  const cityError = validateCity(delivery.city);
  if (cityError) {
    errors.deliveryCity = cityError;
  }

  const regionError = validateRegion(delivery.region);
  if (regionError) {
    errors.deliveryRegion = regionError;
  }

  const normalizedCustomer: CustomerInput = {
    email: customer.email.trim(),
    fullName: customer.fullName.trim(),
    phone: stripNonDigits(customer.phone),
  };

  const normalizedDelivery: DeliveryInput = {
    recipientName: delivery.recipientName.trim(),
    phone: stripNonDigits(delivery.phone),
    addressLine: delivery.addressLine.trim(),
    city: delivery.city.trim(),
    region: delivery.region.trim(),
  };

  const hasErrors = Object.keys(errors).length > 0;
  const digits = stripNonDigits(card.number);
  const brand = detectCardBrand(digits);

  const parsedCard: ParsedCardData | null =
    !hasErrors && brand && expiryResult.ok
      ? {
          number: digits,
          cvc: card.cvc.trim(),
          expMonth: expiryResult.expMonth,
          expYear: expiryResult.expYear,
          cardHolder: card.cardHolder.trim(),
          brand,
          lastFour: digits.slice(-4),
          installments: card.installments,
        }
      : null;

  return {
    errors: errors as CheckoutFormErrors,
    parsedCard,
    normalizedCustomer,
    normalizedDelivery,
  };
}
