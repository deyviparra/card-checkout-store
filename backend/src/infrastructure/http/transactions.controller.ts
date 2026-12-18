import {
  Body,
  Controller,
  Get,
  Headers,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
} from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  CreateTransactionUseCase,
  type CreateTransactionCommand,
} from '../../application/use-cases/create-transaction.use-case.js';
import { SyncPendingTransactionUseCase } from '../../application/use-cases/sync-pending-transaction.use-case.js';
import { apiError, toHttpException } from './api-error.js';
import { CreateTransactionDto } from './dto.js';
import { RateLimited } from './rate-limit.guard.js';
import { toTransactionView } from './views.js';

/** Letters, digits and dashes: a UUID fits, and nothing that could break a log line. */
const IDEMPOTENCY_KEY = /^[A-Za-z0-9-]{8,64}$/;

/** Postgres error 23505 on the idempotency key index: another request with the same key won the race. */
function isDuplicateIdempotencyKey(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '23505' &&
    'constraint' in error &&
    error.constraint === 'transactions_idempotency_key_key'
  );
}

@ApiTags('transactions')
@Controller('transactions')
export class TransactionsController {
  constructor(
    private readonly createTransaction: CreateTransactionUseCase,
    private readonly syncPendingTransaction: SyncPendingTransactionUseCase,
  ) {}

  /**
   * Creates the payment of a cart. The same Idempotency-Key always returns the same payment
   * (201 the first time, 200 after), so a double click or a retry never charges twice (D-017).
   * Stricter rate limit: each call can reach the payment gateway.
   */
  @Post()
  @RateLimited({ limit: 10, windowMs: 60_000 })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'UUID created by the client per checkout',
  })
  async create(
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: CreateTransactionDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!idempotencyKey || !IDEMPOTENCY_KEY.test(idempotencyKey)) {
      throw apiError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        'Idempotency-Key header must be 8 to 64 letters, digits or dashes',
      );
    }
    const command: CreateTransactionCommand = {
      idempotencyKey,
      customerId: body.customerId,
      items: body.items,
      delivery: body.delivery,
      payment: body.payment,
    };

    let result;
    try {
      result = await this.createTransaction.execute(command);
    } catch (error) {
      // Two identical requests at the same moment: both missed the lookup, and the database let only
      // one insert. The loser's work was rolled back; asking again returns the winner's payment.
      if (!isDuplicateIdempotencyKey(error)) throw error;
      result = await this.createTransaction.execute(command);
    }

    if (!result.ok) throw toHttpException(result.error);
    response.status(result.value.created ? HttpStatus.CREATED : HttpStatus.OK);
    return toTransactionView(result.value);
  }

  /**
   * The frontend polls this until the payment leaves PENDING. Webhooks update it first; if a
   * payment stays PENDING past the threshold, the use case falls back to asking the gateway.
   */
  @Get(':id')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    const result = await this.syncPendingTransaction.execute(id);
    if (!result.ok) throw toHttpException(result.error);
    return toTransactionView(result.value);
  }
}
