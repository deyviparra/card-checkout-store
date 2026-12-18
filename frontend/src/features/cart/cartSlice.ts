import { createSelector, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { Product } from '../../services/apiClient';
import type { Cents } from '../../shared/lib/money';
import { selectCatalogItems, type CatalogState } from '../catalog/catalogSlice';

/** Matches the backend order-line upper bound so the UI never lets a line exceed it. */
export const MAX_QUANTITY_PER_LINE = 99;

/**
 * Only productId and quantity live in the cart slice (DISENO section 10).
 * Prices always come from the catalog so persisted carts never keep stale prices.
 */
export interface CartLine {
  readonly productId: string;
  readonly quantity: number;
}

export interface CartState {
  items: CartLine[];
}

export interface AddCartItemPayload {
  readonly productId: string;
  readonly quantity: number;
  readonly availableStock: number;
}

export interface UpdateCartItemPayload {
  readonly productId: string;
  readonly quantity: number;
  readonly availableStock: number;
}

export interface EnrichedCartLine {
  readonly productId: string;
  readonly quantity: number;
  readonly product: Product | null;
  readonly lineTotalInCents: Cents;
}

const initialState: CartState = {
  items: [],
};

function clampStockLimit(availableStock: number): number {
  return Math.min(Math.floor(availableStock), MAX_QUANTITY_PER_LINE);
}

const cartSlice = createSlice({
  name: 'cart',
  initialState,
  reducers: {
    addItem(state, action: PayloadAction<AddCartItemPayload>) {
      const { productId, quantity, availableStock } = action.payload;
      const toAdd = Math.floor(quantity);
      const maxAllowed = clampStockLimit(availableStock);

      if (toAdd <= 0 || maxAllowed <= 0) {
        return;
      }

      const existing = state.items.find((line) => line.productId === productId);
      if (existing) {
        existing.quantity = Math.min(existing.quantity + toAdd, maxAllowed);
      } else {
        state.items.push({
          productId,
          quantity: Math.min(toAdd, maxAllowed),
        });
      }
    },
    updateItemQuantity(state, action: PayloadAction<UpdateCartItemPayload>) {
      const { productId, quantity, availableStock } = action.payload;
      const index = state.items.findIndex((line) => line.productId === productId);
      if (index === -1) {
        return;
      }

      const nextQuantity = Math.floor(quantity);
      const maxAllowed = clampStockLimit(availableStock);

      if (nextQuantity <= 0 || maxAllowed <= 0) {
        state.items.splice(index, 1);
        return;
      }

      state.items[index].quantity = Math.min(nextQuantity, maxAllowed);
    },
    removeItem(state, action: PayloadAction<string>) {
      state.items = state.items.filter((line) => line.productId !== action.payload);
    },
    clearCart(state) {
      state.items = [];
    },
  },
});

export const { addItem, updateItemQuantity, removeItem, clearCart } = cartSlice.actions;
export const cartReducer = cartSlice.reducer;

type CartSliceState = { readonly cart: CartState };
type CartWithCatalogState = { readonly cart: CartState; readonly catalog: CatalogState };

export const selectCartItems = (state: CartSliceState): readonly CartLine[] => state.cart.items;

export const selectCartItemCount = (state: CartSliceState): number =>
  state.cart.items.reduce((total, line) => total + line.quantity, 0);

export const selectCartQuantityByProductId = (
  state: CartSliceState,
  productId: string,
): number => state.cart.items.find((line) => line.productId === productId)?.quantity ?? 0;

/** Combines cart lines with catalog products so each row displays live price and stock. */
export const selectCartLinesWithProduct = createSelector(
  [selectCartItems, selectCatalogItems],
  (cartItems, catalogItems): readonly EnrichedCartLine[] => {
    const productsById = new Map(catalogItems.map((product) => [product.id, product]));
    return cartItems.map((line) => {
      const product = productsById.get(line.productId) ?? null;
      return {
        productId: line.productId,
        quantity: line.quantity,
        product,
        lineTotalInCents: product ? product.priceInCents * line.quantity : 0,
      };
    });
  },
);

export const selectCartSubtotalInCents = (state: CartWithCatalogState): Cents =>
  selectCartLinesWithProduct(state).reduce((sum, line) => sum + line.lineTotalInCents, 0);
