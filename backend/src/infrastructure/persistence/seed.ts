import type { DataSource } from 'typeorm';
import type { Product } from '../../domain/product/product.js';

/**
 * The store catalog. Fixed ids, so the frontend, the tests and a second run of the seed all point
 * to the same products. Prices in COP cents (D-012): 89.900 COP is 8_990_000 cents.
 */
export const SEED_PRODUCTS: readonly Product[] = [
  {
    id: 'd54229e2-7587-4740-b497-7e945c69407d',
    name: 'Ceramic pour-over dripper',
    description:
      'Cone dripper with spiral ribs for an even extraction. Brews one or two cups.',
    priceInCents: 8_990_000,
    stock: 15,
    imageUrl: '/images/dripper.webp',
  },
  {
    id: 'cc6c98e8-796c-488b-a161-769cc977bf2d',
    name: 'Paper filters (100 pack)',
    description: 'Unbleached paper filters sized for the cone dripper.',
    priceInCents: 1_890_000,
    stock: 40,
    imageUrl: '/images/filters.webp',
  },
  {
    id: 'c15b8d56-c199-46ff-99ad-2a4fb6134ca6',
    name: 'Single-origin coffee beans (500 g)',
    description:
      'Washed process beans from Huila, medium roast, with notes of panela and citrus.',
    priceInCents: 5_400_000,
    stock: 30,
    imageUrl: '/images/beans.webp',
  },
  {
    id: 'b591e9c5-fa2f-41f3-882c-475c72623281',
    name: 'Stoneware mug',
    description: 'Hand-glazed 350 ml mug that keeps coffee warm for longer.',
    priceInCents: 3_500_000,
    stock: 25,
    imageUrl: '/images/mug.webp',
  },
  {
    id: 'e13cf270-1f6d-432c-9181-025d2992c76d',
    name: 'Gooseneck kettle',
    description:
      '1 litre stainless steel kettle with a thin spout for a steady pour.',
    priceInCents: 18_900_000,
    stock: 8,
    imageUrl: '/images/kettle.webp',
  },
  {
    id: '855051f7-7ab7-4dfe-9afb-a9b4089e7f8e',
    name: 'Manual burr grinder',
    description:
      'Steel burrs with 30 grind settings, from espresso to French press.',
    priceInCents: 24_900_000,
    stock: 3,
    imageUrl: '/images/grinder.webp',
  },
];

/**
 * Inserts the catalog. `ON CONFLICT (id) DO NOTHING` makes it safe to run again: products that
 * already exist keep their current stock instead of being reset.
 * Returns how many products were inserted.
 */
export async function seedProducts(dataSource: DataSource): Promise<number> {
  let inserted = 0;
  for (const product of SEED_PRODUCTS) {
    const rows: unknown[] = await dataSource.query(
      `INSERT INTO products (id, name, description, price_in_cents, stock, image_url)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO NOTHING
       RETURNING id`,
      [
        product.id,
        product.name,
        product.description,
        product.priceInCents,
        product.stock,
        product.imageUrl,
      ],
    );
    inserted += rows.length;
  }
  return inserted;
}
