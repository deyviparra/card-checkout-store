import { normalizeEmail } from './customer.js';

describe('normalizeEmail', () => {
  it('trims and lowercases, so one person is one customer', () => {
    expect(normalizeEmail('  Ana@Mail.COM ')).toBe('ana@mail.com');
  });
});
