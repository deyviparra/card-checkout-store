import { Link } from 'react-router';
import styles from './NotFoundPage.module.css';

/** Fallback screen rendered for unmatched SPA routes. */
export function NotFoundPage() {
  return (
    <section className={styles.container} aria-labelledby="not-found-title">
      <p className={styles.code}>404</p>
      <h1 id="not-found-title" className={styles.title}>
        Page not found
      </h1>
      <p className={styles.message}>
        The page you are looking for does not exist or may have moved.
      </p>
      <Link to="/" className={styles.link}>
        Back to catalog
      </Link>
    </section>
  );
}
