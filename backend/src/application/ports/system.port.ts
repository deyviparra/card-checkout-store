/** Time and identifiers come from ports, so tests can fix them and the domain stays deterministic. */

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  /** Primary keys (UUID). */
  newId(): string;
  /** Our payment reference, sent to the gateway and unique per transaction. */
  newReference(): string;
}

/** Minimal logging port so use cases can record warnings without importing NestJS. */
export interface AppLogger {
  warn(message: string): void;
}
