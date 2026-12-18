import { createAsyncThunk, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import {
  ApiError,
  getProductById,
  getProducts,
  type Product,
  type StockItem,
} from '../../services/apiClient';

export type LoadStatus = 'idle' | 'loading' | 'succeeded' | 'failed';

export interface CatalogState {
  items: Product[];
  status: LoadStatus;
  error: string | null;
  detailProductId: string | null;
  detailStatus: LoadStatus;
  detailError: string | null;
  detailErrorCode: string | null;
}

const initialState: CatalogState = {
  items: [],
  status: 'idle',
  error: null,
  detailProductId: null,
  detailStatus: 'idle',
  detailError: null,
  detailErrorCode: null,
};

interface DetailRejection {
  readonly code: string;
  readonly message: string;
}

/** Loads the full product catalog from GET /api/products. */
export const fetchProducts = createAsyncThunk<Product[], void, { rejectValue: string }>(
  'catalog/fetchProducts',
  async (_, { rejectWithValue }) => {
    try {
      return await getProducts();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to load products.';
      return rejectWithValue(message);
    }
  },
);

/** Loads a single product from GET /api/products/:id for direct visits or page refreshes. */
export const fetchProductById = createAsyncThunk<
  Product,
  string,
  { rejectValue: DetailRejection }
>('catalog/fetchProductById', async (productId, { rejectWithValue }) => {
  try {
    return await getProductById(productId);
  } catch (error) {
    if (error instanceof ApiError) {
      return rejectWithValue({ code: error.code, message: error.message });
    }
    const message = error instanceof Error ? error.message : 'Unable to load product.';
    return rejectWithValue({ code: 'UNKNOWN_ERROR', message });
  }
});

const catalogSlice = createSlice({
  name: 'catalog',
  initialState,
  reducers: {
    /** Keeps cached catalog stock aligned with live responses from GET /api/stock or 409 errors. */
    applyStockSnapshot(state, action: PayloadAction<readonly StockItem[]>) {
      const stockById = new Map(
        action.payload
          .filter((item) => typeof item.productId === 'string' && Number.isFinite(item.available))
          .map((item) => [item.productId, item.available]),
      );
      for (const product of state.items) {
        const latest = stockById.get(product.id);
        if (latest !== undefined) {
          product.stock = Math.max(0, latest);
        }
      }
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchProducts.pending, (state) => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(fetchProducts.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.items = action.payload;
        state.error = null;
      })
      .addCase(fetchProducts.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload ?? action.error.message ?? 'Unable to load products.';
      })
      .addCase(fetchProductById.pending, (state, action) => {
        state.detailProductId = action.meta.arg;
        state.detailStatus = 'loading';
        state.detailError = null;
        state.detailErrorCode = null;
      })
      .addCase(fetchProductById.fulfilled, (state, action) => {
        const product = action.payload;
        const existingIndex = state.items.findIndex((item) => item.id === product.id);
        if (existingIndex >= 0) {
          state.items[existingIndex] = product;
        } else {
          state.items.push(product);
        }
        state.detailProductId = product.id;
        state.detailStatus = 'succeeded';
        state.detailError = null;
        state.detailErrorCode = null;
      })
      .addCase(fetchProductById.rejected, (state, action) => {
        // Ignore stale rejections if the user already navigated to another product.
        if (state.detailProductId !== action.meta.arg) {
          return;
        }
        state.detailStatus = 'failed';
        state.detailError =
          action.payload?.message ?? action.error.message ?? 'Unable to load product.';
        state.detailErrorCode = action.payload?.code ?? 'UNKNOWN_ERROR';
      });
  },
});

export const { applyStockSnapshot } = catalogSlice.actions;
export const catalogReducer = catalogSlice.reducer;

type CatalogSliceState = { readonly catalog: CatalogState };

export const selectCatalogItems = (state: CatalogSliceState): readonly Product[] =>
  state.catalog.items;

export const selectCatalogStatus = (state: CatalogSliceState): LoadStatus => state.catalog.status;

export const selectCatalogError = (state: CatalogSliceState): string | null => state.catalog.error;

export const selectProductById = (
  state: CatalogSliceState,
  productId: string,
): Product | undefined => state.catalog.items.find((item) => item.id === productId);

export const selectDetailProductId = (state: CatalogSliceState): string | null =>
  state.catalog.detailProductId;

export const selectDetailStatus = (state: CatalogSliceState): LoadStatus =>
  state.catalog.detailStatus;

export const selectDetailError = (state: CatalogSliceState): string | null =>
  state.catalog.detailError;

export const selectDetailErrorCode = (state: CatalogSliceState): string | null =>
  state.catalog.detailErrorCode;
