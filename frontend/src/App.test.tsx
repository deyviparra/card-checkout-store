import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App';
import { PERSISTENCE_STORAGE_KEY, loadPersistedState } from './app/persistence';
import { AppRoutes } from './app/router';
import { renderWithProviders } from './app/testUtils';
import type { Product, TransactionView } from './services/apiClient';

const sampleProducts: Product[] = [
  {
    id: 'prod-1',
    name: 'Ceramic Pour-Over Dripper',
    description: 'Handcrafted ceramic dripper.',
    priceInCents: 12_500_000,
    stock: 4,
    imageUrl: '/images/dripper.webp',
  },
];

describe('App routing and shell', () => {
  afterEach(() => {
    window.localStorage.clear();
    jest.restoreAllMocks();
  });

  it('renders the catalog shell, navigates to product and cart, and keeps header count in sync', async () => {
    const user = userEvent.setup();
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(sampleProducts),
      } as Response),
    ) as typeof fetch;

    renderWithProviders(<AppRoutes />, { route: '/' });

    expect(screen.getByRole('link', { name: 'Card Checkout Store' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Shopping cart with 0 items' })).toBeInTheDocument();

    await user.click(await screen.findByRole('link', { name: 'Ceramic Pour-Over Dripper' }));
    expect(await screen.findByRole('heading', { name: 'Ceramic Pour-Over Dripper' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add to cart' }));
    expect(screen.getByRole('link', { name: 'Shopping cart with 1 item' })).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Shopping cart with 1 item' }));
    expect(await screen.findByRole('heading', { name: 'Your cart' })).toBeInTheDocument();
    expect(screen.getByText('Ceramic Pour-Over Dripper')).toBeInTheDocument();
  });

  it('renders the 404 page on an unknown route', () => {
    renderWithProviders(<AppRoutes />, { route: '/does-not-exist' });

    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to catalog' })).toHaveAttribute('href', '/');
  });

  it('mounts the root App component cleanly', async () => {
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(sampleProducts),
      } as Response),
    ) as typeof fetch;

    render(<App />);

    expect(screen.getByRole('link', { name: 'Card Checkout Store' })).toBeInTheDocument();
    expect(await screen.findByText('Ceramic Pour-Over Dripper')).toBeInTheDocument();
  });

  it('resumes a persisted pending transaction even when the user reloads on the catalog route', async () => {
    window.localStorage.setItem(
      PERSISTENCE_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        cart: { items: [{ productId: 'prod-1', quantity: 1 }] },
        checkout: {
          step: 'processing',
          idempotencyKey: 'idem-catalog-reload',
          transactionId: 'tx-catalog-1',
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

    const approvedTx: TransactionView = {
      id: 'tx-catalog-1',
      reference: 'ORD-2026-901',
      status: 'APPROVED',
      items: [{ productId: 'prod-1', quantity: 1, unitPriceInCents: 12_500_000 }],
      subtotalInCents: 12_500_000,
      baseFeeInCents: 200_000,
      deliveryFeeInCents: 800_000,
      totalInCents: 13_500_000,
      currency: 'COP',
      card: { brand: 'VISA', lastFour: '4242' },
      statusMessage: null,
      createdAt: '2026-12-18T00:00:00Z',
      finalizedAt: '2026-12-18T00:00:05Z',
      delivery: {
        id: 'del-901',
        status: 'SCHEDULED',
        recipientName: 'Ada Lovelace',
        phone: '3001234567',
        addressLine: 'Carrera 7 # 71-21',
        city: 'Bogota',
        region: 'Cundinamarca',
      },
    };

    globalThis.fetch = jest.fn((input: string | URL | Request) => {
      const url = String(input);
      if (url === '/api/transactions/tx-catalog-1') {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(approvedTx),
        } as Response);
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(sampleProducts),
      } as Response);
    }) as typeof fetch;

    renderWithProviders(<AppRoutes />, {
      route: '/',
      preloadedState: loadPersistedState(),
    });

    expect(await screen.findByRole('heading', { name: 'Payment approved' })).toBeInTheDocument();
    expect(screen.getByText('ORD-2026-901')).toBeInTheDocument();
  });
});
