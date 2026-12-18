import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import {
  PERSISTENCE_STORAGE_KEY,
  loadPersistedState,
  subscribeToPersistence,
} from '../../app/persistence';
import { setupStore } from '../../app/store';
import { renderWithProviders } from '../../app/testUtils';
import type { Product, TransactionStatus, TransactionView } from '../../services/apiClient';
import { selectCartItems } from '../cart/cartSlice';
import { selectProductById } from '../catalog/catalogSlice';
import { CheckoutFlow } from './CheckoutFlow';
import {
  openCheckoutForm,
  selectCheckoutIdempotencyKey,
  selectCheckoutStep,
  selectStockAlertMessage,
} from './checkoutSlice';

const testEnv = (
  globalThis as unknown as { process: { env: Record<string, string | undefined> } }
).process.env;

const sampleProducts: Product[] = [
  {
    id: 'prod-1',
    name: 'Ceramic Pour-Over Dripper',
    description: 'Handcrafted dripper.',
    priceInCents: 12_500_000,
    stock: 4,
    imageUrl: '/images/dripper.webp',
  },
];

function makeTransaction(
  status: TransactionStatus,
  overrides: Partial<TransactionView> = {},
): TransactionView {
  return {
    id: 'tx-100',
    reference: 'ORD-2026-100',
    status,
    items: [{ productId: 'prod-1', quantity: 2, unitPriceInCents: 12_500_000 }],
    subtotalInCents: 25_000_000,
    baseFeeInCents: 200_000,
    deliveryFeeInCents: 800_000,
    totalInCents: 26_000_000,
    currency: 'COP',
    card: { brand: 'VISA', lastFour: '4242' },
    statusMessage: null,
    createdAt: '2026-12-18T00:00:00Z',
    finalizedAt: status === 'PENDING' ? null : '2026-12-18T00:00:04Z',
    delivery: {
      id: 'del-100',
      status: status === 'APPROVED' ? 'SCHEDULED' : 'PENDING',
      recipientName: 'Ada Lovelace',
      phone: '3001234567',
      addressLine: 'Carrera 7 # 71-21',
      city: 'Bogota',
      region: 'Cundinamarca',
    },
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: () => Promise.resolve(body),
  } as Response);
}

async function fillValidCheckoutForm(
  user: ReturnType<typeof userEvent.setup>,
  cardNumber = '4242424242424242',
) {
  fireEvent.change(screen.getByLabelText('Card number'), { target: { value: cardNumber } });
  fireEvent.change(screen.getByLabelText('Expiration (MM/YY)'), { target: { value: '0829' } });
  fireEvent.change(screen.getByLabelText('Security code (CVC)'), { target: { value: '987' } });
  fireEvent.change(screen.getByLabelText('Cardholder name'), {
    target: { value: 'Ada Lovelace' },
  });
  fireEvent.change(screen.getByLabelText('Email address'), {
    target: { value: 'ada@example.com' },
  });
  fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Ada Lovelace' } });
  fireEvent.change(screen.getByLabelText('Mobile phone'), { target: { value: '3001234567' } });
  await user.click(screen.getByRole('button', { name: 'Use customer contact' }));
  fireEvent.change(screen.getByLabelText('Street address'), {
    target: { value: 'Carrera 7 # 71-21' },
  });
  fireEvent.change(screen.getByLabelText('City'), { target: { value: 'Bogota' } });
  fireEvent.change(screen.getByLabelText('Department / Region'), {
    target: { value: 'Cundinamarca' },
  });
  await user.click(screen.getByRole('button', { name: 'Continue to summary' }));
}

function renderCheckoutFlow(maxPollAttempts = 5) {
  const store = setupStore({
    catalog: {
      items: sampleProducts,
      status: 'succeeded',
      error: null,
      detailProductId: null,
      detailStatus: 'idle',
      detailError: null,
      detailErrorCode: null,
    },
    cart: {
      items: [{ productId: 'prod-1', quantity: 2 }],
    },
  });
  store.dispatch(openCheckoutForm());

  return renderWithProviders(
    <Routes>
      <Route
        path="/cart"
        element={<CheckoutFlow pollIntervalMs={10} maxPollAttempts={maxPollAttempts} />}
      />
      <Route path="/" element={<div>Catalog Home</div>} />
    </Routes>,
    {
      route: '/cart',
      store,
    },
  );
}

describe('CheckoutFlow', () => {
  const originalUrl = testEnv.VITE_PAYMENT_API_URL;
  const originalKey = testEnv.VITE_PAYMENT_PUBLIC_KEY;

  beforeEach(() => {
    window.localStorage.clear();
    testEnv.VITE_PAYMENT_API_URL = 'https://sandbox.gateway.test/v1';
    testEnv.VITE_PAYMENT_PUBLIC_KEY = 'pub_test_key';
  });

  afterEach(() => {
    window.localStorage.clear();
    jest.restoreAllMocks();
    if (originalUrl === undefined) {
      delete testEnv.VITE_PAYMENT_API_URL;
    } else {
      testEnv.VITE_PAYMENT_API_URL = originalUrl;
    }
    if (originalKey === undefined) {
      delete testEnv.VITE_PAYMENT_PUBLIC_KEY;
    } else {
      testEnv.VITE_PAYMENT_PUBLIC_KEY = originalKey;
    }
  });

  it('completes an approved payment end-to-end without leaking PAN/CVC to Redux or backend', async () => {
    const user = userEvent.setup();
    let pollCount = 0;

    const fetchMock = jest.fn((input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/pricing') {
        return jsonResponse({
          baseFeeInCents: 200_000,
          deliveryFeeInCents: 800_000,
          minimumTotalInCents: 150_000,
          currency: 'COP',
        });
      }
      if (url === 'https://sandbox.gateway.test/v1/merchants/pub_test_key') {
        return jsonResponse({
          data: {
            presigned_acceptance: {
              acceptance_token: 'acc_tok_1',
              permalink: 'https://sandbox.gateway.test/terms.pdf',
            },
            presigned_personal_data_auth: {
              acceptance_token: 'pda_tok_1',
              permalink: 'https://sandbox.gateway.test/privacy.pdf',
            },
          },
        });
      }
      if (url.startsWith('/api/stock')) {
        return jsonResponse([{ productId: 'prod-1', available: 4 }]);
      }
      if (url === 'https://sandbox.gateway.test/v1/tokens/cards') {
        return jsonResponse({
          data: { id: 'tok_stagtest_ok', brand: 'VISA', last_four: '4242' },
        }, 201);
      }
      if (url === '/api/customers') {
        return jsonResponse(
          { id: 'cust-1', email: 'ada@example.com', fullName: 'Ada Lovelace', phone: '3001234567' },
          201,
        );
      }
      if (url === '/api/transactions' && init?.method === 'POST') {
        return jsonResponse(makeTransaction('PENDING'), 201);
      }
      if (url === '/api/transactions/tx-100') {
        pollCount += 1;
        return jsonResponse(makeTransaction(pollCount >= 2 ? 'APPROVED' : 'PENDING'));
      }
      if (url === '/api/products') {
        return jsonResponse([{ ...sampleProducts[0], stock: 2 }]);
      }
      return jsonResponse({}, 404);
    });

    globalThis.fetch = fetchMock as typeof fetch;

    const { store } = renderCheckoutFlow();
    await fillValidCheckoutForm(user);

    // Summary opens with a generated idempotency key and zero sensitive card data in Redux.
    const serializedState = JSON.stringify(store.getState());
    expect(serializedState).not.toContain('4242424242424242');
    expect(serializedState).not.toContain('987');
    const idempotencyKey = selectCheckoutIdempotencyKey(store.getState());
    expect(idempotencyKey).toBeTruthy();

    const termsCheckbox = await screen.findByRole('checkbox');
    await user.click(termsCheckbox);
    await user.click(screen.getByRole('button', { name: 'Pay' }));

    expect(await screen.findByRole('heading', { name: 'Payment approved' })).toBeInTheDocument();
    expect(screen.getByText('ORD-2026-100')).toBeInTheDocument();

    // Verify backend transaction request received Idempotency-Key + token only (no PAN or CVC).
    const txCall = fetchMock.mock.calls.find(
      ([url, init]) => url === '/api/transactions' && init?.method === 'POST',
    );
    expect(txCall).toBeDefined();
    const txInit = txCall?.[1] as RequestInit;
    expect((txInit.headers as Headers).get('Idempotency-Key')).toBe(idempotencyKey);
    const txBodyText = String(txInit.body);
    expect(txBodyText).not.toContain('4242424242424242');
    expect(txBodyText).not.toContain('987');
    expect(JSON.parse(txBodyText).payment).toEqual({
      cardToken: 'tok_stagtest_ok',
      installments: 1,
      acceptanceToken: 'acc_tok_1',
      personalDataAuthToken: 'pda_tok_1',
      card: { brand: 'VISA', lastFour: '4242' },
    });

    // Returning to catalog clears the cart on approval and refreshes product stock.
    await user.click(screen.getByRole('button', { name: 'Back to catalog' }));

    expect(await screen.findByText('Catalog Home')).toBeInTheDocument();
    expect(selectCartItems(store.getState())).toEqual([]);
    expect(selectCheckoutStep(store.getState())).toBe('idle');
    await waitFor(() => expect(selectProductById(store.getState(), 'prod-1')?.stock).toBe(2));
  });

  it('handles declined transactions without emptying the cart and allows retrying another card', async () => {
    const user = userEvent.setup();

    globalThis.fetch = jest.fn((input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/pricing') {
        return jsonResponse({
          baseFeeInCents: 200_000,
          deliveryFeeInCents: 800_000,
          minimumTotalInCents: 150_000,
          currency: 'COP',
        });
      }
      if (url === 'https://sandbox.gateway.test/v1/merchants/pub_test_key') {
        return jsonResponse({
          data: {
            presigned_acceptance: {
              acceptance_token: 'acc_tok_2',
              permalink: 'https://sandbox.gateway.test/terms.pdf',
            },
            presigned_personal_data_auth: {
              acceptance_token: 'pda_tok_2',
              permalink: 'https://sandbox.gateway.test/privacy.pdf',
            },
          },
        });
      }
      if (url.startsWith('/api/stock')) {
        return jsonResponse([{ productId: 'prod-1', available: 4 }]);
      }
      if (url === 'https://sandbox.gateway.test/v1/tokens/cards') {
        return jsonResponse(
          { data: { id: 'tok_decline', brand: 'VISA', last_four: '1111' } },
          201,
        );
      }
      if (url === '/api/customers') {
        return jsonResponse({
          id: 'cust-1',
          email: 'ada@example.com',
          fullName: 'Ada Lovelace',
          phone: '3001234567',
        });
      }
      if (url === '/api/transactions' && init?.method === 'POST') {
        return jsonResponse(
          makeTransaction('PENDING', { card: { brand: 'VISA', lastFour: '1111' } }),
          201,
        );
      }
      if (url === '/api/transactions/tx-100') {
        return jsonResponse(
          makeTransaction('DECLINED', {
            card: { brand: 'VISA', lastFour: '1111' },
            statusMessage: 'Transaction was declined (Sandbox)',
          }),
        );
      }
      return jsonResponse(sampleProducts);
    }) as typeof fetch;

    const { store } = renderCheckoutFlow();
    await fillValidCheckoutForm(user, '4111111111111111');

    await user.click(await screen.findByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Pay' }));

    expect(await screen.findByRole('heading', { name: 'Payment declined' })).toBeInTheDocument();
    expect(screen.getByText('Transaction was declined (Sandbox)')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back to catalog' }));
    expect(await screen.findByText('Catalog Home')).toBeInTheDocument();
    // Cart must remain intact when a payment is declined.
    expect(selectCartItems(store.getState())).toEqual([{ productId: 'prod-1', quantity: 2 }]);
  });

  it('marks affected cart lines and returns to cart when POST /api/transactions returns 409 INSUFFICIENT_STOCK', async () => {
    const user = userEvent.setup();

    globalThis.fetch = jest.fn((input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/pricing') {
        return jsonResponse({
          baseFeeInCents: 200_000,
          deliveryFeeInCents: 800_000,
          minimumTotalInCents: 150_000,
          currency: 'COP',
        });
      }
      if (url === 'https://sandbox.gateway.test/v1/merchants/pub_test_key') {
        return jsonResponse({
          data: {
            presigned_acceptance: {
              acceptance_token: 'acc_tok_3',
              permalink: 'https://sandbox.gateway.test/terms.pdf',
            },
            presigned_personal_data_auth: {
              acceptance_token: 'pda_tok_3',
              permalink: 'https://sandbox.gateway.test/privacy.pdf',
            },
          },
        });
      }
      if (url.startsWith('/api/stock')) {
        return jsonResponse([{ productId: 'prod-1', available: 4 }]);
      }
      if (url === 'https://sandbox.gateway.test/v1/tokens/cards') {
        return jsonResponse(
          { data: { id: 'tok_409', brand: 'VISA', last_four: '4242' } },
          201,
        );
      }
      if (url === '/api/customers') {
        return jsonResponse({
          id: 'cust-1',
          email: 'ada@example.com',
          fullName: 'Ada Lovelace',
          phone: '3001234567',
        });
      }
      if (url === '/api/transactions' && init?.method === 'POST') {
        return jsonResponse(
          {
            error: {
              code: 'INSUFFICIENT_STOCK',
              message: 'Not enough stock for Ceramic Pour-Over Dripper.',
              details: [{ productId: 'prod-1', requested: 2, available: 1 }],
            },
          },
          409,
        );
      }
      return jsonResponse({}, 404);
    }) as typeof fetch;

    const { store } = renderCheckoutFlow();
    await fillValidCheckoutForm(user);

    await user.click(await screen.findByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Pay' }));

    await waitFor(() => expect(selectCheckoutStep(store.getState())).toBe('idle'));
    expect(selectProductById(store.getState(), 'prod-1')?.stock).toBe(1);
    expect(selectStockAlertMessage(store.getState())).toBe(
      'Not enough stock for Ceramic Pour-Over Dripper.',
    );
  });

  it('shows timeout state when transaction remains PENDING and resumes polling on demand', async () => {
    const user = userEvent.setup();
    let pollCalls = 0;

    globalThis.fetch = jest.fn((input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/pricing') {
        return jsonResponse({
          baseFeeInCents: 200_000,
          deliveryFeeInCents: 800_000,
          minimumTotalInCents: 150_000,
          currency: 'COP',
        });
      }
      if (url === 'https://sandbox.gateway.test/v1/merchants/pub_test_key') {
        return jsonResponse({
          data: {
            presigned_acceptance: {
              acceptance_token: 'acc_tok_4',
              permalink: 'https://sandbox.gateway.test/terms.pdf',
            },
            presigned_personal_data_auth: {
              acceptance_token: 'pda_tok_4',
              permalink: 'https://sandbox.gateway.test/privacy.pdf',
            },
          },
        });
      }
      if (url.startsWith('/api/stock')) {
        return jsonResponse([{ productId: 'prod-1', available: 4 }]);
      }
      if (url === 'https://sandbox.gateway.test/v1/tokens/cards') {
        return jsonResponse(
          { data: { id: 'tok_slow', brand: 'VISA', last_four: '4242' } },
          201,
        );
      }
      if (url === '/api/customers') {
        return jsonResponse({
          id: 'cust-1',
          email: 'ada@example.com',
          fullName: 'Ada Lovelace',
          phone: '3001234567',
        });
      }
      if (url === '/api/transactions' && init?.method === 'POST') {
        return jsonResponse(makeTransaction('PENDING'), 201);
      }
      if (url === '/api/transactions/tx-100') {
        pollCalls += 1;
        return jsonResponse(makeTransaction(pollCalls <= 2 ? 'PENDING' : 'APPROVED'));
      }
      return jsonResponse({}, 404);
    }) as typeof fetch;

    renderCheckoutFlow(2);
    await fillValidCheckoutForm(user);

    await user.click(await screen.findByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Pay' }));

    expect(
      await screen.findByRole('heading', { name: 'Payment still processing' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Check status again' }));
    expect(await screen.findByRole('heading', { name: 'Payment approved' })).toBeInTheDocument();
  });

  it('surfaces gateway card tokenization errors cleanly on the result screen', async () => {
    const user = userEvent.setup();

    globalThis.fetch = jest.fn((input: string | URL | Request) => {
      const url = String(input);
      if (url === '/api/pricing') {
        return jsonResponse({
          baseFeeInCents: 200_000,
          deliveryFeeInCents: 800_000,
          minimumTotalInCents: 150_000,
          currency: 'COP',
        });
      }
      if (url === 'https://sandbox.gateway.test/v1/merchants/pub_test_key') {
        return jsonResponse({
          data: {
            presigned_acceptance: {
              acceptance_token: 'acc_tok_5',
              permalink: 'https://sandbox.gateway.test/terms.pdf',
            },
            presigned_personal_data_auth: {
              acceptance_token: 'pda_tok_5',
              permalink: 'https://sandbox.gateway.test/privacy.pdf',
            },
          },
        });
      }
      if (url.startsWith('/api/stock')) {
        return jsonResponse([{ productId: 'prod-1', available: 4 }]);
      }
      if (url === 'https://sandbox.gateway.test/v1/tokens/cards') {
        return jsonResponse(
          { error: { reason: 'Card not supported in sandbox.' } },
          422,
        );
      }
      return jsonResponse({}, 404);
    }) as typeof fetch;

    renderCheckoutFlow();
    await fillValidCheckoutForm(user);

    await user.click(await screen.findByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Pay' }));

    expect(await screen.findByRole('heading', { name: 'Payment error' })).toBeInTheDocument();
    expect(screen.getByText('Card not supported in sandbox.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try another card' }));
    expect(screen.getByRole('heading', { name: 'Card & delivery details' })).toBeInTheDocument();
  });

  it('aborts before tokenizing if stock drops right before paying in the summary backdrop', async () => {
    const user = userEvent.setup();

    const fetchMock = jest.fn((input: string | URL | Request) => {
      const url = String(input);
      if (url === '/api/pricing') {
        return jsonResponse({
          baseFeeInCents: 200_000,
          deliveryFeeInCents: 800_000,
          minimumTotalInCents: 150_000,
          currency: 'COP',
        });
      }
      if (url === 'https://sandbox.gateway.test/v1/merchants/pub_test_key') {
        return jsonResponse({
          data: {
            presigned_acceptance: {
              acceptance_token: 'acc_tok_6',
              permalink: 'https://sandbox.gateway.test/terms.pdf',
            },
            presigned_personal_data_auth: {
              acceptance_token: 'pda_tok_6',
              permalink: 'https://sandbox.gateway.test/privacy.pdf',
            },
          },
        });
      }
      if (url.startsWith('/api/stock')) {
        return jsonResponse([{ productId: 'prod-1', available: 0 }]);
      }
      return jsonResponse({}, 404);
    });
    globalThis.fetch = fetchMock as typeof fetch;

    const { store } = renderCheckoutFlow();
    await fillValidCheckoutForm(user);

    await user.click(await screen.findByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Pay' }));

    await waitFor(() => expect(selectCheckoutStep(store.getState())).toBe('idle'));
    expect(selectStockAlertMessage(store.getState())).toMatch(/no longer have enough stock/i);
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).includes('/tokens/cards')),
    ).toBe(false);
  });

  it('restores customer/delivery data after refresh from summary without persisting card secrets and keeps the same Idempotency-Key', async () => {
    const user = userEvent.setup();

    globalThis.fetch = jest.fn((input: string | URL | Request) => {
      const url = String(input);
      if (url === '/api/pricing') {
        return jsonResponse({
          baseFeeInCents: 200_000,
          deliveryFeeInCents: 800_000,
          minimumTotalInCents: 150_000,
          currency: 'COP',
        });
      }
      if (url === 'https://sandbox.gateway.test/v1/merchants/pub_test_key') {
        return jsonResponse({
          data: {
            presigned_acceptance: {
              acceptance_token: 'acc_tok_reload',
              permalink: 'https://sandbox.gateway.test/terms.pdf',
            },
            presigned_personal_data_auth: {
              acceptance_token: 'pda_tok_reload',
              permalink: 'https://sandbox.gateway.test/privacy.pdf',
            },
          },
        });
      }
      if (url === '/api/products') {
        return jsonResponse(sampleProducts);
      }
      return jsonResponse({}, 404);
    }) as typeof fetch;

    const firstStore = setupStore({
      catalog: {
        items: sampleProducts,
        status: 'succeeded',
        error: null,
        detailProductId: null,
        detailStatus: 'idle',
        detailError: null,
        detailErrorCode: null,
      },
      cart: {
        items: [{ productId: 'prod-1', quantity: 2 }],
      },
    });
    const unsubFirst = subscribeToPersistence(firstStore);
    firstStore.dispatch(openCheckoutForm());

    const firstRender = renderWithProviders(
      <Routes>
        <Route path="/cart" element={<CheckoutFlow pollIntervalMs={10} maxPollAttempts={3} />} />
      </Routes>,
      { route: '/cart', store: firstStore },
    );

    await fillValidCheckoutForm(user);
    expect(await screen.findByRole('heading', { name: 'Confirm your order' })).toBeInTheDocument();

    const originalIdempotencyKey = selectCheckoutIdempotencyKey(firstStore.getState());
    expect(originalIdempotencyKey).toBeTruthy();

    // Assert persisted JSON never contains PAN, CVC, or expiry.
    const storedJson = window.localStorage.getItem(PERSISTENCE_STORAGE_KEY);
    expect(storedJson).not.toBeNull();
    expect(storedJson).not.toContain('4242424242424242');
    expect(storedJson).not.toContain('987');
    expect(storedJson).not.toContain('08/29');
    expect(storedJson).not.toContain('0829');

    // Simulate a full browser page reload: unmount tree and boot a fresh store from localStorage.
    unsubFirst();
    firstRender.unmount();

    const reloadedStore = setupStore(loadPersistedState());
    const unsubReloaded = subscribeToPersistence(reloadedStore);

    renderWithProviders(
      <Routes>
        <Route path="/cart" element={<CheckoutFlow pollIntervalMs={10} maxPollAttempts={3} />} />
      </Routes>,
      { route: '/cart', store: reloadedStore },
    );

    expect(screen.getByRole('heading', { name: 'Card & delivery details' })).toBeInTheDocument();
    expect(screen.getByText(/please enter your card details again/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Card number')).toHaveValue('');
    expect(screen.getByLabelText('Expiration (MM/YY)')).toHaveValue('');
    expect(screen.getByLabelText('Security code (CVC)')).toHaveValue('');
    expect(screen.getByLabelText('Email address')).toHaveValue('ada@example.com');
    expect(screen.getByLabelText('Street address')).toHaveValue('Carrera 7 # 71-21');
    expect(selectCartItems(reloadedStore.getState())).toEqual([
      { productId: 'prod-1', quantity: 2 },
    ]);

    // Re-enter only card fields and continue to summary; the same Idempotency-Key is preserved.
    fireEvent.change(screen.getByLabelText('Card number'), {
      target: { value: '4242424242424242' },
    });
    fireEvent.change(screen.getByLabelText('Expiration (MM/YY)'), { target: { value: '0829' } });
    fireEvent.change(screen.getByLabelText('Security code (CVC)'), { target: { value: '987' } });
    fireEvent.change(screen.getByLabelText('Cardholder name'), {
      target: { value: 'Ada Lovelace' },
    });
    await user.click(screen.getByRole('button', { name: 'Continue to summary' }));

    expect(await screen.findByRole('heading', { name: 'Confirm your order' })).toBeInTheDocument();
    expect(selectCheckoutIdempotencyKey(reloadedStore.getState())).toBe(originalIdempotencyKey);

    unsubReloaded();
  });

  it('resumes polling GET /api/transactions/:id after reload without creating a second payment and clears persisted state on approval', async () => {
    const user = userEvent.setup();
    let allowApproval = false;

    const fetchMock = jest.fn((input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/pricing') {
        return jsonResponse({
          baseFeeInCents: 200_000,
          deliveryFeeInCents: 800_000,
          minimumTotalInCents: 150_000,
          currency: 'COP',
        });
      }
      if (url === 'https://sandbox.gateway.test/v1/merchants/pub_test_key') {
        return jsonResponse({
          data: {
            presigned_acceptance: {
              acceptance_token: 'acc_tok_poll',
              permalink: 'https://sandbox.gateway.test/terms.pdf',
            },
            presigned_personal_data_auth: {
              acceptance_token: 'pda_tok_poll',
              permalink: 'https://sandbox.gateway.test/privacy.pdf',
            },
          },
        });
      }
      if (url.startsWith('/api/stock')) {
        return jsonResponse([{ productId: 'prod-1', available: 4 }]);
      }
      if (url === 'https://sandbox.gateway.test/v1/tokens/cards') {
        return jsonResponse(
          { data: { id: 'tok_pending', brand: 'VISA', last_four: '4242' } },
          201,
        );
      }
      if (url === '/api/customers') {
        return jsonResponse(
          { id: 'cust-1', email: 'ada@example.com', fullName: 'Ada Lovelace', phone: '3001234567' },
          201,
        );
      }
      if (url === '/api/transactions' && init?.method === 'POST') {
        return jsonResponse(makeTransaction('PENDING'), 201);
      }
      if (url === '/api/transactions/tx-100') {
        return jsonResponse(makeTransaction(allowApproval ? 'APPROVED' : 'PENDING'));
      }
      return jsonResponse({}, 404);
    });
    globalThis.fetch = fetchMock as typeof fetch;

    const firstStore = setupStore({
      catalog: {
        items: sampleProducts,
        status: 'succeeded',
        error: null,
        detailProductId: null,
        detailStatus: 'idle',
        detailError: null,
        detailErrorCode: null,
      },
      cart: {
        items: [{ productId: 'prod-1', quantity: 2 }],
      },
    });
    const unsubFirst = subscribeToPersistence(firstStore);
    firstStore.dispatch(openCheckoutForm());

    const firstRender = renderWithProviders(
      <Routes>
        <Route path="/cart" element={<CheckoutFlow pollIntervalMs={50} maxPollAttempts={5} />} />
      </Routes>,
      { route: '/cart', store: firstStore },
    );

    await fillValidCheckoutForm(user);
    await user.click(await screen.findByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Pay' }));

    // Wait until the PENDING transaction is stored in Redux and localStorage.
    expect(await screen.findByText('Reference: ORD-2026-100')).toBeInTheDocument();
    const persistedBeforeReload = JSON.parse(
      window.localStorage.getItem(PERSISTENCE_STORAGE_KEY)!,
    );
    expect(persistedBeforeReload.checkout.transactionId).toBe('tx-100');
    expect(persistedBeforeReload.checkout.step).toBe('processing');

    // Simulate reload while PENDING: destroy component tree and create a new store from storage.
    unsubFirst();
    firstRender.unmount();
    fetchMock.mockClear();
    allowApproval = true;

    const reloadedStore = setupStore(loadPersistedState());
    const unsubReloaded = subscribeToPersistence(reloadedStore);

    renderWithProviders(
      <Routes>
        <Route path="/cart" element={<CheckoutFlow pollIntervalMs={50} maxPollAttempts={5} />} />
        <Route path="/" element={<div>Catalog Home</div>} />
      </Routes>,
      { route: '/cart', store: reloadedStore },
    );

    // Resumed polling completes to APPROVED without ever creating a second transaction or token.
    expect(await screen.findByRole('heading', { name: 'Payment approved' })).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url) === '/api/transactions')).toBe(false);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/tokens/cards'))).toBe(false);
    expect(fetchMock.mock.calls.some(([url]) => String(url) === '/api/transactions/tx-100')).toBe(
      true,
    );

    // Cart is emptied immediately on approval and persisted state is cleared before even clicking Back.
    expect(selectCartItems(reloadedStore.getState())).toEqual([]);
    expect(window.localStorage.getItem(PERSISTENCE_STORAGE_KEY)).toBeNull();

    unsubReloaded();
  });

  it('stops resumed polling immediately when GET /api/transactions/:id returns 404', async () => {
    window.localStorage.setItem(
      PERSISTENCE_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        cart: { items: [{ productId: 'prod-1', quantity: 1 }] },
        checkout: {
          step: 'processing',
          idempotencyKey: 'idem-stale',
          transactionId: 'tx-missing',
          customer: { email: 'ada@example.com', fullName: 'Ada Lovelace', phone: '3001234567' },
          delivery: {
            recipientName: 'Ada Lovelace',
            phone: '3001234567',
            addressLine: 'Carrera 7 # 71-21',
            city: 'Bogota',
            region: 'Cundinamarca',
          },
        },
      }),
    );

    globalThis.fetch = jest.fn(() =>
      jsonResponse(
        { error: { code: 'TRANSACTION_NOT_FOUND', message: 'Transaction not found.' } },
        404,
      ),
    ) as typeof fetch;

    const reloadedStore = setupStore(loadPersistedState());
    const unsubscribe = subscribeToPersistence(reloadedStore);

    renderWithProviders(
      <Routes>
        <Route path="/cart" element={<CheckoutFlow pollIntervalMs={10} maxPollAttempts={5} />} />
      </Routes>,
      { route: '/cart', store: reloadedStore },
    );

    expect(await screen.findByRole('heading', { name: 'Payment error' })).toBeInTheDocument();
    expect(screen.getByText('Transaction not found.')).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem(PERSISTENCE_STORAGE_KEY)!).checkout).toBeNull();

    unsubscribe();
  });
});
