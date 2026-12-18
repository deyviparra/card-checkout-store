import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAppDispatch, useAppSelector } from '../../app/hooks';
import { formatCop } from '../../shared/lib/money';
import { Button } from '../../shared/ui/Button';
import { ProductImage } from '../../shared/ui/ProductImage';
import { fetchProducts, selectCatalogStatus } from '../catalog/catalogSlice';
import { CheckoutFlow } from '../checkout/CheckoutFlow';
import {
  clearStockAlert,
  openCheckoutForm,
  returnToCartWithStockAlert,
  revalidateStock,
  selectCheckoutStep,
  selectStockAlertMessage,
  selectStockByProductId,
  selectStockError,
  selectStockStatus,
} from '../checkout/checkoutSlice';
import {
  MAX_QUANTITY_PER_LINE,
  removeItem,
  selectCartItemCount,
  selectCartLinesWithProduct,
  selectCartSubtotalInCents,
  updateItemQuantity,
} from './cartSlice';
import styles from './CartPage.module.css';

/**
 * Shopping cart screen with live stock revalidation (on mount, on tab visibility, and
 * right before starting payment), per-line shortfall warnings, and checkout entry point.
 */
export function CartPage() {
  const dispatch = useAppDispatch();
  const lines = useAppSelector(selectCartLinesWithProduct);
  const itemCount = useAppSelector(selectCartItemCount);
  const subtotalInCents = useAppSelector(selectCartSubtotalInCents);
  const catalogStatus = useAppSelector(selectCatalogStatus);
  const checkoutStep = useAppSelector(selectCheckoutStep);
  const stockByProductId = useAppSelector(selectStockByProductId);
  const stockStatus = useAppSelector(selectStockStatus);
  const stockError = useAppSelector(selectStockError);
  const stockAlertMessage = useAppSelector(selectStockAlertMessage);
  const [isVerifyingBeforePay, setIsVerifyingBeforePay] = useState(false);

  const productIdsKey = lines.map((line) => line.productId).join(',');

  useEffect(() => {
    if (lines.length > 0 && catalogStatus === 'idle') {
      void dispatch(fetchProducts());
    }
  }, [dispatch, lines.length, catalogStatus]);

  // Revalidate stock whenever the cart opens or its set of distinct products changes.
  useEffect(() => {
    if (!productIdsKey) {
      return;
    }
    void dispatch(revalidateStock(productIdsKey.split(',')));
  }, [dispatch, productIdsKey]);

  // Revalidate stock when the user returns to this browser tab while browsing the cart.
  useEffect(() => {
    if (!productIdsKey || checkoutStep !== 'idle') {
      return;
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void dispatch(revalidateStock(productIdsKey.split(',')));
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [dispatch, productIdsKey, checkoutStep]);

  const enrichedLines = lines.map((line) => {
    const liveStock = stockByProductId[line.productId];
    const availableStock = liveStock !== undefined ? liveStock : (line.product?.stock ?? null);
    const isSoldOut = availableStock !== null && availableStock === 0;
    const exceedsStock =
      availableStock !== null && availableStock > 0 && line.quantity > availableStock;
    const maxAllowed =
      availableStock !== null
        ? Math.min(availableStock, MAX_QUANTITY_PER_LINE)
        : MAX_QUANTITY_PER_LINE;

    return {
      ...line,
      availableStock,
      isSoldOut,
      exceedsStock,
      maxAllowed,
    };
  });

  const hasStockIssues = enrichedLines.some((line) => line.isSoldOut || line.exceedsStock);
  const hasUnloadedProducts = enrichedLines.some((line) => line.product === null);

  const handlePayWithCard = async () => {
    const productIds = lines.map((line) => line.productId);
    if (productIds.length === 0) {
      return;
    }

    dispatch(clearStockAlert());
    setIsVerifyingBeforePay(true);
    try {
      const action = await dispatch(revalidateStock(productIds));
      if (!revalidateStock.fulfilled.match(action)) {
        return;
      }

      const latestById = new Map(action.payload.map((item) => [item.productId, item.available]));
      const hasShortfall = lines.some((line) => {
        const available = latestById.get(line.productId) ?? line.product?.stock ?? 0;
        return available < line.quantity;
      });

      if (hasShortfall) {
        dispatch(
          returnToCartWithStockAlert(
            'Stock changed for one or more items. Please adjust your cart before paying.',
          ),
        );
        return;
      }

      dispatch(openCheckoutForm());
    } finally {
      setIsVerifyingBeforePay(false);
    }
  };

  if (lines.length === 0) {
    return (
      <>
        <section className={styles.emptySection} aria-labelledby="cart-heading">
          <div className={styles.emptyIllustration} aria-hidden="true">
            <svg viewBox="0 0 48 48" width="44" height="44" fill="none">
              <path
                d="M12 17h24l2 22H10l2-22Z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <path
                d="M18 17v-3a6 6 0 0 1 12 0v3"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <h1 id="cart-heading" className={styles.title}>
            Your cart
          </h1>
          <p className={styles.emptyMessage}>Your shopping cart is empty.</p>
          <Link to="/" className={styles.browseLink}>
            Browse catalog
          </Link>
        </section>
        <CheckoutFlow />
      </>
    );
  }

  return (
    <section className={styles.page} aria-labelledby="cart-heading">
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Order Bag</p>
          <h1 id="cart-heading" className={styles.title}>
            Your cart
          </h1>
        </div>
        <p className={styles.subtitle}>
          {itemCount} {itemCount === 1 ? 'item' : 'items'}
        </p>
      </header>

      {stockAlertMessage ? (
        <div role="alert" className={styles.alertBanner}>
          <p className={styles.alertText}>{stockAlertMessage}</p>
        </div>
      ) : null}

      {stockError ? (
        <div role="alert" className={styles.warningBanner}>
          <p className={styles.alertText}>Could not verify latest stock: {stockError}</p>
          <Button
            variant="secondary"
            onClick={() => void dispatch(revalidateStock(lines.map((line) => line.productId)))}
          >
            Retry stock check
          </Button>
        </div>
      ) : null}

      <div className={styles.layout}>
        <ul className={styles.list}>
          {enrichedLines.map(
            ({
              productId,
              quantity,
              product,
              lineTotalInCents,
              availableStock,
              isSoldOut,
              exceedsStock,
              maxAllowed,
            }) => {
              const hasIssue = isSoldOut || exceedsStock;

              return (
                <li
                  key={productId}
                  className={
                    hasIssue ? `${styles.lineCard} ${styles.lineCardWarning}` : styles.lineCard
                  }
                >
                  {product ? (
                    <Link to={`/products/${product.id}`} className={styles.thumbLink}>
                      <ProductImage
                        src={product.imageUrl}
                        alt={product.name}
                        width={120}
                        height={90}
                        sizes="120px"
                        className={styles.thumb}
                      />
                    </Link>
                  ) : null}

                  <div className={styles.lineInfo}>
                    <div className={styles.lineTop}>
                      <h2 className={styles.lineName}>
                        <Link to={`/products/${productId}`} className={styles.nameLink}>
                          {product ? product.name : 'Loading product...'}
                        </Link>
                      </h2>
                      <p className={styles.lineTotal}>
                        {product ? formatCop(lineTotalInCents) : '—'}
                      </p>
                    </div>

                    {product ? (
                      <p className={styles.unitPrice}>
                        {formatCop(product.priceInCents)} each
                      </p>
                    ) : null}

                    {isSoldOut ? (
                      <div role="alert" className={styles.lineWarning}>
                        <span>Sold out. Remove this item to continue.</span>
                      </div>
                    ) : exceedsStock && availableStock !== null ? (
                      <div role="alert" className={styles.lineWarning}>
                        <span>
                          Only {availableStock} {availableStock === 1 ? 'unit' : 'units'} left in
                          stock (you have {quantity}).
                        </span>
                        <Button
                          variant="secondary"
                          className={styles.adjustButton}
                          onClick={() =>
                            dispatch(
                              updateItemQuantity({
                                productId,
                                quantity: availableStock,
                                availableStock,
                              }),
                            )
                          }
                        >
                          Adjust to {availableStock}
                        </Button>
                      </div>
                    ) : null}

                    <div className={styles.lineControls}>
                      <div
                        className={styles.stepper}
                        aria-label={`Quantity for ${product?.name ?? productId}`}
                      >
                        <Button
                          variant="secondary"
                          aria-label={`Decrease quantity of ${product?.name ?? productId}`}
                          disabled={quantity <= 1 || isSoldOut}
                          onClick={() =>
                            dispatch(
                              updateItemQuantity({
                                productId,
                                quantity: quantity - 1,
                                availableStock: maxAllowed,
                              }),
                            )
                          }
                          className={styles.stepperButton}
                        >
                          &minus;
                        </Button>
                        <span className={styles.quantityValue}>{quantity}</span>
                        <Button
                          variant="secondary"
                          aria-label={`Increase quantity of ${product?.name ?? productId}`}
                          disabled={quantity >= maxAllowed || isSoldOut}
                          onClick={() =>
                            dispatch(
                              updateItemQuantity({
                                productId,
                                quantity: quantity + 1,
                                availableStock: maxAllowed,
                              }),
                            )
                          }
                          className={styles.stepperButton}
                        >
                          +
                        </Button>
                      </div>

                      <Button variant="ghost" onClick={() => dispatch(removeItem(productId))}>
                        Remove
                      </Button>
                    </div>
                  </div>
                </li>
              );
            },
          )}
        </ul>

        <aside className={styles.summary} aria-label="Order summary">
          <h2 className={styles.summaryTitle}>Summary</h2>
          <dl className={styles.summaryList}>
            <div className={styles.summaryRow}>
              <dt>Items</dt>
              <dd>{itemCount}</dd>
            </div>
            <div className={styles.summaryRowTotal}>
              <dt>Subtotal</dt>
              <dd>{formatCop(subtotalInCents)}</dd>
            </div>
          </dl>
          <p className={styles.summaryNote}>
            Base and delivery fees are calculated at checkout.
          </p>
          {hasStockIssues ? (
            <p className={styles.checkoutBlockedNote}>
              Resolve the highlighted stock warnings before paying.
            </p>
          ) : null}
          <div className={styles.summaryActions}>
            <Button
              fullWidth
              disabled={
                hasStockIssues ||
                hasUnloadedProducts ||
                isVerifyingBeforePay ||
                stockStatus === 'loading'
              }
              onClick={() => void handlePayWithCard()}
            >
              {isVerifyingBeforePay ? 'Checking stock...' : 'Pay with credit card'}
            </Button>
            <Link to="/" className={styles.continueLink}>
              Continue shopping
            </Link>
          </div>
          <p className={styles.trustNote}>
            Accepted: VISA &middot; MasterCard &middot; Direct gateway tokenization
          </p>
        </aside>
      </div>
      <CheckoutFlow />
    </section>
  );
}
