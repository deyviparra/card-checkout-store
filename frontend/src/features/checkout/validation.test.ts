import {
  detectCardBrand,
  formatCardNumber,
  formatExpiry,
  isValidLuhn,
  parseExpiry,
  validateAddressLine,
  validateCardHolder,
  validateCardNumber,
  validateCheckoutForm,
  validateCity,
  validateColombianPhone,
  validateCvc,
  validateEmail,
  validateFullName,
  validateInstallments,
  validateRecipientName,
  validateRegion,
} from './validation';

describe('checkout validation', () => {
  const fixedNow = new Date(2026, 11, 18); // December 2026

  it('detects VISA and MasterCard prefixes (51-55 and 2221-2720)', () => {
    expect(detectCardBrand('')).toBeNull();
    expect(detectCardBrand('4')).toBe('VISA');
    expect(detectCardBrand('4242 4242')).toBe('VISA');
    expect(detectCardBrand('5100')).toBe('MASTERCARD');
    expect(detectCardBrand('5555 5555 5555 4444')).toBe('MASTERCARD');
    expect(detectCardBrand('2221 0000')).toBe('MASTERCARD');
    expect(detectCardBrand('2720 9999')).toBe('MASTERCARD');
    expect(detectCardBrand('2721 0000')).toBeNull();
    expect(detectCardBrand('3782 822463 10005')).toBeNull();
  });

  it('validates card numbers with Luhn and supported brands', () => {
    expect(isValidLuhn('4242424242424242')).toBe(true);
    expect(isValidLuhn('4111111111111111')).toBe(true);
    expect(isValidLuhn('5555555555554444')).toBe(true);
    expect(isValidLuhn('4242424242424241')).toBe(false);
    expect(isValidLuhn('4242')).toBe(false);

    expect(validateCardNumber('')).toBe('Card number is required.');
    expect(validateCardNumber('378282246310005')).toBe(
      'Only VISA and MasterCard cards are supported.',
    );
    expect(validateCardNumber('4242 4242 4242 4241')).toBe('Enter a valid card number.');
    expect(validateCardNumber('5555 5555 5555 444')).toBe('Enter a valid card number.');
    expect(validateCardNumber('4242 4242 4242 4242')).toBeNull();
    expect(validateCardNumber('5555 5555 5555 4444')).toBeNull();
  });

  it('formats card numbers and expiry strings cleanly', () => {
    expect(formatCardNumber('4242424242424242')).toBe('4242 4242 4242 4242');
    expect(formatCardNumber('42a42b4242')).toBe('4242 4242');
    expect(formatExpiry('0829')).toBe('08/29');
    expect(formatExpiry('08')).toBe('08');
  });

  it('validates expiry format and rejects past months while accepting current/future months', () => {
    expect(parseExpiry('13/28', fixedNow)).toEqual({
      ok: false,
      error: 'Use MM/YY format (e.g. 08/29).',
    });
    expect(parseExpiry('11/26', fixedNow)).toEqual({
      ok: false,
      error: 'This card has expired.',
    });
    expect(parseExpiry('12/25', fixedNow)).toEqual({
      ok: false,
      error: 'This card has expired.',
    });
    expect(parseExpiry('12/26', fixedNow)).toEqual({
      ok: true,
      expMonth: '12',
      expYear: '26',
    });
    expect(parseExpiry('01/27', fixedNow)).toEqual({
      ok: true,
      expMonth: '01',
      expYear: '27',
    });
  });

  it('validates CVC, cardholder, installments, customer, and Colombian mobile phone fields', () => {
    expect(validateCvc('12')).not.toBeNull();
    expect(validateCvc('123')).toBeNull();
    expect(validateCvc('1234')).toBeNull();

    expect(validateCardHolder('Ada')).not.toBeNull();
    expect(validateCardHolder('Ada Lovelace')).toBeNull();

    expect(validateInstallments(0)).not.toBeNull();
    expect(validateInstallments(37)).not.toBeNull();
    expect(validateInstallments(1)).toBeNull();

    expect(validateEmail('not-an-email')).not.toBeNull();
    expect(validateEmail('ada@example.com')).toBeNull();

    expect(validateFullName('A')).not.toBeNull();
    expect(validateFullName('Ada Lovelace')).toBeNull();

    expect(validateColombianPhone('2001234567')).not.toBeNull();
    expect(validateColombianPhone('30012345')).not.toBeNull();
    expect(validateColombianPhone('300 123 4567')).toBeNull();

    expect(validateRecipientName('A')).not.toBeNull();
    expect(validateAddressLine('Cll 1')).toBeNull();
    expect(validateAddressLine('123')).not.toBeNull();
    expect(validateCity('B')).not.toBeNull();
    expect(validateRegion('C')).not.toBeNull();
  });

  it('validates the full checkout form and returns parsed card + normalized inputs when valid', () => {
    const invalid = validateCheckoutForm(
      { number: '4242', expiry: '01/20', cvc: '1', cardHolder: 'A', installments: 0 },
      { email: 'bad', fullName: '', phone: '123' },
      { recipientName: '', phone: '123', addressLine: 'a', city: '', region: '' },
      fixedNow,
    );
    expect(invalid.parsedCard).toBeNull();
    expect(Object.keys(invalid.errors)).toHaveLength(13);

    const valid = validateCheckoutForm(
      {
        number: '4242 4242 4242 4242',
        expiry: '08/29',
        cvc: '123',
        cardHolder: '  Ada Lovelace ',
        installments: 3,
      },
      { email: ' ada@example.com ', fullName: ' Ada Lovelace ', phone: '300-123-4567' },
      {
        recipientName: ' Grace Hopper ',
        phone: '310 987 6543',
        addressLine: ' Carrera 7 # 71-21 ',
        city: ' Bogota ',
        region: ' Cundinamarca ',
      },
      fixedNow,
    );

    expect(valid.errors).toEqual({});
    expect(valid.parsedCard).toEqual({
      number: '4242424242424242',
      cvc: '123',
      expMonth: '08',
      expYear: '29',
      cardHolder: 'Ada Lovelace',
      brand: 'VISA',
      lastFour: '4242',
      installments: 3,
    });
    expect(valid.normalizedCustomer).toEqual({
      email: 'ada@example.com',
      fullName: 'Ada Lovelace',
      phone: '3001234567',
    });
    expect(valid.normalizedDelivery).toEqual({
      recipientName: 'Grace Hopper',
      phone: '3109876543',
      addressLine: 'Carrera 7 # 71-21',
      city: 'Bogota',
      region: 'Cundinamarca',
    });
  });
});
