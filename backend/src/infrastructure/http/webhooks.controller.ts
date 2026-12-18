import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { HandlePaymentEventUseCase } from '../../application/use-cases/handle-payment-event.use-case.js';
import { toHttpException } from './api-error.js';
import { RateLimited } from './rate-limit.guard.js';

@ApiTags('webhooks')
@Controller('webhooks')
export class WebhooksController {
  private readonly logger = new Logger(WebhooksController.name);

  constructor(private readonly handlePaymentEvent: HandlePaymentEventUseCase) {}

  /**
   * Events from the payment gateway (D-008). Not rate limited: the gateway retries, and the checksum
   * is the real protection. Any correctly signed event gets 200, even when ignored (D-034).
   * The body is validated by the verifier (signature first), not by a DTO.
   */
  @Post('payments')
  @HttpCode(HttpStatus.OK)
  @RateLimited(null)
  async payments(
    @Body() body: unknown,
    @Headers('x-event-checksum') checksumHeader: string | undefined,
  ) {
    const result = await this.handlePaymentEvent.execute({
      body,
      checksumHeader,
    });

    if (!result.ok) {
      if (result.error.code === 'UNSUPPORTED_EVENT') {
        this.logger.log(`Event ignored: ${result.error.message}`);
        return { handled: 'IGNORED', reason: 'UNSUPPORTED_EVENT' };
      }
      this.logger.warn(`Event rejected: ${result.error.code}`);
      throw toHttpException(result.error);
    }

    this.logger.log(`Event handled: ${JSON.stringify(result.value)}`);
    return result.value;
  }
}
