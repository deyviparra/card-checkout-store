import { useRef, useState, type FormEvent } from 'react';
import type { CustomerInput, DeliveryInput } from '../../services/apiClient';
import { useDialogFocusTrap } from '../../shared/lib/useDialogFocusTrap';
import { Button } from '../../shared/ui/Button';
import { CardBrandIcon } from './CardBrandIcon';
import {
  detectCardBrand,
  formatCardNumber,
  formatExpiry,
  stripNonDigits,
  validateCheckoutForm,
  type CardDraft,
  type CheckoutFormErrors,
  type ParsedCardData,
} from './validation';
import styles from './CardDeliveryModal.module.css';

export interface CardDeliverySubmitPayload {
  readonly card: ParsedCardData;
  readonly cardDraft: CardDraft;
  readonly customer: CustomerInput;
  readonly delivery: DeliveryInput;
}

interface CardDeliveryModalProps {
  readonly initialCard: CardDraft;
  readonly initialCustomer: CustomerInput;
  readonly initialDelivery: DeliveryInput;
  readonly showCardReentryNotice?: boolean;
  readonly onDraftChange?: (draft: {
    readonly customer: CustomerInput;
    readonly delivery: DeliveryInput;
  }) => void;
  readonly onClose: () => void;
  readonly onSubmit: (payload: CardDeliverySubmitPayload) => void;
}

const INSTALLMENT_OPTIONS = [1, 2, 3, 6, 12, 24, 36] as const;

/**
 * Step 5.9 modal collecting payment card details (kept strictly in local state),
 * customer contact fields, and delivery address with accessible validation and focus trapping.
 */
export function CardDeliveryModal({
  initialCard,
  initialCustomer,
  initialDelivery,
  showCardReentryNotice = false,
  onDraftChange,
  onClose,
  onSubmit,
}: CardDeliveryModalProps) {
  const [card, setCard] = useState<CardDraft>(initialCard);
  const [customer, setCustomer] = useState<CustomerInput>(initialCustomer);
  const [delivery, setDelivery] = useState<DeliveryInput>(initialDelivery);
  const [errors, setErrors] = useState<CheckoutFormErrors>({});
  const draftRef = useRef({ customer: initialCustomer, delivery: initialDelivery });
  const dialogRef = useRef<HTMLDivElement>(null);

  useDialogFocusTrap(dialogRef, { onEscape: onClose });

  const updateCustomerField = (patch: Partial<CustomerInput>) => {
    const nextCustomer: CustomerInput = { ...draftRef.current.customer, ...patch };
    draftRef.current = { ...draftRef.current, customer: nextCustomer };
    setCustomer(nextCustomer);
    onDraftChange?.(draftRef.current);
  };

  const updateDeliveryField = (patch: Partial<DeliveryInput>) => {
    const nextDelivery: DeliveryInput = { ...draftRef.current.delivery, ...patch };
    draftRef.current = { ...draftRef.current, delivery: nextDelivery };
    setDelivery(nextDelivery);
    onDraftChange?.(draftRef.current);
  };

  const detectedBrand = detectCardBrand(card.number);

  const clearFieldError = (field: keyof CheckoutFormErrors) => {
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleCopyCustomerToDelivery = () => {
    updateDeliveryField({
      recipientName: customer.fullName,
      phone: customer.phone,
    });
    clearFieldError('deliveryRecipientName');
    clearFieldError('deliveryPhone');
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = validateCheckoutForm(card, customer, delivery);
    if (!result.parsedCard) {
      setErrors(result.errors);
      return;
    }

    setErrors({});
    onSubmit({
      card: result.parsedCard,
      cardDraft: card,
      customer: result.normalizedCustomer,
      delivery: result.normalizedDelivery,
    });
  };

  return (
    <div className={styles.overlay} role="presentation">
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="checkout-form-title"
        tabIndex={-1}
      >
        <div className={styles.handleBar} aria-hidden="true" />

        <ol className={styles.steps} aria-label="Checkout progress">
          <li className={styles.stepActive} aria-current="step">
            <span className={styles.stepNum}>1</span>
            <span>Details</span>
          </li>
          <li className={styles.stepItem}>
            <span className={styles.stepNum}>2</span>
            <span>Summary</span>
          </li>
          <li className={styles.stepItem}>
            <span className={styles.stepNum}>3</span>
            <span>Status</span>
          </li>
        </ol>

        <header className={styles.header}>
          <div>
            <h2 id="checkout-form-title" className={styles.title}>
              Card &amp; delivery details
            </h2>
            <p className={styles.subtitle}>
              Your card is tokenized directly with the payment gateway and never stored here.
            </p>
          </div>
          <Button
            variant="ghost"
            aria-label="Close checkout form"
            onClick={onClose}
            className={styles.closeButton}
          >
            &times;
          </Button>
        </header>

        <form className={styles.form} onSubmit={handleSubmit} noValidate>
          {showCardReentryNotice ? (
            <p role="status" className={styles.reentryNotice}>
              Your contact and delivery details were restored. For your security, please enter your
              card details again.
            </p>
          ) : null}

          <fieldset className={styles.fieldset}>
            <legend className="sr-only">Credit or debit card</legend>
            <div className={styles.legendRow}>
              <h3 className={styles.sectionHeading} aria-hidden="true">
                Credit or debit card
              </h3>
            </div>

            <div className={styles.field}>
              <label htmlFor="card-number" className={styles.label}>
                Card number
              </label>
              <div className={styles.cardNumberRow}>
                <input
                  id="card-number"
                  name="cardNumber"
                  type="text"
                  inputMode="numeric"
                  autoComplete="cc-number"
                  placeholder="4242 4242 4242 4242"
                  value={card.number}
                  onChange={(event) => {
                    setCard((prev) => ({ ...prev, number: formatCardNumber(event.target.value) }));
                    clearFieldError('cardNumber');
                  }}
                  aria-invalid={Boolean(errors.cardNumber)}
                  aria-describedby={errors.cardNumber ? 'card-number-error' : undefined}
                  className={`${styles.input} ${styles.monoInput}`}
                />
                <CardBrandIcon brand={detectedBrand} />
              </div>
              {errors.cardNumber ? (
                <p id="card-number-error" role="alert" className={styles.errorText}>
                  {errors.cardNumber}
                </p>
              ) : null}
            </div>

            <div className={styles.twoColumns}>
              <div className={styles.field}>
                <label htmlFor="card-expiry" className={styles.label}>
                  Expiration (MM/YY)
                </label>
                <input
                  id="card-expiry"
                  name="cardExpiry"
                  type="text"
                  inputMode="numeric"
                  autoComplete="cc-exp"
                  placeholder="08/29"
                  maxLength={5}
                  value={card.expiry}
                  onChange={(event) => {
                    setCard((prev) => ({ ...prev, expiry: formatExpiry(event.target.value) }));
                    clearFieldError('cardExpiry');
                  }}
                  aria-invalid={Boolean(errors.cardExpiry)}
                  aria-describedby={errors.cardExpiry ? 'card-expiry-error' : undefined}
                  className={`${styles.input} ${styles.monoInput}`}
                />
                {errors.cardExpiry ? (
                  <p id="card-expiry-error" role="alert" className={styles.errorText}>
                    {errors.cardExpiry}
                  </p>
                ) : null}
              </div>

              <div className={styles.field}>
                <label htmlFor="card-cvc" className={styles.label}>
                  Security code (CVC)
                </label>
                <input
                  id="card-cvc"
                  name="cardCvc"
                  type="password"
                  inputMode="numeric"
                  autoComplete="cc-csc"
                  placeholder="123"
                  maxLength={4}
                  value={card.cvc}
                  onChange={(event) => {
                    setCard((prev) => ({
                      ...prev,
                      cvc: stripNonDigits(event.target.value).slice(0, 4),
                    }));
                    clearFieldError('cardCvc');
                  }}
                  aria-invalid={Boolean(errors.cardCvc)}
                  aria-describedby={errors.cardCvc ? 'card-cvc-error' : undefined}
                  className={`${styles.input} ${styles.monoInput}`}
                />
                {errors.cardCvc ? (
                  <p id="card-cvc-error" role="alert" className={styles.errorText}>
                    {errors.cardCvc}
                  </p>
                ) : null}
              </div>
            </div>

            <div className={styles.twoColumns}>
              <div className={styles.field}>
                <label htmlFor="card-holder" className={styles.label}>
                  Cardholder name
                </label>
                <input
                  id="card-holder"
                  name="cardHolder"
                  type="text"
                  autoComplete="cc-name"
                  placeholder="Ada Lovelace"
                  value={card.cardHolder}
                  onChange={(event) => {
                    setCard((prev) => ({ ...prev, cardHolder: event.target.value }));
                    clearFieldError('cardHolder');
                  }}
                  aria-invalid={Boolean(errors.cardHolder)}
                  aria-describedby={errors.cardHolder ? 'card-holder-error' : undefined}
                  className={styles.input}
                />
                {errors.cardHolder ? (
                  <p id="card-holder-error" role="alert" className={styles.errorText}>
                    {errors.cardHolder}
                  </p>
                ) : null}
              </div>

              <div className={styles.field}>
                <label htmlFor="card-installments" className={styles.label}>
                  Installments
                </label>
                <select
                  id="card-installments"
                  name="installments"
                  value={card.installments}
                  onChange={(event) => {
                    setCard((prev) => ({ ...prev, installments: Number(event.target.value) }));
                    clearFieldError('installments');
                  }}
                  className={styles.input}
                >
                  {INSTALLMENT_OPTIONS.map((count) => (
                    <option key={count} value={count}>
                      {count === 1 ? '1 installment' : `${count} installments`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </fieldset>

          <fieldset className={styles.fieldset}>
            <legend className="sr-only">Customer information</legend>
            <div className={styles.legendRow}>
              <h3 className={styles.sectionHeading} aria-hidden="true">
                Customer information
              </h3>
            </div>

            <div className={styles.field}>
              <label htmlFor="customer-email" className={styles.label}>
                Email address
              </label>
              <input
                id="customer-email"
                name="customerEmail"
                type="email"
                autoComplete="email"
                placeholder="ada@example.com"
                value={customer.email}
                onChange={(event) => {
                  updateCustomerField({ email: event.target.value });
                  clearFieldError('customerEmail');
                }}
                aria-invalid={Boolean(errors.customerEmail)}
                aria-describedby={errors.customerEmail ? 'customer-email-error' : undefined}
                className={styles.input}
              />
              {errors.customerEmail ? (
                <p id="customer-email-error" role="alert" className={styles.errorText}>
                  {errors.customerEmail}
                </p>
              ) : null}
            </div>

            <div className={styles.twoColumns}>
              <div className={styles.field}>
                <label htmlFor="customer-full-name" className={styles.label}>
                  Full name
                </label>
                <input
                  id="customer-full-name"
                  name="customerFullName"
                  type="text"
                  autoComplete="name"
                  placeholder="Ada Lovelace"
                  value={customer.fullName}
                  onChange={(event) => {
                    updateCustomerField({ fullName: event.target.value });
                    clearFieldError('customerFullName');
                  }}
                  aria-invalid={Boolean(errors.customerFullName)}
                  aria-describedby={
                    errors.customerFullName ? 'customer-full-name-error' : undefined
                  }
                  className={styles.input}
                />
                {errors.customerFullName ? (
                  <p id="customer-full-name-error" role="alert" className={styles.errorText}>
                    {errors.customerFullName}
                  </p>
                ) : null}
              </div>

              <div className={styles.field}>
                <label htmlFor="customer-phone" className={styles.label}>
                  Mobile phone
                </label>
                <input
                  id="customer-phone"
                  name="customerPhone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="3001234567"
                  value={customer.phone}
                  onChange={(event) => {
                    updateCustomerField({
                      phone: stripNonDigits(event.target.value).slice(0, 10),
                    });
                    clearFieldError('customerPhone');
                  }}
                  aria-invalid={Boolean(errors.customerPhone)}
                  aria-describedby={errors.customerPhone ? 'customer-phone-error' : undefined}
                  className={styles.input}
                />
                {errors.customerPhone ? (
                  <p id="customer-phone-error" role="alert" className={styles.errorText}>
                    {errors.customerPhone}
                  </p>
                ) : null}
              </div>
            </div>
          </fieldset>

          <fieldset className={styles.fieldset}>
            <legend className="sr-only">Delivery address</legend>
            <div className={styles.legendRow}>
              <h3 className={styles.sectionHeading} aria-hidden="true">
                Delivery address
              </h3>
              <Button
                variant="ghost"
                className={styles.copyButton}
                onClick={handleCopyCustomerToDelivery}
              >
                Use customer contact
              </Button>
            </div>

            <div className={styles.twoColumns}>
              <div className={styles.field}>
                <label htmlFor="delivery-recipient-name" className={styles.label}>
                  Recipient name
                </label>
                <input
                  id="delivery-recipient-name"
                  name="deliveryRecipientName"
                  type="text"
                  autoComplete="shipping name"
                  placeholder="Ada Lovelace"
                  value={delivery.recipientName}
                  onChange={(event) => {
                    updateDeliveryField({ recipientName: event.target.value });
                    clearFieldError('deliveryRecipientName');
                  }}
                  aria-invalid={Boolean(errors.deliveryRecipientName)}
                  aria-describedby={
                    errors.deliveryRecipientName ? 'delivery-recipient-name-error' : undefined
                  }
                  className={styles.input}
                />
                {errors.deliveryRecipientName ? (
                  <p id="delivery-recipient-name-error" role="alert" className={styles.errorText}>
                    {errors.deliveryRecipientName}
                  </p>
                ) : null}
              </div>

              <div className={styles.field}>
                <label htmlFor="delivery-phone" className={styles.label}>
                  Delivery phone
                </label>
                <input
                  id="delivery-phone"
                  name="deliveryPhone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="shipping tel"
                  placeholder="3001234567"
                  value={delivery.phone}
                  onChange={(event) => {
                    updateDeliveryField({
                      phone: stripNonDigits(event.target.value).slice(0, 10),
                    });
                    clearFieldError('deliveryPhone');
                  }}
                  aria-invalid={Boolean(errors.deliveryPhone)}
                  aria-describedby={errors.deliveryPhone ? 'delivery-phone-error' : undefined}
                  className={styles.input}
                />
                {errors.deliveryPhone ? (
                  <p id="delivery-phone-error" role="alert" className={styles.errorText}>
                    {errors.deliveryPhone}
                  </p>
                ) : null}
              </div>
            </div>

            <div className={styles.field}>
              <label htmlFor="delivery-address-line" className={styles.label}>
                Street address
              </label>
              <input
                id="delivery-address-line"
                name="deliveryAddressLine"
                type="text"
                autoComplete="shipping street-address"
                placeholder="Carrera 7 # 71-21 Apt 402"
                value={delivery.addressLine}
                onChange={(event) => {
                  updateDeliveryField({ addressLine: event.target.value });
                  clearFieldError('deliveryAddressLine');
                }}
                aria-invalid={Boolean(errors.deliveryAddressLine)}
                aria-describedby={
                  errors.deliveryAddressLine ? 'delivery-address-line-error' : undefined
                }
                className={styles.input}
              />
              {errors.deliveryAddressLine ? (
                <p id="delivery-address-line-error" role="alert" className={styles.errorText}>
                  {errors.deliveryAddressLine}
                </p>
              ) : null}
            </div>

            <div className={styles.twoColumns}>
              <div className={styles.field}>
                <label htmlFor="delivery-city" className={styles.label}>
                  City
                </label>
                <input
                  id="delivery-city"
                  name="deliveryCity"
                  type="text"
                  autoComplete="shipping address-level2"
                  placeholder="Bogotá"
                  value={delivery.city}
                  onChange={(event) => {
                    updateDeliveryField({ city: event.target.value });
                    clearFieldError('deliveryCity');
                  }}
                  aria-invalid={Boolean(errors.deliveryCity)}
                  aria-describedby={errors.deliveryCity ? 'delivery-city-error' : undefined}
                  className={styles.input}
                />
                {errors.deliveryCity ? (
                  <p id="delivery-city-error" role="alert" className={styles.errorText}>
                    {errors.deliveryCity}
                  </p>
                ) : null}
              </div>

              <div className={styles.field}>
                <label htmlFor="delivery-region" className={styles.label}>
                  Department / Region
                </label>
                <input
                  id="delivery-region"
                  name="deliveryRegion"
                  type="text"
                  autoComplete="shipping address-level1"
                  placeholder="Cundinamarca"
                  value={delivery.region}
                  onChange={(event) => {
                    updateDeliveryField({ region: event.target.value });
                    clearFieldError('deliveryRegion');
                  }}
                  aria-invalid={Boolean(errors.deliveryRegion)}
                  aria-describedby={errors.deliveryRegion ? 'delivery-region-error' : undefined}
                  className={styles.input}
                />
                {errors.deliveryRegion ? (
                  <p id="delivery-region-error" role="alert" className={styles.errorText}>
                    {errors.deliveryRegion}
                  </p>
                ) : null}
              </div>
            </div>
          </fieldset>

          <footer className={styles.footer}>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Continue to summary</Button>
          </footer>
        </form>
      </div>
    </div>
  );
}
