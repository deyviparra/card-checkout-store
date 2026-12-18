import { HttpException, HttpStatus } from '@nestjs/common';
import type { DomainError } from '../../domain/shared/domain-error.js';

/** The only error shape the API answers with (DISENO §6). */
export interface ApiErrorBody {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details?: unknown;
  };
}

/**
 * HTTP status of every business error. This table is the "Result → HTTP" edge of ROP: the use cases
 * return a typed Err, and only here does it become a status code.
 */
const STATUS_BY_CODE: Readonly<Record<string, HttpStatus>> = {
  INVALID_ORDER: HttpStatus.BAD_REQUEST,
  INVALID_EVENT_PAYLOAD: HttpStatus.BAD_REQUEST,
  INVALID_EVENT_SIGNATURE: HttpStatus.UNAUTHORIZED,
  PRODUCT_NOT_FOUND: HttpStatus.NOT_FOUND,
  CUSTOMER_NOT_FOUND: HttpStatus.NOT_FOUND,
  TRANSACTION_NOT_FOUND: HttpStatus.NOT_FOUND,
  DELIVERY_NOT_FOUND: HttpStatus.NOT_FOUND,
  INSUFFICIENT_STOCK: HttpStatus.CONFLICT,
  INVALID_DELIVERY_TRANSITION: HttpStatus.CONFLICT,
  BELOW_MINIMUM_AMOUNT: HttpStatus.UNPROCESSABLE_ENTITY,
  PAYMENT_GATEWAY_UNAVAILABLE: HttpStatus.BAD_GATEWAY,
  PAYMENT_GATEWAY_REJECTED: HttpStatus.BAD_GATEWAY,
};

/**
 * Extra data the client can act on. A stock error lists each short line, so the cart can mark
 * exactly which product ran out; other errors pass their own fields (ids, amounts, statuses).
 */
function detailsOf(error: DomainError<string>): unknown {
  const {
    code: _code,
    message: _message,
    ...rest
  } = error as DomainError<string> & Record<string, unknown>;
  if ('shortages' in rest) return rest.shortages;
  return Object.keys(rest).length > 0 ? rest : undefined;
}

export function apiError(
  status: HttpStatus,
  code: string,
  message: string,
  details?: unknown,
): HttpException {
  const body: ApiErrorBody = {
    error:
      details === undefined ? { code, message } : { code, message, details },
  };
  return new HttpException(body, status);
}

/** Turns a business error into the HTTP error the controller throws. Unknown codes are a bug: 500. */
export function toHttpException(error: DomainError<string>): HttpException {
  return apiError(
    STATUS_BY_CODE[error.code] ?? HttpStatus.INTERNAL_SERVER_ERROR,
    error.code,
    error.message,
    detailsOf(error),
  );
}
