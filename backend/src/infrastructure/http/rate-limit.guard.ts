import {
  HttpStatus,
  Injectable,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { Clock } from '../../application/ports/system.port.js';
import { apiError } from './api-error.js';

export interface RateLimit {
  /** Requests allowed per client IP and route in each window. */
  readonly limit: number;
  readonly windowMs: number;
}

const RATE_LIMIT = 'rateLimit';
export const DEFAULT_RATE_LIMIT: RateLimit = { limit: 100, windowMs: 60_000 };

/** Overrides the limit of one route; `null` turns it off (the webhook: the gateway retries). */
export const RateLimited = (rateLimit: RateLimit | null) =>
  SetMetadata(RATE_LIMIT, rateLimit);

/**
 * Fixed-window rate limit per client IP and route, kept in memory (D-040).
 * Each Lambda instance counts on its own, so it slows a single abusive client down rather than
 * being an exact global limit; API Gateway's stage throttling is the global barrier.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly windows = new Map<
    string,
    { startedAt: number; count: number }
  >();

  constructor(
    private readonly reflector: Reflector,
    private readonly clock: Clock,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const rateLimit = this.reflector.getAllAndOverride<
      RateLimit | null | undefined
    >(RATE_LIMIT, [context.getHandler(), context.getClass()]);
    if (rateLimit === null) return true;
    const { limit, windowMs } = rateLimit ?? DEFAULT_RATE_LIMIT;

    const request = context.switchToHttp().getRequest<Request>();
    const key = `${request.ip}|${request.method}|${request.route?.path ?? request.path}`;
    const now = this.clock.now().getTime();

    this.forgetOldWindows(now, windowMs);
    const window = this.windows.get(key);
    if (!window || now - window.startedAt >= windowMs) {
      this.windows.set(key, { startedAt: now, count: 1 });
      return true;
    }
    window.count += 1;
    if (window.count > limit) {
      throw apiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'TOO_MANY_REQUESTS',
        'Too many requests, try again in a minute',
      );
    }
    return true;
  }

  /** Keeps memory bounded: once there are many clients, drop the windows that already ended. */
  private forgetOldWindows(now: number, windowMs: number): void {
    if (this.windows.size < 10_000) return;
    for (const [key, window] of this.windows) {
      if (now - window.startedAt >= windowMs) this.windows.delete(key);
    }
  }
}
