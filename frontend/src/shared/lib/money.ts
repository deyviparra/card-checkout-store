/**
 * Money is stored as integer cents in COP across backend and frontend (D-012)
 * to prevent floating-point rounding drift. Values are formatted only for display.
 */
export type Cents = number;

const copFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
});

/** Formats integer COP cents (e.g. 1_500_000 -> 15.000 COP) for display. */
export function formatCop(cents: Cents): string {
  return copFormatter.format(cents / 100);
}
