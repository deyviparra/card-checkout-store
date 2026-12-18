import { useEffect } from 'react';
import { Link } from 'react-router';
import { useAppDispatch, useAppSelector } from '../../app/hooks';
import type { Product } from '../../services/apiClient';
import { formatCop } from '../../shared/lib/money';
import { Button } from '../../shared/ui/Button';
import { ProductImage } from '../../shared/ui/ProductImage';
import { addItem, MAX_QUANTITY_PER_LINE, selectCartItems } from '../cart/cartSlice';
import {
  fetchProducts,
  selectCatalogError,
  selectCatalogItems,
  selectCatalogStatus,
} from './catalogSlice';
import styles from './CatalogPage.module.css';

const SKELETON_COUNT = 6;
const LOW_STOCK_THRESHOLD = 3;

function stockLabel(stock: number): string {
  if (stock === 0) {
    return 'Out of stock';
  }
  return stock === 1 ? '1 available' : `${stock} available`;
}

/** Responsive specialty-coffee product catalog grid backed by the catalog Redux slice. */
export function CatalogPage() {
  const dispatch = useAppDispatch();
  const products = useAppSelector(selectCatalogItems);
  const status = useAppSelector(selectCatalogStatus);
  const error = useAppSelector(selectCatalogError);
  const cartItems = useAppSelector(selectCartItems);

  useEffect(() => {
    if (status === 'idle') {
      void dispatch(fetchProducts());
    }
  }, [dispatch, status]);

  const inCartByProductId = new Map(cartItems.map((line) => [line.productId, line.quantity]));

  const handleQuickAdd = (product: Product) => {
    dispatch(
      addItem({
        productId: product.id,
        quantity: 1,
        availableStock: product.stock,
      }),
    );
  };

  if (status === 'idle' || status === 'loading') {
    return (
      <section aria-labelledby="catalog-heading" className={styles.page}>
        <header className={styles.hero}>
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}>Colombian Specialty Coffee &amp; Gear</p>
            <h1 id="catalog-heading" className={styles.title}>
              Catalog
            </h1>
            <p className={styles.subtitle}>
              Thoughtfully crafted brewing tools and single-origin beans, ready for direct card
              checkout.
            </p>
          </div>
        </header>

        <div role="status" aria-live="polite" className={styles.loadingRegion}>
          <p className="sr-only">Loading products...</p>
          <ul className={styles.grid} aria-hidden="true">
            {Array.from({ length: SKELETON_COUNT }, (_, index) => (
              <li key={index} className={styles.gridItem}>
                <div className={styles.skeletonCard}>
                  <div className={styles.skeletonMedia} />
                  <div className={styles.skeletonBody}>
                    <div className={styles.skeletonLineWide} />
                    <div className={styles.skeletonLineMedium} />
                    <div className={styles.skeletonLineShort} />
                    <div className={styles.skeletonButton} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>
    );
  }

  if (status === 'failed') {
    return (
      <section aria-labelledby="catalog-heading" className={styles.page}>
        <header className={styles.hero}>
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}>Colombian Specialty Coffee &amp; Gear</p>
            <h1 id="catalog-heading" className={styles.title}>
              Catalog
            </h1>
          </div>
        </header>
        <div role="alert" className={styles.errorBox}>
          <h2 className={styles.errorTitle}>Could not load products</h2>
          <p className={styles.stateMessage}>{error ?? 'Please try again in a moment.'}</p>
          <Button onClick={() => void dispatch(fetchProducts())}>Try again</Button>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="catalog-heading" className={styles.page}>
      <header className={styles.hero}>
        <div className={styles.heroCopy}>
          <p className={styles.eyebrow}>Colombian Specialty Coffee &amp; Gear</p>
          <h1 id="catalog-heading" className={styles.title}>
            Catalog
          </h1>
          <p className={styles.subtitle}>
            Select a piece of gear or roast to inspect brewing notes, or add it directly to your
            cart.
          </p>
        </div>
        {products.length > 0 ? (
          <div className={styles.heroMeta} aria-label="Catalog highlights">
            <span className={styles.metaChip}>
              {products.length} {products.length === 1 ? 'item' : 'items'} curated
            </span>
            <span className={styles.metaChip}>Live stock &middot; COP</span>
          </div>
        ) : null}
      </header>

      {products.length === 0 ? (
        <div className={styles.stateBox}>
          <svg
            className={styles.emptyIcon}
            viewBox="0 0 48 48"
            width="44"
            height="44"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M11 16h22v13a9 9 0 0 1-9 9h-4a9 9 0 0 1-9-9V16Z"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path
              d="M33 19h3.5a4.5 4.5 0 0 1 0 9H33"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
          <p className={styles.stateMessage}>No products are available right now.</p>
        </div>
      ) : (
        <ul className={styles.grid}>
          {products.map((product) => {
            const isOutOfStock = product.stock === 0;
            const isLowStock = !isOutOfStock && product.stock <= LOW_STOCK_THRESHOLD;
            const inCart = inCartByProductId.get(product.id) ?? 0;
            const maxAllowed = Math.min(product.stock, MAX_QUANTITY_PER_LINE);
            const isAtLimit = !isOutOfStock && inCart >= maxAllowed;

            const stockBadgeClass = isOutOfStock
              ? styles.stockOut
              : isLowStock
                ? styles.stockLow
                : styles.stockAvailable;

            return (
              <li key={product.id} className={styles.gridItem}>
                <article className={styles.card}>
                  <Link
                    to={`/products/${product.id}`}
                    className={styles.imageLink}
                    aria-label={`View details for ${product.name}`}
                  >
                    <ProductImage
                      src={product.imageUrl}
                      alt={product.name}
                      width={400}
                      height={300}
                      sizes="(min-width: 1024px) 360px, (min-width: 640px) 50vw, 100vw"
                      className={styles.image}
                    />
                  </Link>

                  <div className={styles.cardBody}>
                    <div className={styles.cardMeta}>
                      <div className={styles.statusRow}>
                        <p className={stockBadgeClass}>
                          <span className={styles.stockDot} aria-hidden="true" />
                          {stockLabel(product.stock)}
                        </p>
                        {inCart > 0 ? (
                          <span className={styles.inCartPill}>{inCart} in cart</span>
                        ) : null}
                      </div>

                      <h2 className={styles.productName}>
                        <Link to={`/products/${product.id}`} className={styles.nameLink}>
                          {product.name}
                        </Link>
                      </h2>

                      <p className={styles.description}>{product.description}</p>
                      <p className={styles.price}>{formatCop(product.priceInCents)}</p>
                    </div>

                    <div className={styles.actions}>
                      {isOutOfStock ? (
                        <Button variant="secondary" fullWidth disabled>
                          Out of stock
                        </Button>
                      ) : (
                        <Button
                          fullWidth
                          disabled={isAtLimit}
                          onClick={() => handleQuickAdd(product)}
                        >
                          {isAtLimit ? 'Max in cart' : 'Add to cart'}
                        </Button>
                      )}
                      <Link to={`/products/${product.id}`} className={styles.detailsLink}>
                        View details
                      </Link>
                    </div>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
