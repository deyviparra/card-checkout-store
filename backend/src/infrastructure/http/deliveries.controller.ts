import { timingSafeEqual } from 'node:crypto';
import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Inject,
  Injectable,
  Param,
  ParseUUIDPipe,
  Patch,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  GetDeliveryUseCase,
  UpdateDeliveryStatusUseCase,
} from '../../application/use-cases/transaction-delivery.use-cases.js';
import { apiError, toHttpException } from './api-error.js';
import { UpdateDeliveryStatusDto } from './dto.js';
import { ADMIN_API_KEY } from './tokens.js';
import { toDeliveryView } from './views.js';

/**
 * Only the store moves an order to SHIPPED or DELIVERED. There are no user accounts, so the store
 * proves itself with a shared key in `X-Api-Key`, compared in constant time.
 */
@Injectable()
export class AdminApiKeyGuard implements CanActivate {
  constructor(@Inject(ADMIN_API_KEY) private readonly apiKey: string) {}

  canActivate(context: ExecutionContext): boolean {
    const received =
      context.switchToHttp().getRequest<Request>().header('x-api-key') ?? '';
    const expected = Buffer.from(this.apiKey);
    const given = Buffer.from(received);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw apiError(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHORIZED',
        'A valid X-Api-Key header is required',
      );
    }
    return true;
  }
}

@ApiTags('deliveries')
@Controller('deliveries')
export class DeliveriesController {
  constructor(
    private readonly getDelivery: GetDeliveryUseCase,
    private readonly updateDeliveryStatus: UpdateDeliveryStatusUseCase,
  ) {}

  @Get(':id')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    const result = await this.getDelivery.execute(id);
    if (!result.ok) throw toHttpException(result.error);
    return toDeliveryView(result.value);
  }

  @Patch(':id')
  @UseGuards(AdminApiKeyGuard)
  @ApiHeader({ name: 'X-Api-Key', required: true })
  async updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateDeliveryStatusDto,
  ) {
    const result = await this.updateDeliveryStatus.execute(id, body.status);
    if (!result.ok) throw toHttpException(result.error);
    return toDeliveryView(result.value);
  }
}
