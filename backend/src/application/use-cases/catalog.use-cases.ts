import {
  productNotFound,
  type Product,
  type ProductNotFoundError,
} from '../../domain/product/product.js';
import { err, ok, type Result } from '../../domain/shared/result.js';
import type { ProductRepository } from '../ports/repositories.port.js';

export class ListProductsUseCase {
  constructor(private readonly products: ProductRepository) {}

  execute(): Promise<Product[]> {
    return this.products.findAll();
  }
}

export class GetProductUseCase {
  constructor(private readonly products: ProductRepository) {}

  async execute(id: string): Promise<Result<Product, ProductNotFoundError>> {
    const product = await this.products.findById(id);
    return product ? ok(product) : err(productNotFound([id]));
  }
}

export interface StockAvailability {
  readonly productId: string;
  readonly available: number;
}

/**
 * Stock of the products in a cart, checked when the cart opens (D-006). A product that no longer
 * exists is reported with 0 units, so the cart can flag it like any other sold-out line.
 */
export class GetStockAvailabilityUseCase {
  constructor(private readonly products: ProductRepository) {}

  async execute(productIds: readonly string[]): Promise<StockAvailability[]> {
    const found = await this.products.findByIds(productIds);
    const stockById = new Map(
      found.map((product) => [product.id, product.stock]),
    );
    return productIds.map((productId) => ({
      productId,
      available: stockById.get(productId) ?? 0,
    }));
  }
}
