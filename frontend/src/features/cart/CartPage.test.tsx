import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../app/testUtils';
import type { Product } from '../../services/apiClient';
import { CartPage } from './CartPage';

const products: Product[] = [
  {
    id: 'prod-1',
    name: 'Ceramic Pour-Over Dripper',
    description: 'Handcrafted dripper.',
    priceInCents: 12_500_000,
    stock: 3,
    imageUrl: '/images/dripper.webp',
  },
  {
    id: 'prod-2',
    name: 'Paper Filters',
    description: 'Pack of 100.',
    priceInCents: 2_500_000,
    stock: 10,
    imageUrl: '/images/filters.webp',
  },
];

describe('CartPage', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders an empty state when there are no items', () => {
    renderWithProviders(<CartPage />);

    expect(screen.getByText('Your shopping cart is empty.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse catalog' })).toHaveAttribute('href', '/');
  });

  it('lists cart lines, updates quantities within stock, removes items, and updates subtotal', async () => {
    const user = userEvent.setup();
    renderWithProviders(<CartPage />, {
      preloadedState: {
        catalog: {
          items: products,
          status: 'succeeded',
          error: null,
          detailProductId: null,
          detailStatus: 'idle',
          detailError: null,
          detailErrorCode: null,
        },
        cart: {
          items: [
            { productId: 'prod-1', quantity: 2 },
            { productId: 'prod-2', quantity: 1 },
          ],
        },
      },
    });

    expect(screen.getByText('Ceramic Pour-Over Dripper')).toBeInTheDocument();
    expect(screen.getByText('Paper Filters')).toBeInTheDocument();
    expect(screen.getByText('3 items')).toBeInTheDocument();
    expect(screen.getByText(/\$\s*275\.000/)).toBeInTheDocument();

    const increaseDripper = screen.getByRole('button', {
      name: 'Increase quantity of Ceramic Pour-Over Dripper',
    });
    await user.click(increaseDripper);
    expect(increaseDripper).toBeDisabled();
    expect(screen.getByText(/\$\s*400\.000/)).toBeInTheDocument();

    const decreaseDripper = screen.getByRole('button', {
      name: 'Decrease quantity of Ceramic Pour-Over Dripper',
    });
    await user.click(decreaseDripper);
    expect(screen.getByText(/\$\s*275\.000/)).toBeInTheDocument();

    const removeButtons = screen.getAllByRole('button', { name: 'Remove' });
    await user.click(removeButtons[0]);

    expect(screen.queryByText('Ceramic Pour-Over Dripper')).not.toBeInTheDocument();
    expect(screen.getByText('1 item')).toBeInTheDocument();
  });

  it('fetches catalog products if opened directly with cart lines and idle catalog', async () => {
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(products),
      } as Response),
    ) as typeof fetch;

    renderWithProviders(<CartPage />, {
      preloadedState: {
        cart: {
          items: [{ productId: 'prod-1', quantity: 1 }],
        },
      },
    });

    expect(await screen.findByText('Ceramic Pour-Over Dripper')).toBeInTheDocument();
  });
});
