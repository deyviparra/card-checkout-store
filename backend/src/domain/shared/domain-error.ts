/**
 * Every business error has a stable machine-readable `code` and a human-readable `message`.
 * The HTTP layer maps each code to a status (for example INSUFFICIENT_STOCK → 409) in one place.
 */
export interface DomainError<Code extends string = string> {
  readonly code: Code;
  readonly message: string;
}
