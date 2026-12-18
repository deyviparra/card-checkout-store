import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App';
import { AppRoutes } from './app/router';
import { renderWithProviders } from './app/testUtils';
import type { Product } from './services/apiClient';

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
});
