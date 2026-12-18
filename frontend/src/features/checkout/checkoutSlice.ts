import { createAsyncThunk, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import {
  ApiError,
  getPricing,
  getStock,
  type CardBrand,
  type CustomerInput,
  type DeliveryInput,
  type PricingConfig,
  type StockItem,
  type TransactionView,
} from '../../services/apiClient';
import {
  fetchAcceptanceTokens,
  type GatewayAcceptanceTokens,
} from '../../services/paymentGatewayClient';
import { applyStockSnapshot, type LoadStatus } from '../catalog/catalogSlice';

export type CheckoutStep = 'idle' | 'form' | 'summary' | 'processing' | 'result';

/** Non-sensitive card metadata safe to keep in Redux state and show on summary/result screens. */
export interface CardSummary {
  readonly brand: CardBrand;
  readonly lastFour: string;
  readonly installments: number;
}

/**
 * Checkout Redux slice.
 *
 * Security invariant: full card numbers, CVCs, and expiration dates NEVER enter this slice.
 * Only flow progress (step, idempotencyKey, transactionId), non-sensitive customer/delivery
 * drafts, and display summaries live here so step 5.12 can persist/restore checkout safely.
 */
export interface CheckoutState {
  step: CheckoutStep;
  idempotencyKey: string | null;
  transactionId: string | null;
  transaction: TransactionView | null;
  customer: CustomerInput;
  delivery: DeliveryInput;
  cardSummary: CardSummary | null;
  pricing: PricingConfig | null;
  pricingStatus: LoadStatus;
  pricingError: string | null;
  acceptance: GatewayAcceptanceTokens | null;
  acceptanceStatus: LoadStatus;
  acceptanceError: string | null;
  stockByProductId: Record<string, number>;
  stockStatus: LoadStatus;
  stockError: string | null;
  stockAlertMessage: string | null;
  error: string | null;
  errorCode: string | null;
  pollingTimedOut: boolean;
  /** Transient UI flag set when reloading from form/summary so the user knows to re-enter card data. */
  needsCardReentry: boolean;
}

export const emptyCustomer: CustomerInput = {
  email: '',
  fullName: '',
  phone: '',
};

export const emptyDelivery: DeliveryInput = {
  recipientName: '',
  phone: '',
  addressLine: '',
  city: '',
  region: '',
};

export const initialCheckoutState: CheckoutState = {
  step: 'idle',
  idempotencyKey: null,
  transactionId: null,
  transaction: null,
  customer: emptyCustomer,
  delivery: emptyDelivery,
  cardSummary: null,
  pricing: null,
  pricingStatus: 'idle',
  pricingError: null,
  acceptance: null,
  acceptanceStatus: 'idle',
  acceptanceError: null,
  stockByProductId: {},
  stockStatus: 'idle',
  stockError: null,
  stockAlertMessage: null,
  error: null,
  errorCode: null,
  pollingTimedOut: false,
  needsCardReentry: false,
};

/** Revalidates live stock via GET /api/stock and synchronizes both catalog and checkout state. */
export const revalidateStock = createAsyncThunk<
  StockItem[],
  readonly string[],
  { rejectValue: string }
>('checkout/revalidateStock', async (productIds, { dispatch, rejectWithValue }) => {
  try {
    const items = await getStock(productIds);
    dispatch(applyStockSnapshot(items));
    return items;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to check current stock.';
    return rejectWithValue(message);
  }
});

/** Loads checkout base fee, delivery fee, and minimum order amount from GET /api/pricing. */
export const fetchPricing = createAsyncThunk<PricingConfig, void, { rejectValue: string }>(
  'checkout/fetchPricing',
  async (_, { rejectWithValue }) => {
    try {
      return await getPricing();
    } catch (error) {
      const message =
        error instanceof ApiError || error instanceof Error
          ? error.message
          : 'Unable to load checkout fees.';
      return rejectWithValue(message);
    }
  },
);

/** Loads fresh single-use legal acceptance tokens directly from the payment gateway. */
export const fetchGatewayAcceptance = createAsyncThunk<
  GatewayAcceptanceTokens,
  void,
  { rejectValue: string }
>('checkout/fetchGatewayAcceptance', async (_, { rejectWithValue }) => {
  try {
    return await fetchAcceptanceTokens();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to load payment terms.';
    return rejectWithValue(message);
  }
});

export interface ProceedToSummaryPayload {
  readonly customer: CustomerInput;
  readonly delivery: DeliveryInput;
  readonly cardSummary: CardSummary;
  readonly idempotencyKey: string;
}

const checkoutSlice = createSlice({
  name: 'checkout',
  initialState: initialCheckoutState,
  reducers: {
    openCheckoutForm(state) {
      state.step = 'form';
      state.transaction = null;
      state.transactionId = null;
      state.error = null;
      state.errorCode = null;
      state.stockAlertMessage = null;
      state.pollingTimedOut = false;
      state.needsCardReentry = false;
    },
    /** Saves non-sensitive customer and delivery drafts as the user types so a refresh keeps them. */
    updateContactDraft(
      state,
      action: PayloadAction<{
        readonly customer: CustomerInput;
        readonly delivery: DeliveryInput;
      }>,
    ) {
      state.customer = {
        email: action.payload.customer.email,
        fullName: action.payload.customer.fullName,
        phone: action.payload.customer.phone,
      };
      state.delivery = {
        recipientName: action.payload.delivery.recipientName,
        phone: action.payload.delivery.phone,
        addressLine: action.payload.delivery.addressLine,
        city: action.payload.delivery.city,
        region: action.payload.delivery.region,
      };
    },
    closeCheckout(state) {
      state.step = 'idle';
      state.idempotencyKey = null;
      state.acceptance = null;
      state.acceptanceStatus = 'idle';
      state.acceptanceError = null;
      state.error = null;
      state.errorCode = null;
      state.pollingTimedOut = false;
      state.needsCardReentry = false;
    },
    proceedToSummary(state, action: PayloadAction<ProceedToSummaryPayload>) {
      state.customer = action.payload.customer;
      state.delivery = action.payload.delivery;
      state.cardSummary = action.payload.cardSummary;
      state.idempotencyKey = action.payload.idempotencyKey;
      state.step = 'summary';
      state.acceptance = null;
      state.acceptanceStatus = 'idle';
      state.acceptanceError = null;
      state.error = null;
      state.errorCode = null;
      state.pollingTimedOut = false;
      state.needsCardReentry = false;
    },
    returnToCheckoutForm(state) {
      state.step = 'form';
      state.idempotencyKey = null;
      state.transaction = null;
      state.transactionId = null;
      state.error = null;
      state.errorCode = null;
      state.pollingTimedOut = false;
      state.needsCardReentry = false;
    },
    startPaymentProcessing(state) {
      state.step = 'processing';
      state.transaction = null;
      state.transactionId = null;
      state.error = null;
      state.errorCode = null;
      state.pollingTimedOut = false;
      state.needsCardReentry = false;
    },
    setTransaction(state, action: PayloadAction<TransactionView>) {
      state.transaction = {
        ...action.payload,
        items: [...action.payload.items],
      };
      state.transactionId = action.payload.id;
      if (action.payload.status !== 'PENDING') {
        state.step = 'result';
        state.idempotencyKey = null;
        state.pollingTimedOut = false;
      }
    },
    failPayment(state, action: PayloadAction<{ readonly code: string; readonly message: string }>) {
      state.step = 'result';
      state.errorCode = action.payload.code;
      state.error = action.payload.message;
      state.idempotencyKey = null;
      state.pollingTimedOut = false;
    },
    markPollingTimedOut(state) {
      state.step = 'result';
      state.pollingTimedOut = true;
    },
    resumeStatusPolling(state) {
      state.step = 'processing';
      state.pollingTimedOut = false;
      state.error = null;
      state.errorCode = null;
    },
    recordStockLevels(state, action: PayloadAction<readonly StockItem[]>) {
      for (const item of action.payload) {
        if (typeof item.productId === 'string' && Number.isFinite(item.available)) {
          state.stockByProductId[item.productId] = Math.max(0, item.available);
        }
      }
    },
    returnToCartWithStockAlert(state, action: PayloadAction<string>) {
      state.step = 'idle';
      state.idempotencyKey = null;
      state.stockAlertMessage = action.payload;
      state.error = null;
      state.errorCode = null;
      state.pollingTimedOut = false;
      state.needsCardReentry = false;
    },
    clearStockAlert(state) {
      state.stockAlertMessage = null;
    },
    resetCheckout() {
      return initialCheckoutState;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(revalidateStock.pending, (state) => {
        state.stockStatus = 'loading';
        state.stockError = null;
      })
      .addCase(revalidateStock.fulfilled, (state, action) => {
        state.stockStatus = 'succeeded';
        state.stockError = null;
        for (const item of action.payload) {
          if (typeof item.productId === 'string' && Number.isFinite(item.available)) {
            state.stockByProductId[item.productId] = Math.max(0, item.available);
          }
        }
      })
      .addCase(revalidateStock.rejected, (state, action) => {
        state.stockStatus = 'failed';
        state.stockError = action.payload ?? action.error.message ?? 'Unable to check current stock.';
      })
      .addCase(fetchPricing.pending, (state) => {
        state.pricingStatus = 'loading';
        state.pricingError = null;
      })
      .addCase(fetchPricing.fulfilled, (state, action) => {
        state.pricingStatus = 'succeeded';
        state.pricing = action.payload;
        state.pricingError = null;
      })
      .addCase(fetchPricing.rejected, (state, action) => {
        state.pricingStatus = 'failed';
        state.pricingError = action.payload ?? action.error.message ?? 'Unable to load checkout fees.';
      })
      .addCase(fetchGatewayAcceptance.pending, (state) => {
        state.acceptanceStatus = 'loading';
        state.acceptanceError = null;
      })
      .addCase(fetchGatewayAcceptance.fulfilled, (state, action) => {
        state.acceptanceStatus = 'succeeded';
        state.acceptance = action.payload;
        state.acceptanceError = null;
      })
      .addCase(fetchGatewayAcceptance.rejected, (state, action) => {
        state.acceptanceStatus = 'failed';
        state.acceptanceError =
          action.payload ?? action.error.message ?? 'Unable to load payment terms.';
      });
  },
});

export const {
  openCheckoutForm,
  updateContactDraft,
  closeCheckout,
  proceedToSummary,
  returnToCheckoutForm,
  startPaymentProcessing,
  setTransaction,
  failPayment,
  markPollingTimedOut,
  resumeStatusPolling,
  recordStockLevels,
  returnToCartWithStockAlert,
  clearStockAlert,
  resetCheckout,
} = checkoutSlice.actions;

export const checkoutReducer = checkoutSlice.reducer;

type CheckoutSliceState = { readonly checkout: CheckoutState };

export const selectCheckoutStep = (state: CheckoutSliceState): CheckoutStep => state.checkout.step;
export const selectCheckoutIdempotencyKey = (state: CheckoutSliceState): string | null =>
  state.checkout.idempotencyKey;
export const selectCheckoutTransactionId = (state: CheckoutSliceState): string | null =>
  state.checkout.transactionId;
export const selectCheckoutTransaction = (state: CheckoutSliceState): TransactionView | null =>
  state.checkout.transaction;
export const selectCheckoutCustomer = (state: CheckoutSliceState): CustomerInput =>
  state.checkout.customer;
export const selectCheckoutDelivery = (state: CheckoutSliceState): DeliveryInput =>
  state.checkout.delivery;
export const selectCheckoutCardSummary = (state: CheckoutSliceState): CardSummary | null =>
  state.checkout.cardSummary;
export const selectCheckoutPricing = (state: CheckoutSliceState): PricingConfig | null =>
  state.checkout.pricing;
export const selectCheckoutPricingStatus = (state: CheckoutSliceState): LoadStatus =>
  state.checkout.pricingStatus;
export const selectCheckoutPricingError = (state: CheckoutSliceState): string | null =>
  state.checkout.pricingError;
export const selectCheckoutAcceptance = (
  state: CheckoutSliceState,
): GatewayAcceptanceTokens | null => state.checkout.acceptance;
export const selectCheckoutAcceptanceStatus = (state: CheckoutSliceState): LoadStatus =>
  state.checkout.acceptanceStatus;
export const selectCheckoutAcceptanceError = (state: CheckoutSliceState): string | null =>
  state.checkout.acceptanceError;
export const selectStockByProductId = (state: CheckoutSliceState): Record<string, number> =>
  state.checkout.stockByProductId;
export const selectStockStatus = (state: CheckoutSliceState): LoadStatus =>
  state.checkout.stockStatus;
export const selectStockError = (state: CheckoutSliceState): string | null =>
  state.checkout.stockError;
export const selectStockAlertMessage = (state: CheckoutSliceState): string | null =>
  state.checkout.stockAlertMessage;
export const selectCheckoutError = (state: CheckoutSliceState): string | null =>
  state.checkout.error;
export const selectCheckoutErrorCode = (state: CheckoutSliceState): string | null =>
  state.checkout.errorCode;
export const selectCheckoutPollingTimedOut = (state: CheckoutSliceState): boolean =>
  state.checkout.pollingTimedOut;
export const selectCheckoutNeedsCardReentry = (state: CheckoutSliceState): boolean =>
  state.checkout.needsCardReentry;
