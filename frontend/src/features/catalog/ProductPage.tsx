import { useEffect, useState, type ChangeEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useAppDispatch, useAppSelector } from '../../app/hooks';
import { formatCop } from '../../shared/lib/money';
import { Button } from '../../shared/ui/Button';
import { ProductImage } from '../../shared/ui/ProductImage';
import {
  addItem,
  MAX_QUANTITY_PER_LINE,
  selectCartQuantityByProductId,
} from '../cart/cartSlice';
import {
  fetchProductById,
  selectDetailError,
  selectDetailErrorCode,
  selectDetailProductId,
  selectDetailStatus,
  selectProductById,
} from './catalogSlice';
import styles from './ProductPage.module.css';

const NOT_FOUND_ERROR_CODES = new Set(['PRODUCT_NOT_FOUND', 'INVALID_ID', 'BAD_REQUEST']);
const LOW_STOCK_THRESHOLD = 3;

/** Product detail view with a stock-capped quantity selector (D-004). */
export function ProductPage() {
  const { id = '' } = useParams<{ id: string }>();
  const dispatch = useAppDispatch();

  const product = useAppSelector((state) => selectProductById(state, id));
  const inCartQuantity = useAppSelector((state) => selectCartQuantityByProductId(state, id));
  const detailProductId = useAppSelector(selectDetailProductId);
  const detailStatus = useAppSelector(selectDetailStatus);
  const detailError = useAppSelector(selectDetailError);
  const detailErrorCode = useAppSelector(selectDetailErrorCode);

  // Tie local draft state to the route id so switching products resets without an effect.
  const [draft, setDraft] = useState({ productId: id, quantity: 1, added: false });
  const selectedQuantity = draft.productId === id ? draft.quantity : 1;
  const addedFeedback = draft.productId === id && draft.added;

  useEffect(() => {
    if (!id || product) {
      return;
    }
    const isAlreadyTrackingThisId = detailProductId === id && detailStatus !== 'idle';
    if (!isAlreadyTrackingThisId) {
      void dispatch(fetchProductById(id));
    }
  }, [dispatch, id, product, detailProductId, detailStatus]);

  if (!product) {
    const isCurrentRequest = detailProductId === id;

    if (isCurrentRequest && detailStatus === 'failed') {
      const isNotFound = detailErrorCode !== null && NOT_FOUND_ERROR_CODES.has(detailErrorCode);

      return (
        <section className={styles.stateSection} aria-labelledby="product-error-title">
          <div role="alert" className={styles.errorBox}>
            <h1 id="product-error-title" className={styles.errorTitle}>
              {isNotFound ? 'Product not found' : 'Could not load product'}
            </h1>
            <p className={styles.stateMessage}>
              {isNotFound
                ? 'This product does not exist or is no longer available.'
                : (detailError ?? 'Please try again in a moment.')}
            </p>
            <div className={styles.errorActions}>
              {!isNotFound && id ? (
                <Button onClick={() => void dispatch(fetchProductById(id))}>Try again</Button>
              ) : null}
              <Link to="/" className={styles.backButtonLink}>
                Back to catalog
              </Link>
            </div>
          </div>
        </section>
      );
    }

    return (
      <section className={styles.page} aria-label="Product details">
        <div role="status" aria-live="polite" className={styles.skeletonLayout}>
          <p className="sr-only">Loading product...</p>
          <div className={styles.skeletonMedia} aria-hidden="true" />
          <div className={styles.skeletonInfo} aria-hidden="true">
            <div className={styles.skeletonTitle} />
            <div className={styles.skeletonPrice} />
            <div className={styles.skeletonLine} />
            <div className={styles.skeletonLineShort} />
            <div className={styles.skeletonCta} />
          </div>
        </div>
      </section>
    );
  }

  const isOutOfStock = product.stock === 0;
  const isLowStock = !isOutOfStock && product.stock <= LOW_STOCK_THRESHOLD;
  const maxLineAllowed = Math.min(product.stock, MAX_QUANTITY_PER_LINE);
  const remainingAddable = Math.max(0, maxLineAllowed - inCartQuantity);
  const quantity = remainingAddable > 0 ? Math.min(selectedQuantity, remainingAddable) : 1;

  const stockBadgeClass = isOutOfStock
    ? styles.stockOut
    : isLowStock
      ? styles.stockLow
      : styles.stockAvailable;

  const handleQuantityChange = (event: ChangeEvent<HTMLInputElement>) => {
    const parsed = Number.parseInt(event.target.value, 10);
    const nextQuantity = Number.isNaN(parsed)
      ? 1
      : Math.min(Math.max(1, parsed), remainingAddable);
    setDraft({ productId: id, quantity: nextQuantity, added: false });
  };

  const handleDecrement = () => {
    setDraft({
      productId: id,
      quantity: Math.max(1, quantity - 1),
      added: false,
    });
  };

  const handleIncrement = () => {
    setDraft({
      productId: id,
      quantity: Math.min(remainingAddable, quantity + 1),
      added: false,
    });
  };

  const handleAddToCart = () => {
    if (remainingAddable <= 0) {
      return;
    }
    dispatch(
      addItem({
        productId: product.id,
        quantity,
        availableStock: product.stock,
      }),
    );
    setDraft({ productId: id, quantity: 1, added: true });
  };

  return (
    <article className={styles.page}>
      <nav aria-label="Breadcrumb" className={styles.breadcrumb}>
        <Link to="/" className={styles.backLink}>
          &larr; Back to catalog
        </Link>
      </nav>

      <div className={styles.layout}>
        <div className={styles.media}>
          <ProductImage
            src={product.imageUrl}
            alt={product.name}
            width={600}
            height={450}
            sizes="(min-width: 768px) 50vw, 100vw"
            className={styles.image}
            eager
          />
        </div>

        <div className={styles.details}>
          <div className={styles.headingGroup}>
            <p className={stockBadgeClass}>
              <span className={styles.stockDot} aria-hidden="true" />
              {isOutOfStock
                ? 'Out of stock'
                : product.stock === 1
                  ? '1 unit available'
                  : `${product.stock} units available`}
            </p>
            <h1 className={styles.title}>{product.name}</h1>
            <div className={styles.priceRow}>
              <p className={styles.price}>{formatCop(product.priceInCents)}</p>
              <span className={styles.currencyNote}>COP &middot; Ready to ship</span>
            </div>
          </div>

          <p className={styles.description}>{product.description}</p>

          {isOutOfStock ? (
            <div className={styles.purchasePanel}>
              <p className={styles.notice}>This product is currently out of stock.</p>
              <Button variant="secondary" fullWidth disabled>
                Out of stock
              </Button>
            </div>
          ) : remainingAddable === 0 ? (
            <div className={styles.purchasePanel}>
              <p className={styles.notice}>
                You already have all {maxLineAllowed} available units in your cart.
              </p>
              <Button variant="secondary" fullWidth disabled>
                Max stock in cart
              </Button>
              <Link to="/cart" className={styles.cartCta}>
                View cart
              </Link>
            </div>
          ) : (
            <div className={styles.purchasePanel}>
              <div className={styles.quantityGroup}>
                <label htmlFor="product-quantity" className={styles.quantityLabel}>
                  Quantity
                </label>
                <div className={styles.stepper}>
                  <Button
                    variant="secondary"
                    aria-label="Decrease quantity"
                    disabled={quantity <= 1}
                    onClick={handleDecrement}
                    className={styles.stepperButton}
                  >
                    &minus;
                  </Button>
                  <input
                    id="product-quantity"
                    type="number"
                    min={1}
                    max={remainingAddable}
                    value={quantity}
                    onChange={handleQuantityChange}
                    className={styles.quantityInput}
                  />
                  <Button
                    variant="secondary"
                    aria-label="Increase quantity"
                    disabled={quantity >= remainingAddable}
                    onClick={handleIncrement}
                    className={styles.stepperButton}
                  >
                    +
                  </Button>
                </div>
                {inCartQuantity > 0 ? (
                  <p className={styles.inCartNote}>
                    {inCartQuantity} in cart ({remainingAddable} more available to add)
                  </p>
                ) : null}
              </div>

              <Button fullWidth onClick={handleAddToCart}>
                Add to cart
              </Button>

              {addedFeedback ? (
                <div role="status" aria-live="polite" className={styles.feedback}>
                  <span>Added to cart.</span>
                  <Link to="/cart" className={styles.feedbackLink}>
                    View cart
                  </Link>
                </div>
              ) : null}
            </div>
          )}

          <ul className={styles.highlights} aria-label="Order guarantees">
            <li>Nationwide delivery across Colombia</li>
            <li>Card details tokenized directly with the payment gateway</li>
            <li>Live stock verification before every charge</li>
          </ul>
        </div>
      </div>
    </article>
  );
}
