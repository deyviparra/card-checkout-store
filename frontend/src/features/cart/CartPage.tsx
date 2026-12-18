import { useEffect } from 'react';
import { Link } from 'react-router';
import { useAppDispatch, useAppSelector } from '../../app/hooks';
import { formatCop } from '../../shared/lib/money';
import { Button } from '../../shared/ui/Button';
import { fetchProducts, selectCatalogStatus } from '../catalog/catalogSlice';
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
 * Shopping cart screen listing current lines and subtotal.
 * Checkout modal and stock revalidation plug into this screen in subsequent steps.
 */
export function CartPage() {
  const dispatch = useAppDispatch();
  const lines = useAppSelector(selectCartLinesWithProduct);
  const itemCount = useAppSelector(selectCartItemCount);
  const subtotalInCents = useAppSelector(selectCartSubtotalInCents);
  const catalogStatus = useAppSelector(selectCatalogStatus);

  useEffect(() => {
    if (lines.length > 0 && catalogStatus === 'idle') {
      void dispatch(fetchProducts());
    }
  }, [dispatch, lines.length, catalogStatus]);

  if (lines.length === 0) {
    return (
      <section className={styles.emptySection} aria-labelledby="cart-heading">
        <h1 id="cart-heading" className={styles.title}>
          Your cart
        </h1>
        <p className={styles.emptyMessage}>Your shopping cart is empty.</p>
        <Link to="/" className={styles.browseLink}>
          Browse catalog
        </Link>
      </section>
    );
  }

  return (
    <section className={styles.page} aria-labelledby="cart-heading">
      <header className={styles.header}>
        <h1 id="cart-heading" className={styles.title}>
          Your cart
        </h1>
        <p className={styles.subtitle}>
          {itemCount} {itemCount === 1 ? 'item' : 'items'}
        </p>
      </header>

      <div className={styles.layout}>
        <ul className={styles.list}>
          {lines.map(({ productId, quantity, product, lineTotalInCents }) => {
            const maxAllowed = product
              ? Math.min(product.stock, MAX_QUANTITY_PER_LINE)
              : MAX_QUANTITY_PER_LINE;

            return (
              <li key={productId} className={styles.lineCard}>
                {product ? (
                  <Link to={`/products/${product.id}`} className={styles.thumbLink}>
                    <img
                      src={product.imageUrl}
                      alt={product.name}
                      width={120}
                      height={90}
                      loading="lazy"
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

                  <div className={styles.lineControls}>
                    <div className={styles.stepper} aria-label={`Quantity for ${product?.name ?? productId}`}>
                      <Button
                        variant="secondary"
                        aria-label={`Decrease quantity of ${product?.name ?? productId}`}
                        disabled={quantity <= 1}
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
                        disabled={quantity >= maxAllowed}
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

                    <Button
                      variant="ghost"
                      onClick={() => dispatch(removeItem(productId))}
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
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
          <Link to="/" className={styles.continueLink}>
            Continue shopping
          </Link>
        </aside>
      </div>
    </section>
  );
}
