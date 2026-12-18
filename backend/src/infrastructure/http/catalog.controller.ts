import {
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  GetProductUseCase,
  GetStockAvailabilityUseCase,
  ListProductsUseCase,
} from '../../application/use-cases/catalog.use-cases.js';
import type { PricingPolicy } from '../../domain/pricing/pricing.js';
import { CURRENCY } from '../../domain/shared/money.js';
import { toHttpException } from './api-error.js';
import { StockQueryDto } from './dto.js';
import { PRICING } from './tokens.js';

@ApiTags('catalog')
@Controller()
export class CatalogController {
  constructor(
    private readonly listProducts: ListProductsUseCase,
    private readonly getProduct: GetProductUseCase,
    private readonly getStock: GetStockAvailabilityUseCase,
    @Inject(PRICING) private readonly pricing: PricingPolicy,
  ) {}

  @Get('products')
  list() {
    return this.listProducts.execute();
  }

  @Get('products/:id')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    const result = await this.getProduct.execute(id);
    if (!result.ok) throw toHttpException(result.error);
    return result.value;
  }

  /** The cart checks its lines when it opens, when the tab comes back and before paying (D-006). */
  @Get('stock')
  stock(@Query() query: StockQueryDto) {
    return this.getStock.execute(query.productIds);
  }

  /** Fees for the summary. The backend still recalculates every total itself (D-005). */
  @Get('pricing')
  @ApiOkResponse({ description: 'Fees and minimum total, in COP cents' })
  pricingPolicy() {
    return { ...this.pricing, currency: CURRENCY };
  }
}
