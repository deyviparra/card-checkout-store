/** The payment gateway's statuses. PENDING is the only one that can still change. */
export const TRANSACTION_STATUSES = [
  'PENDING',
  'APPROVED',
  'DECLINED',
  'VOIDED',
  'ERROR',
] as const;

export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];
export type FinalTransactionStatus = Exclude<TransactionStatus, 'PENDING'>;

/** For values that come from outside (a webhook payload): is this one of our statuses? */
export function isTransactionStatus(value: string): value is TransactionStatus {
  return (TRANSACTION_STATUSES as readonly string[]).includes(value);
}

export function isFinalStatus(
  status: TransactionStatus,
): status is FinalTransactionStatus {
  return status !== 'PENDING';
}
