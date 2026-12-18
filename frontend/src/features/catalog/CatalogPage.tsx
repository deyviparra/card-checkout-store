import { useEffect } from 'react';
import { Link } from 'react-router';
import { useAppDispatch, useAppSelector } from '../../app/hooks';
import type { Product } from '../../services/apiClient';
import { formatCop } from '../../shared/lib/money';
import { Button } from '../../shared/ui/Button';
import { addItem, MAX_QUANTITY_PER_LINE, selectCartItems } from '../cart/cartSlice';
import {
  fetchProducts,
  selectCatalogError,
  selectCatalogItems,
  selectCatalogStatus,
} from './catalogSlice';
import styles from './CatalogPage.module.css';
import { ProductImage } from '../../shared/ui/ProductImage';

function stockLabel(stock: number): string {
  if (stock === 0) {
    return 'Out of stock';
  }
  return stock === 1 ? '1 available' : `${stock} available`;
}

/** Responsive product catalog grid backed by the catalog Redux slice. */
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
      <section aria-labelledby="catalog-heading">
        <header className={styles.header}>
          <h1 id="catalog-heading" className={styles.title}>
            Catalog
          </h1>
        </header>
        <div role="status" aria-live="polite" className={styles.stateBox}>
          <p className={styles.stateMessage}>Loading products...</p>
        </div>
      </section>
    );
  }

  if (status === 'failed') {
    return (
      <section aria-labelledby="catalog-heading">
        <header className={styles.header}>
          <h1 id="catalog-heading" className={styles.title}>
            Catalog
          </h1>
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
    <section aria-labelledby="catalog-heading">
      <header className={styles.header}>
        <h1 id="catalog-heading" className={styles.title}>
          Catalog
        </h1>
        <p className={styles.subtitle}>
          Select a product to inspect details or add it directly to your cart.
        </p>
      </header>

      {products.length === 0 ? (
        <div className={styles.stateBox}>
          <p className={styles.stateMessage}>No products are available right now.</p>
        </div>
      ) : (
        <ul className={styles.grid}>
          {products.map((product) => {
            const isOutOfStock = product.stock === 0;
            const inCart = inCartByProductId.get(product.id) ?? 0;
            const maxAllowed = Math.min(product.stock, MAX_QUANTITY_PER_LINE);
            const isAtLimit = !isOutOfStock && inCart >= maxAllowed;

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
                      sizes="(min-width: 1024px) 320px, (min-width: 640px) 50vw, 100vw"
                      className={styles.image}
                    />
                  </Link>

                  <div className={styles.cardBody}>
                    <div className={styles.cardMeta}>
                      <h2 className={styles.productName}>
                        <Link to={`/products/${product.id}`} className={styles.nameLink}>
                          {product.name}
                        </Link>
                      </h2>
                      <p className={styles.price}>{formatCop(product.priceInCents)}</p>
                      <p
                        className={
                          isOutOfStock ? styles.stockOut : styles.stockAvailable
                        }
                      >
                        {stockLabel(product.stock)}
                      </p>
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
