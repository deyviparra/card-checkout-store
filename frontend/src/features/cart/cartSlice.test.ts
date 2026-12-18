import { setupStore } from '../../app/store';
import type { Product } from '../../services/apiClient';
import {
  addItem,
  cartReducer,
  clearCart,
  MAX_QUANTITY_PER_LINE,
  removeItem,
  selectCartItemCount,
  selectCartItems,
  selectCartLinesWithProduct,
  selectCartQuantityByProductId,
  selectCartSubtotalInCents,
  updateItemQuantity,
} from './cartSlice';

const products: Product[] = [
  {
    id: 'prod-1',
    name: 'Coffee Beans',
    description: 'Single origin.',
    priceInCents: 4_500_000,
    stock: 4,
    imageUrl: '/images/beans.webp',
  },
  {
    id: 'prod-2',
    name: 'Travel Mug',
    description: 'Insulated steel mug.',
    priceInCents: 8_000_000,
    stock: 10,
    imageUrl: '/images/mug.webp',
  },
];

describe('cartSlice', () => {
  it('adds a new item and merges quantities without exceeding available stock', () => {
    let state = cartReducer(undefined, { type: 'init' });

    state = cartReducer(state, addItem({ productId: 'prod-1', quantity: 2, availableStock: 4 }));
    expect(state.items).toEqual([{ productId: 'prod-1', quantity: 2 }]);

    state = cartReducer(state, addItem({ productId: 'prod-1', quantity: 5, availableStock: 4 }));
    expect(state.items).toEqual([{ productId: 'prod-1', quantity: 4 }]);
  });

  it('caps quantities at MAX_QUANTITY_PER_LINE even when stock is larger', () => {
    const state = cartReducer(
      undefined,
      addItem({ productId: 'prod-1', quantity: 150, availableStock: 200 }),
    );
    expect(state.items).toEqual([{ productId: 'prod-1', quantity: MAX_QUANTITY_PER_LINE }]);
  });

  it('ignores non-positive quantities or out-of-stock products', () => {
    let state = cartReducer(undefined, { type: 'init' });

    state = cartReducer(state, addItem({ productId: 'prod-1', quantity: 0, availableStock: 5 }));
    state = cartReducer(state, addItem({ productId: 'prod-1', quantity: -2, availableStock: 5 }));
    state = cartReducer(state, addItem({ productId: 'prod-1', quantity: 1, availableStock: 0 }));

    expect(state.items).toEqual([]);
  });

  it('updates item quantity within stock bounds and removes line when set to 0', () => {
    let state = cartReducer(
      undefined,
      addItem({ productId: 'prod-1', quantity: 2, availableStock: 5 }),
    );

    state = cartReducer(
      state,
      updateItemQuantity({ productId: 'prod-1', quantity: 10, availableStock: 5 }),
    );
    expect(state.items).toEqual([{ productId: 'prod-1', quantity: 5 }]);

    state = cartReducer(
      state,
      updateItemQuantity({ productId: 'prod-1', quantity: 0, availableStock: 5 }),
    );
    expect(state.items).toEqual([]);
  });

  it('does nothing when updating a product not in the cart', () => {
    const state = cartReducer(
      undefined,
      updateItemQuantity({ productId: 'missing', quantity: 2, availableStock: 5 }),
    );
    expect(state.items).toEqual([]);
  });

  it('removes a single item or clears the entire cart', () => {
    let state = cartReducer(
      undefined,
      addItem({ productId: 'prod-1', quantity: 1, availableStock: 4 }),
    );
    state = cartReducer(state, addItem({ productId: 'prod-2', quantity: 3, availableStock: 10 }));

    state = cartReducer(state, removeItem('prod-1'));
    expect(state.items).toEqual([{ productId: 'prod-2', quantity: 3 }]);

    state = cartReducer(state, clearCart());
    expect(state.items).toEqual([]);
  });

  it('computes item count, per-product quantity, enriched lines, and subtotal', () => {
    const store = setupStore({
      catalog: {
        items: products,
        status: 'succeeded',
        error: null,
        detailProductId: null,
        detailStatus: 'idle',
        detailError: null,
        detailErrorCode: null,
      },
      cart: {
        items: [
          { productId: 'prod-1', quantity: 2 },
          { productId: 'prod-2', quantity: 1 },
          { productId: 'unknown', quantity: 3 },
        ],
      },
    });

    const state = store.getState();

    expect(selectCartItems(state)).toHaveLength(3);
    expect(selectCartItemCount(state)).toBe(6);
    expect(selectCartQuantityByProductId(state, 'prod-1')).toBe(2);
    expect(selectCartQuantityByProductId(state, 'missing')).toBe(0);
    expect(selectCartSubtotalInCents(state)).toBe(2 * 4_500_000 + 8_000_000);

    const enriched = selectCartLinesWithProduct(state);
    expect(enriched[0].product?.name).toBe('Coffee Beans');
    expect(enriched[0].lineTotalInCents).toBe(9_000_000);
    expect(enriched[2].product).toBeNull();
    expect(enriched[2].lineTotalInCents).toBe(0);
  });
});
