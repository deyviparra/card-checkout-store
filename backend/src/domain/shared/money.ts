/**
 * Money is always an integer number of cents. 1 COP = 100 cents, so 15.000 COP is 1_500_000.
 * Integers avoid floating point errors such as 0.1 + 0.2 !== 0.3.
 */
export type Cents = number;

export const CURRENCY = 'COP';
export type Currency = typeof CURRENCY;
