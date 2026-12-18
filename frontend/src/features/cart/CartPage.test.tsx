import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../app/testUtils';
import type { Product, StockItem } from '../../services/apiClient';
import { selectCheckoutStep } from '../checkout/checkoutSlice';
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

function mockCartApi(stockResponse: StockItem[] = [
  { productId: 'prod-1', available: 3 },
  { productId: 'prod-2', available: 10 },
]) {
  return jest.fn((input: string | URL | Request) => {
    const url = String(input);
    if (url.startsWith('/api/stock')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(stockResponse),
      } as Response);
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve(products),
    } as Response);
  }) as typeof fetch;
}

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
    globalThis.fetch = mockCartApi();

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

    await waitFor(() =>
      expect(globalThis.fetch).toHaveBeenCalledWith(
        '/api/stock?productIds=prod-1,prod-2',
        expect.any(Object),
      ),
    );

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

  it('fetches catalog products and stock if opened directly with idle catalog', async () => {
    globalThis.fetch = mockCartApi([{ productId: 'prod-1', available: 3 }]);

    renderWithProviders(<CartPage />, {
      preloadedState: {
        cart: {
          items: [{ productId: 'prod-1', quantity: 1 }],
        },
      },
    });

    expect(await screen.findByText('Ceramic Pour-Over Dripper')).toBeInTheDocument();
    expect(globalThis.fetch).toHaveBeenCalledWith(
      '/api/stock?productIds=prod-1',
      expect.any(Object),
    );
  });

  it('shows per-line warnings when stock is insufficient or sold out and lets the user fix them', async () => {
    const user = userEvent.setup();
    globalThis.fetch = mockCartApi([
      { productId: 'prod-1', available: 1 },
      { productId: 'prod-2', available: 0 },
    ]);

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
            { productId: 'prod-1', quantity: 3 },
            { productId: 'prod-2', quantity: 2 },
          ],
        },
      },
    });

    expect(await screen.findByText(/Only 1 unit left in stock/i)).toBeInTheDocument();
    expect(screen.getByText(/Sold out\. Remove this item to continue\./i)).toBeInTheDocument();

    const payButton = screen.getByRole('button', { name: 'Pay with credit card' });
    expect(payButton).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Adjust to 1' }));
    expect(screen.queryByText(/Only 1 unit left in stock/i)).not.toBeInTheDocument();
    expect(payButton).toBeDisabled();

    const removeButtons = screen.getAllByRole('button', { name: 'Remove' });
    await user.click(removeButtons[1]);

    expect(screen.queryByText(/Sold out/i)).not.toBeInTheDocument();
    await waitFor(() => expect(payButton).toBeEnabled());
  });

  it('revalidates stock when the tab becomes visible again', async () => {
    let stockCallCount = 0;
    globalThis.fetch = jest.fn(() => {
      stockCallCount += 1;
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve([{ productId: 'prod-1', available: stockCallCount === 1 ? 3 : 1 }]),
      } as Response);
    }) as typeof fetch;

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
          items: [{ productId: 'prod-1', quantity: 2 }],
        },
      },
    });

    await waitFor(() => expect(stockCallCount).toBe(1));
    expect(screen.queryByText(/Only 1 unit left in stock/i)).not.toBeInTheDocument();

    Object.defineProperty(document, 'visibilityState', {
      value: 'visible',
      configurable: true,
    });
    fireEvent(document, new Event('visibilitychange'));

    expect(await screen.findByText(/Only 1 unit left in stock/i)).toBeInTheDocument();
    expect(stockCallCount).toBe(2);
  });

  it('revalidates stock right before paying and blocks checkout if stock dropped', async () => {
    const user = userEvent.setup();
    let stockCallCount = 0;
    globalThis.fetch = jest.fn(() => {
      stockCallCount += 1;
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve([{ productId: 'prod-1', available: stockCallCount === 1 ? 3 : 1 }]),
      } as Response);
    }) as typeof fetch;

    const { store } = renderWithProviders(<CartPage />, {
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
          items: [{ productId: 'prod-1', quantity: 2 }],
        },
      },
    });

    const payButton = screen.getByRole('button', { name: 'Pay with credit card' });
    await waitFor(() => expect(payButton).toBeEnabled());

    await user.click(payButton);

    expect(
      await screen.findByText(/Stock changed for one or more items/i),
    ).toBeInTheDocument();
    expect(selectCheckoutStep(store.getState())).toBe('idle');
  });

  it('opens the checkout form when pre-pay stock revalidation succeeds', async () => {
    const user = userEvent.setup();
    globalThis.fetch = mockCartApi([{ productId: 'prod-1', available: 3 }]);

    const { store } = renderWithProviders(<CartPage />, {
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
          items: [{ productId: 'prod-1', quantity: 2 }],
        },
      },
    });

    const payButton = screen.getByRole('button', { name: 'Pay with credit card' });
    await waitFor(() => expect(payButton).toBeEnabled());

    await user.click(payButton);

    await waitFor(() => expect(selectCheckoutStep(store.getState())).toBe('form'));
  });
});
