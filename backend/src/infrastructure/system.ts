import { randomUUID } from 'node:crypto';
import type { Clock, IdGenerator } from '../application/ports/system.port.js';

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

export class RandomIds implements IdGenerator {
  newId(): string {
    return randomUUID();
  }

  /** Random, so nobody can guess another customer's reference. 42 characters, under the 64 limit. */
  newReference(): string {
    return `ORDER-${randomUUID()}`;
  }
}
