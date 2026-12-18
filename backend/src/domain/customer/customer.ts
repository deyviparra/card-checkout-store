export interface Customer {
  readonly id: string;
  /** Unique. Stored normalized, so the same person is found again however they type it (D-010). */
  readonly email: string;
  readonly fullName: string;
  readonly phone: string;
  readonly createdAt: Date;
}

/** "  Ana@Mail.COM " and "ana@mail.com" are the same customer. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
