import { useEffect } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { selectCartItemCount } from '../features/cart/cartSlice';
import { CheckoutFlow } from '../features/checkout/CheckoutFlow';
import { useAppSelector } from './hooks';
import styles from './AppLayout.module.css';

/** Shared application shell with sticky navigation, cart counter, and storefront footer. */
export function AppLayout() {
  const itemCount = useAppSelector(selectCartItemCount);
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className={styles.shell}>
      <a className={styles.skipLink} href="#main-content">
        Skip to content
      </a>

      <header className={styles.header}>
        <div className={styles.headerInner}>
          <div className={styles.brandGroup}>
            <Link to="/" className={styles.brand}>
              <span className={styles.brandMark} aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
                  <path
                    d="M4.5 6.5h15l-3.6 9.5H8.1L4.5 6.5Z"
                    fill="currentColor"
                    fillOpacity="0.95"
                  />
                  <path
                    d="M17.8 8.4c1.8 0 3 1 3 2.5s-1.2 2.7-3.4 2.9"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                  <rect x="7.5" y="17.8" width="9" height="2" rx="1" fill="#c76838" />
                </svg>
              </span>
              <span className={styles.brandName}>Card Checkout Store</span>
            </Link>
            <span className={styles.brandTag}>Specialty Coffee Gear</span>
          </div>

          <nav aria-label="Main navigation" className={styles.nav}>
            <Link
              to="/cart"
              className={itemCount > 0 ? `${styles.cartLink} ${styles.cartLinkActive}` : styles.cartLink}
              aria-label={`Shopping cart with ${itemCount} ${itemCount === 1 ? 'item' : 'items'}`}
            >
              <svg
                className={styles.cartIcon}
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M6.5 8.5h11l1 11h-13l1-11Z"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinejoin="round"
                />
                <path
                  d="M9.5 8.5V7a2.5 2.5 0 0 1 5 0v1.5"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
              </svg>
              <span>Cart</span>
              <span className={styles.cartBadge} aria-hidden="true">
                {itemCount}
              </span>
            </Link>
          </nav>
        </div>
      </header>

      <main id="main-content" className={styles.main}>
        <Outlet />
      </main>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <div className={styles.footerBrand}>
            <p className={styles.footerTitle}>Card Checkout Store</p>
            <p className={styles.footerCopy}>
              Small-batch brewing tools and Colombian single-origin beans.
            </p>
          </div>
          <div className={styles.footerMeta}>
            <div className={styles.paymentPills} aria-label="Accepted payment methods">
              <span className={styles.paymentPill}>VISA</span>
              <span className={styles.paymentPill}>MasterCard</span>
              <span className={styles.paymentPill}>COP</span>
            </div>
            <p className={styles.securityNote}>
              Tokenized card checkout &middot; Card details are never stored
            </p>
          </div>
        </div>
      </footer>

      {/* CartPage mounts CheckoutFlow on /cart; mounting it here for other routes ensures a
          reloaded pending transaction or restored checkout still resumes from any page. */}
      {pathname !== '/cart' ? <CheckoutFlow /> : null}
    </div>
  );
}
