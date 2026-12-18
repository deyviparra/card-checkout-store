import { useRef, useState } from 'react';
import type { CustomerInput, DeliveryInput, PricingConfig } from '../../services/apiClient';
import type { GatewayAcceptanceTokens } from '../../services/paymentGatewayClient';
import { formatCop, type Cents } from '../../shared/lib/money';
import { useDialogFocusTrap } from '../../shared/lib/useDialogFocusTrap';
import { Button } from '../../shared/ui/Button';
import type { EnrichedCartLine } from '../cart/cartSlice';
import type { LoadStatus } from '../catalog/catalogSlice';
import { CardBrandIcon } from './CardBrandIcon';
import type { CardSummary } from './checkoutSlice';
import styles from './OrderSummaryBackdrop.module.css';

interface OrderSummaryBackdropProps {
  readonly lines: readonly EnrichedCartLine[];
  readonly subtotalInCents: Cents;
  readonly pricing: PricingConfig | null;
  readonly pricingStatus: LoadStatus;
  readonly pricingError: string | null;
  readonly acceptance: GatewayAcceptanceTokens | null;
  readonly acceptanceStatus: LoadStatus;
  readonly acceptanceError: string | null;
  readonly cardSummary: CardSummary;
  readonly customer: CustomerInput;
  readonly delivery: DeliveryInput;
  readonly isSubmitting: boolean;
  readonly onRetryPricing: () => void;
  readonly onRetryAcceptance: () => void;
  readonly onBack: () => void;
  readonly onClose: () => void;
  readonly onConfirmPay: () => void;
}

/**
 * Step 5.10 Material-style backdrop showing line items, fees from GET /api/pricing,
 * total, gateway legal permalinks acceptance checkbox, and the final "Pay" action.
 */
export function OrderSummaryBackdrop({
  lines,
  subtotalInCents,
  pricing,
  pricingStatus,
  pricingError,
  acceptance,
  acceptanceStatus,
  acceptanceError,
  cardSummary,
  customer,
  delivery,
  isSubmitting,
  onRetryPricing,
  onRetryAcceptance,
  onBack,
  onClose,
  onConfirmPay,
}: OrderSummaryBackdropProps) {
  const [termsAccepted, setTermsAccepted] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);

  useDialogFocusTrap(sheetRef, {
    onEscape: isSubmitting ? undefined : onClose,
  });

  const baseFeeInCents = pricing?.baseFeeInCents ?? 0;
  const deliveryFeeInCents = pricing?.deliveryFeeInCents ?? 0;
  const totalInCents = subtotalInCents + baseFeeInCents + deliveryFeeInCents;
  const isBelowMinimum = pricing !== null && totalInCents < pricing.minimumTotalInCents;

  const canPay =
    pricing !== null &&
    acceptance !== null &&
    termsAccepted &&
    !isBelowMinimum &&
    !isSubmitting;

  return (
    <div className={styles.backdrop} role="presentation">
      <div
        ref={sheetRef}
        className={styles.container}
        role="dialog"
        aria-modal="true"
        aria-labelledby="checkout-summary-title"
        tabIndex={-1}
      >
        <div className={styles.backLayer}>
          <div className={styles.backLayerTop}>
            <ol className={styles.steps} aria-label="Checkout progress">
              <li className={styles.stepDone}>
                <span className={styles.stepNum}>1</span>
                <span>Details</span>
              </li>
              <li className={styles.stepActive} aria-current="step">
                <span className={styles.stepNum}>2</span>
                <span>Summary</span>
              </li>
              <li className={styles.stepItem}>
                <span className={styles.stepNum}>3</span>
                <span>Status</span>
              </li>
            </ol>
            <Button
              variant="ghost"
              aria-label="Close order summary"
              disabled={isSubmitting}
              onClick={onClose}
              className={styles.closeButton}
            >
              &times;
            </Button>
          </div>
          <div className={styles.backLayerHeader}>
            <h2 id="checkout-summary-title" className={styles.title}>
              Confirm your order
            </h2>
            <p className={styles.subtitle}>
              Review the total, delivery address, and payment terms before paying.
            </p>
          </div>
        </div>

        <div className={styles.frontSheet}>
          <div className={styles.handleBar} aria-hidden="true" />

          <div className={styles.body}>
            <section aria-label="Items in order" className={styles.section}>
              <h3 className={styles.sectionTitle}>Order items</h3>
              <ul className={styles.itemList}>
                {lines.map((line) => (
                  <li key={line.productId} className={styles.itemRow}>
                    <div>
                      <p className={styles.itemName}>{line.product?.name ?? line.productId}</p>
                      <p className={styles.itemMeta}>
                        Qty {line.quantity}
                        {line.product ? ` × ${formatCop(line.product.priceInCents)}` : ''}
                      </p>
                    </div>
                    <p className={styles.itemPrice}>{formatCop(line.lineTotalInCents)}</p>
                  </li>
                ))}
              </ul>
            </section>

            <section aria-label="Totals breakdown" className={styles.section}>
              <h3 className={styles.sectionTitle}>Payment breakdown</h3>
              {pricingStatus === 'loading' ? (
                <p role="status" className={styles.loadingText}>
                  Loading fees...
                </p>
              ) : pricingStatus === 'failed' ? (
                <div role="alert" className={styles.errorBox}>
                  <p className={styles.errorText}>
                    {pricingError ?? 'Could not load checkout fees.'}
                  </p>
                  <Button variant="secondary" onClick={onRetryPricing}>
                    Retry fees
                  </Button>
                </div>
              ) : (
                <dl className={styles.totalsList}>
                  <div className={styles.totalRow}>
                    <dt>Subtotal</dt>
                    <dd>{formatCop(subtotalInCents)}</dd>
                  </div>
                  <div className={styles.totalRow}>
                    <dt>Base fee</dt>
                    <dd>{pricing ? formatCop(baseFeeInCents) : '—'}</dd>
                  </div>
                  <div className={styles.totalRow}>
                    <dt>Delivery fee</dt>
                    <dd>{pricing ? formatCop(deliveryFeeInCents) : '—'}</dd>
                  </div>
                  <div className={styles.grandTotalRow}>
                    <dt>Total</dt>
                    <dd>{pricing ? formatCop(totalInCents) : '—'}</dd>
                  </div>
                </dl>
              )}

              {isBelowMinimum && pricing ? (
                <p role="alert" className={styles.warningText}>
                  The minimum total for card payments is {formatCop(pricing.minimumTotalInCents)}.
                  Please add more items before paying.
                </p>
              ) : null}
            </section>

            <section aria-label="Card and delivery summary" className={styles.metaGrid}>
              <div className={styles.metaCard}>
                <h3 className={styles.sectionTitle}>Payment card</h3>
                <div className={styles.cardBadgeRow}>
                  <CardBrandIcon brand={cardSummary.brand} />
                  <div>
                    <p className={styles.metaPrimary}>
                      {cardSummary.brand} ending in {cardSummary.lastFour}
                    </p>
                    <p className={styles.metaSecondary}>
                      {cardSummary.installments === 1
                        ? '1 installment'
                        : `${cardSummary.installments} installments`}
                    </p>
                  </div>
                </div>
              </div>

              <div className={styles.metaCard}>
                <h3 className={styles.sectionTitle}>Delivery</h3>
                <p className={styles.metaPrimary}>{delivery.recipientName}</p>
                <p className={styles.metaSecondary}>
                  {delivery.addressLine}, {delivery.city}, {delivery.region}
                </p>
                <p className={styles.metaSecondary}>
                  {delivery.phone} &middot; {customer.email}
                </p>
              </div>
            </section>

            <section aria-label="Payment gateway terms" className={styles.termsBox}>
              {acceptanceStatus === 'loading' ? (
                <p role="status" className={styles.loadingText}>
                  Loading payment gateway terms...
                </p>
              ) : acceptanceStatus === 'failed' ? (
                <div role="alert" className={styles.errorBox}>
                  <p className={styles.errorText}>
                    {acceptanceError ?? 'Could not load payment gateway terms.'}
                  </p>
                  <Button variant="secondary" onClick={onRetryAcceptance}>
                    Retry terms
                  </Button>
                </div>
              ) : acceptance ? (
                <label htmlFor="accept-gateway-terms" className={styles.checkboxLabel}>
                  <input
                    id="accept-gateway-terms"
                    type="checkbox"
                    checked={termsAccepted}
                    disabled={isSubmitting}
                    onChange={(event) => setTermsAccepted(event.target.checked)}
                    className={styles.checkbox}
                  />
                  <span>
                    I accept the payment gateway{' '}
                    <a
                      href={acceptance.acceptancePermalink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.permalink}
                    >
                      terms and conditions
                    </a>{' '}
                    and{' '}
                    <a
                      href={acceptance.personalDataAuthPermalink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.permalink}
                    >
                      personal data authorization
                    </a>
                    .
                  </span>
                </label>
              ) : null}
            </section>
          </div>

          <footer className={styles.footer}>
            <Button variant="secondary" disabled={isSubmitting} onClick={onBack}>
              Edit details
            </Button>
            <Button disabled={!canPay} onClick={onConfirmPay}>
              {isSubmitting ? 'Starting payment...' : 'Pay'}
            </Button>
          </footer>
        </div>
      </div>
    </div>
  );
}
