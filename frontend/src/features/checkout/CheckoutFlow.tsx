import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAppDispatch, useAppSelector } from '../../app/hooks';
import {
  ApiError,
  createCustomer,
  createTransaction,
  getTransactionById,
  parseInsufficientStockDetails,
  type CustomerInput,
  type DeliveryInput,
} from '../../services/apiClient';
import { PaymentGatewayError, tokenizeCard } from '../../services/paymentGatewayClient';
import {
  clearCart,
  selectCartLinesWithProduct,
  selectCartSubtotalInCents,
} from '../cart/cartSlice';
import { applyStockSnapshot, fetchProducts, selectCatalogStatus } from '../catalog/catalogSlice';
import { CardDeliveryModal, type CardDeliverySubmitPayload } from './CardDeliveryModal';
import {
  closeCheckout,
  failPayment,
  fetchGatewayAcceptance,
  fetchPricing,
  markPollingTimedOut,
  proceedToSummary,
  recordStockLevels,
  resetCheckout,
  resumeStatusPolling,
  returnToCartWithStockAlert,
  returnToCheckoutForm,
  revalidateStock,
  selectCheckoutAcceptance,
  selectCheckoutAcceptanceError,
  selectCheckoutAcceptanceStatus,
  selectCheckoutCardSummary,
  selectCheckoutCustomer,
  selectCheckoutDelivery,
  selectCheckoutError,
  selectCheckoutIdempotencyKey,
  selectCheckoutNeedsCardReentry,
  selectCheckoutPollingTimedOut,
  selectCheckoutPricing,
  selectCheckoutPricingError,
  selectCheckoutPricingStatus,
  selectCheckoutStep,
  selectCheckoutTransaction,
  selectCheckoutTransactionId,
  setTransaction,
  startPaymentProcessing,
  updateContactDraft,
} from './checkoutSlice';
import { OrderSummaryBackdrop } from './OrderSummaryBackdrop';
import { PaymentStatusBackdrop } from './PaymentStatusBackdrop';
import type { CardDraft, ParsedCardData } from './validation';

const DEFAULT_POLL_INTERVAL_MS = 2000;
const DEFAULT_MAX_POLL_ATTEMPTS = 30;

const EMPTY_CARD_DRAFT: CardDraft = {
  number: '',
  expiry: '',
  cvc: '',
  cardHolder: '',
  installments: 1,
};

interface CheckoutFlowProps {
  /** Overrideable in tests to keep polling assertions fast and deterministic. */
  readonly pollIntervalMs?: number;
  readonly maxPollAttempts?: number;
}

/**
 * Coordinates steps 5.9 -> 5.10 -> 5.11 while keeping sensitive card fields (PAN, CVC,
 * expiry) strictly in transient component state — never in Redux, storage, or backend logs.
 */
export function CheckoutFlow({
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  maxPollAttempts = DEFAULT_MAX_POLL_ATTEMPTS,
}: CheckoutFlowProps) {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();

  const step = useAppSelector(selectCheckoutStep);
  const idempotencyKey = useAppSelector(selectCheckoutIdempotencyKey);
  const transactionId = useAppSelector(selectCheckoutTransactionId);
  const transaction = useAppSelector(selectCheckoutTransaction);
  const customer = useAppSelector(selectCheckoutCustomer);
  const delivery = useAppSelector(selectCheckoutDelivery);
  const cardSummary = useAppSelector(selectCheckoutCardSummary);
  const pricing = useAppSelector(selectCheckoutPricing);
  const pricingStatus = useAppSelector(selectCheckoutPricingStatus);
  const pricingError = useAppSelector(selectCheckoutPricingError);
  const acceptance = useAppSelector(selectCheckoutAcceptance);
  const acceptanceStatus = useAppSelector(selectCheckoutAcceptanceStatus);
  const acceptanceError = useAppSelector(selectCheckoutAcceptanceError);
  const checkoutError = useAppSelector(selectCheckoutError);
  const pollingTimedOut = useAppSelector(selectCheckoutPollingTimedOut);
  const needsCardReentry = useAppSelector(selectCheckoutNeedsCardReentry);
  const catalogStatus = useAppSelector(selectCatalogStatus);

  const lines = useAppSelector(selectCartLinesWithProduct);
  const subtotalInCents = useAppSelector(selectCartSubtotalInCents);

  // Tracks whether we already hold a transaction payload in memory; when resuming after a page
  // reload this is false so polling queries GET /api/transactions/:id immediately instead of waiting.
  const hasTransactionSnapshotRef = useRef(transaction !== null);
  useEffect(() => {
    hasTransactionSnapshotRef.current = transaction !== null;
  }, [transaction]);

  // Sensitive card values stay in memory only and are wiped as soon as tokenization finishes.
  const [cardDraft, setCardDraft] = useState<CardDraft>(EMPTY_CARD_DRAFT);
  const [parsedCard, setParsedCard] = useState<ParsedCardData | null>(null);
  const [isStartingPayment, setIsStartingPayment] = useState(false);

  const clearSensitiveCard = useCallback(() => {
    setCardDraft(EMPTY_CARD_DRAFT);
    setParsedCard(null);
  }, []);

  // Load catalog, fees, and fresh single-use gateway acceptance tokens when the summary opens.
  useEffect(() => {
    if (step !== 'summary') {
      return;
    }
    if (lines.length > 0 && catalogStatus === 'idle') {
      void dispatch(fetchProducts());
    }
    if (pricingStatus === 'idle') {
      void dispatch(fetchPricing());
    }
    if (acceptanceStatus === 'idle') {
      void dispatch(fetchGatewayAcceptance());
    }
  }, [dispatch, step, lines.length, catalogStatus, pricingStatus, acceptanceStatus]);

  // Poll GET /api/transactions/:id until the transaction leaves PENDING or attempts expire.
  useEffect(() => {
    if (step !== 'processing' || !transactionId) {
      return;
    }

    let cancelled = false;
    let activeTimer: ReturnType<typeof setTimeout> | null = null;
    const pollImmediately = !hasTransactionSnapshotRef.current;

    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        activeTimer = setTimeout(resolve, ms);
      });

    const pollTransaction = async () => {
      for (let attempt = 0; attempt < maxPollAttempts; attempt += 1) {
        if (attempt > 0 || !pollImmediately) {
          await wait(pollIntervalMs);
        }
        if (cancelled) {
          return;
        }

        try {
          const latest = await getTransactionById(transactionId);
          if (cancelled) {
            return;
          }
          dispatch(setTransaction(latest));
          if (latest.status === 'APPROVED') {
            // Clear the cart immediately on approval so a refresh on the result screen never keeps paid items.
            dispatch(clearCart());
          }
          if (latest.status !== 'PENDING') {
            return;
          }
        } catch (error) {
          if (cancelled) {
            return;
          }
          if (error instanceof ApiError && error.status === 404) {
            dispatch(failPayment({ code: error.code, message: error.message }));
            return;
          }
          // Transient polling errors do not mean the payment failed; keep polling until timeout.
        }
      }

      if (!cancelled) {
        dispatch(markPollingTimedOut());
      }
    };

    void pollTransaction();

    return () => {
      cancelled = true;
      if (activeTimer !== null) {
        clearTimeout(activeTimer);
      }
    };
  }, [dispatch, step, transactionId, pollIntervalMs, maxPollAttempts]);

  const handleClose = useCallback(() => {
    clearSensitiveCard();
    dispatch(closeCheckout());
  }, [clearSensitiveCard, dispatch]);

  const handleDraftChange = useCallback(
    (draft: { readonly customer: CustomerInput; readonly delivery: DeliveryInput }) => {
      dispatch(updateContactDraft(draft));
    },
    [dispatch],
  );

  const handleFormSubmit = useCallback(
    (payload: CardDeliverySubmitPayload) => {
      setCardDraft(payload.cardDraft);
      setParsedCard(payload.card);

      dispatch(
        proceedToSummary({
          customer: payload.customer,
          delivery: payload.delivery,
          cardSummary: {
            brand: payload.card.brand,
            lastFour: payload.card.lastFour,
            installments: payload.card.installments,
          },
          // Keep an existing Idempotency-Key restored across refreshes until the payment finishes.
          idempotencyKey: idempotencyKey ?? globalThis.crypto.randomUUID(),
        }),
      );
    },
    [dispatch, idempotencyKey],
  );

  const handleBackToForm = useCallback(() => {
    dispatch(returnToCheckoutForm());
  }, [dispatch]);

  const handleTryAnotherCard = useCallback(() => {
    clearSensitiveCard();
    dispatch(returnToCheckoutForm());
  }, [clearSensitiveCard, dispatch]);

  const handleCheckStatusAgain = useCallback(() => {
    dispatch(resumeStatusPolling());
  }, [dispatch]);

  const handleBackToCatalog = useCallback(() => {
    if (transaction?.status === 'APPROVED') {
      dispatch(clearCart());
    }
    clearSensitiveCard();
    dispatch(resetCheckout());
    void dispatch(fetchProducts());
    void navigate('/');
  }, [clearSensitiveCard, dispatch, navigate, transaction?.status]);

  const handleConfirmPay = async () => {
    if (!parsedCard || !acceptance || !idempotencyKey || lines.length === 0) {
      return;
    }

    setIsStartingPayment(true);
    try {
      const productIds = lines.map((line) => line.productId);
      const stockAction = await dispatch(revalidateStock(productIds));
      if (!revalidateStock.fulfilled.match(stockAction)) {
        dispatch(
          failPayment({
            code: 'STOCK_CHECK_FAILED',
            message: 'Unable to verify product availability before payment. Please try again.',
          }),
        );
        return;
      }

      const latestById = new Map(
        stockAction.payload.map((item) => [item.productId, item.available]),
      );
      const hasShortfall = lines.some((line) => {
        const available = latestById.get(line.productId) ?? line.product?.stock ?? 0;
        return available < line.quantity;
      });

      if (hasShortfall) {
        dispatch(
          returnToCartWithStockAlert(
            'Some items in your cart no longer have enough stock. Please review the highlighted items.',
          ),
        );
        return;
      }

      const cardSnapshot = parsedCard;
      dispatch(startPaymentProcessing());

      const tokenized = await tokenizeCard({
        number: cardSnapshot.number,
        cvc: cardSnapshot.cvc,
        expMonth: cardSnapshot.expMonth,
        expYear: cardSnapshot.expYear,
        cardHolder: cardSnapshot.cardHolder,
      });

      // Drop raw PAN and CVC immediately once the gateway returns a card token.
      clearSensitiveCard();

      const savedCustomer = await createCustomer(customer);
      const createdTransaction = await createTransaction(
        {
          customerId: savedCustomer.id,
          items: lines.map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
          })),
          delivery,
          payment: {
            cardToken: tokenized.token,
            installments: cardSnapshot.installments,
            acceptanceToken: acceptance.acceptanceToken,
            personalDataAuthToken: acceptance.personalDataAuthToken,
            card: {
              brand: tokenized.brand,
              lastFour: tokenized.lastFour,
            },
          },
        },
        idempotencyKey,
      );

      dispatch(setTransaction(createdTransaction));
      if (createdTransaction.status === 'APPROVED') {
        dispatch(clearCart());
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === 'INSUFFICIENT_STOCK') {
        const details = parseInsufficientStockDetails(error.details);
        if (details.length > 0) {
          const updates = details.map((detail) => ({
            productId: detail.productId,
            available: detail.available,
          }));
          dispatch(applyStockSnapshot(updates));
          dispatch(recordStockLevels(updates));
        }
        dispatch(
          returnToCartWithStockAlert(
            error.message ||
              'Some items in your cart no longer have enough stock. Please review your cart.',
          ),
        );
        return;
      }

      if (error instanceof PaymentGatewayError || error instanceof ApiError) {
        dispatch(failPayment({ code: error.code, message: error.message }));
        return;
      }

      dispatch(
        failPayment({
          code: 'UNKNOWN_ERROR',
          message: 'An unexpected error occurred while processing your payment.',
        }),
      );
    } finally {
      setIsStartingPayment(false);
    }
  };

  if (step === 'idle') {
    return null;
  }

  if (step === 'form') {
    return (
      <CardDeliveryModal
        initialCard={cardDraft}
        initialCustomer={customer}
        initialDelivery={delivery}
        showCardReentryNotice={needsCardReentry}
        onDraftChange={handleDraftChange}
        onClose={handleClose}
        onSubmit={handleFormSubmit}
      />
    );
  }

  if (step === 'summary' && cardSummary) {
    return (
      <OrderSummaryBackdrop
        lines={lines}
        subtotalInCents={subtotalInCents}
        pricing={pricing}
        pricingStatus={pricingStatus}
        pricingError={pricingError}
        acceptance={acceptance}
        acceptanceStatus={acceptanceStatus}
        acceptanceError={acceptanceError}
        cardSummary={cardSummary}
        customer={customer}
        delivery={delivery}
        isSubmitting={isStartingPayment}
        onRetryPricing={() => void dispatch(fetchPricing())}
        onRetryAcceptance={() => void dispatch(fetchGatewayAcceptance())}
        onBack={handleBackToForm}
        onClose={handleClose}
        onConfirmPay={() => void handleConfirmPay()}
      />
    );
  }

  if (step === 'processing' || step === 'result') {
    return (
      <PaymentStatusBackdrop
        step={step}
        transaction={transaction}
        error={checkoutError}
        pollingTimedOut={pollingTimedOut}
        onCheckStatusAgain={handleCheckStatusAgain}
        onTryAnotherCard={handleTryAnotherCard}
        onBackToCatalog={handleBackToCatalog}
      />
    );
  }

  return null;
}
