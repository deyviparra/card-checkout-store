import { useEffect, useState } from 'react';
import styles from './App.module.css';

type ApiStatus = 'checking' | 'online' | 'offline';

/** Temporary home page: proves the SPA reaches the API through the same domain. */
export function App() {
  const [apiStatus, setApiStatus] = useState<ApiStatus>('checking');

  useEffect(() => {
    fetch('/api/health')
      .then((response) => setApiStatus(response.ok ? 'online' : 'offline'))
      .catch(() => setApiStatus('offline'));
  }, []);

  return (
    <main className={styles.page}>
      <h1>Card Checkout Store</h1>
      <p className={styles.status}>
        API: <output>{apiStatus}</output>
      </p>
    </main>
  );
}
