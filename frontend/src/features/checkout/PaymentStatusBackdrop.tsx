import { useRef } from 'react';
import type { TransactionView } from '../../services/apiClient';
import { formatCop } from '../../shared/lib/money';
import { useDialogFocusTrap } from '../../shared/lib/useDialogFocusTrap';
import { Button } from '../../shared/ui/Button';
import type { CheckoutStep } from './checkoutSlice';
import styles from './PaymentStatusBackdrop.module.css';

interface PaymentStatusBackdropProps {
  readonly step: Extract<CheckoutStep, 'processing' | 'result'>;
  readonly transaction: TransactionView | null;
  readonly error: string | null;
  readonly pollingTimedOut: boolean;
  readonly onCheckStatusAgain: () => void;
  readonly onTryAnotherCard: () => void;
  readonly onBackToCatalog: () => void;
}

/**
 * Step 5.11 processing & final status backdrop.
 * Renders live aria-live feedback while PENDING, then approved / declined / voided / error /
 * pending-timeout outcomes with clear next actions.
 */
export function PaymentStatusBackdrop({
  step,
  transaction,
  error,
  pollingTimedOut,
  onCheckStatusAgain,
  onTryAnotherCard,
  onBackToCatalog,
}: PaymentStatusBackdropProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  useDialogFocusTrap(sheetRef);

  if (step === 'processing') {
    return (
      <div className={styles.backdrop} role="presentation">
        <div
          ref={sheetRef}
          className={styles.sheet}
          role="dialog"
          aria-modal="true"
          aria-labelledby="payment-status-title"
          tabIndex={-1}
        >
          <div role="status" aria-live="polite" className={styles.processingBox}>
            <span className={styles.spinner} aria-hidden="true" />
            <p className={styles.statusKicker}>Step 3 of 3 &middot; Confirming</p>
            <h2 id="payment-status-title" className={styles.title}>
              Processing your payment
            </h2>
            <p className={styles.message}>
              Please wait while we confirm your transaction with the payment gateway.
            </p>
            {transaction ? (
              <p className={styles.reference}>Reference: {transaction.reference}</p>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  const status = transaction?.status;
  const isApproved = status === 'APPROVED';
  const isDeclined = status === 'DECLINED';
  const isVoided = status === 'VOIDED';
  const isPendingTimeout = pollingTimedOut && (status === 'PENDING' || status === undefined);

  let badgeClass = styles.badgeError;
  let badgeVariant: 'success' | 'error' | 'warning' = 'error';
  let heading = 'Payment error';
  let description =
    transaction?.statusMessage ??
    error ??
    'We could not complete your payment. Please try again.';

  if (isApproved) {
    badgeClass = styles.badgeSuccess;
    badgeVariant = 'success';
    heading = 'Payment approved';
    description = 'Thank you for your purchase. Your order is confirmed for delivery.';
  } else if (isDeclined) {
    badgeClass = styles.badgeError;
    badgeVariant = 'error';
    heading = 'Payment declined';
    description =
      transaction?.statusMessage ??
      'Your card was declined. You can try again with a different card.';
  } else if (isVoided) {
    badgeClass = styles.badgeWarning;
    badgeVariant = 'warning';
    heading = 'Payment voided';
    description = transaction?.statusMessage ?? 'This transaction was voided.';
  } else if (isPendingTimeout) {
    badgeClass = styles.badgeWarning;
    badgeVariant = 'warning';
    heading = 'Payment still processing';
    description =
      'Confirmation is taking longer than usual. You can check the status again or return to the catalog.';
  }

  return (
    <div className={styles.backdrop} role="presentation">
      <div
        ref={sheetRef}
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-status-title"
        tabIndex={-1}
      >
        <div role="status" aria-live="polite" className={styles.resultHeader}>
          <span className={`${styles.badge} ${badgeClass}`} aria-hidden="true">
            {badgeVariant === 'success' ? (
              <svg viewBox="0 0 24 24" width="24" height="24" fill="none">
                <path
                  d="M5.5 12.5 10 17l8.5-9.5"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : badgeVariant === 'warning' ? (
              <svg viewBox="0 0 24 24" width="24" height="24" fill="none">
                <path
                  d="M12 7v6m0 4h.01"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="24" height="24" fill="none">
                <path
                  d="M7 7l10 10M17 7 7 17"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </svg>
            )}
          </span>
          <h2 id="payment-status-title" className={styles.title}>
            {heading}
          </h2>
          <p className={styles.message}>{description}</p>
        </div>

        {transaction ? (
          <dl className={styles.details}>
            <div className={styles.detailRow}>
              <dt>Reference</dt>
              <dd className={styles.monoValue}>{transaction.reference}</dd>
            </div>
            <div className={styles.detailRow}>
              <dt>Total</dt>
              <dd className={styles.totalValue}>{formatCop(transaction.totalInCents)}</dd>
            </div>
            <div className={styles.detailRow}>
              <dt>Card</dt>
              <dd className={styles.monoValue}>
                {transaction.card.brand} &bull;&bull;&bull;&bull; {transaction.card.lastFour}
              </dd>
            </div>
            {isApproved ? (
              <div className={styles.detailRow}>
                <dt>Delivery to</dt>
                <dd>
                  {transaction.delivery.recipientName}, {transaction.delivery.addressLine},{' '}
                  {transaction.delivery.city}, {transaction.delivery.region}
                </dd>
              </div>
            ) : null}
          </dl>
        ) : null}

        <footer className={styles.footer}>
          {isPendingTimeout ? (
            <Button onClick={onCheckStatusAgain}>Check status again</Button>
          ) : null}
          {!isApproved && !isPendingTimeout ? (
            <Button onClick={onTryAnotherCard}>Try another card</Button>
          ) : null}
          <Button variant={isApproved ? 'primary' : 'secondary'} onClick={onBackToCatalog}>
            Back to catalog
          </Button>
        </footer>
      </div>
    </div>
  );
}
