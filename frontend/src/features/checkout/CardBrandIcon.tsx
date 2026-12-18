import type { CardBrand } from '../../services/apiClient';
import styles from './CardBrandIcon.module.css';

interface CardBrandIconProps {
  readonly brand: CardBrand | null;
}

/** Inline SVG badge for detected VISA and MasterCard payment cards. */
export function CardBrandIcon({ brand }: CardBrandIconProps) {
  if (brand === 'VISA') {
    return (
      <span className={styles.badge} role="img" aria-label="VISA">
        <svg viewBox="0 0 48 30" width="44" height="28" aria-hidden="true">
          <rect width="48" height="30" rx="5" fill="#1a1f71" />
          <text
            x="24"
            y="20"
            textAnchor="middle"
            fill="#ffffff"
            fontFamily="system-ui, sans-serif"
            fontSize="13"
            fontWeight="800"
            fontStyle="italic"
            letterSpacing="0.5"
          >
            VISA
          </text>
        </svg>
      </span>
    );
  }

  if (brand === 'MASTERCARD') {
    return (
      <span className={styles.badge} role="img" aria-label="MasterCard">
        <svg viewBox="0 0 48 30" width="44" height="28" aria-hidden="true">
          <rect width="48" height="30" rx="5" fill="#16181d" />
          <circle cx="19" cy="15" r="8.5" fill="#eb001b" />
          <circle cx="29" cy="15" r="8.5" fill="#f79e1b" />
          <path
            d="M24 8.3a8.5 8.5 0 0 0 0 13.4 8.5 8.5 0 0 0 0-13.4Z"
            fill="#ff5f00"
          />
        </svg>
      </span>
    );
  }

  return (
    <span className={styles.placeholder} aria-hidden="true">
      <svg viewBox="0 0 48 30" width="44" height="28">
        <rect width="48" height="30" rx="5" fill="#eef0f4" stroke="#d9dde5" />
        <rect x="6" y="8" width="36" height="4" rx="1" fill="#c5ccd8" />
        <rect x="6" y="17" width="14" height="4" rx="1" fill="#c5ccd8" />
      </svg>
    </span>
  );
}
