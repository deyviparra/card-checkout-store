import { Link, Outlet } from 'react-router';
import { selectCartItemCount } from '../features/cart/cartSlice';
import { useAppSelector } from './hooks';
import styles from './AppLayout.module.css';

/** Shared application shell with top navigation and live cart item counter. */
export function AppLayout() {
  const itemCount = useAppSelector(selectCartItemCount);

  return (
    <div className={styles.shell}>
      <a className={styles.skipLink} href="#main-content">
        Skip to content
      </a>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link to="/" className={styles.brand}>
            Card Checkout Store
          </Link>
          <nav aria-label="Main navigation">
            <Link
              to="/cart"
              className={styles.cartLink}
              aria-label={`Shopping cart with ${itemCount} ${itemCount === 1 ? 'item' : 'items'}`}
            >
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
    </div>
  );
}
