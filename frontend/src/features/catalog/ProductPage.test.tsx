import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import type { RootState } from '../../app/store';
import { renderWithProviders } from '../../app/testUtils';
import type { Product } from '../../services/apiClient';
import { selectCartQuantityByProductId } from '../cart/cartSlice';
import { ProductPage } from './ProductPage';

const dripper: Product = {
  id: 'prod-1',
  name: 'Ceramic Pour-Over Dripper',
  description: 'Handcrafted ceramic dripper for clean coffee extraction.',
  priceInCents: 12_500_000,
  stock: 3,
  imageUrl: '/images/dripper.webp',
};

const soldOutKettle: Product = {
  id: 'prod-2',
  name: 'Gooseneck Kettle',
  description: 'Precision pouring spout.',
  priceInCents: 24_000_000,
  stock: 0,
  imageUrl: '/images/kettle.webp',
};

function renderProductRoute(productId: string, preloadedState?: Partial<RootState>) {
  return renderWithProviders(
    <Routes>
      <Route path="/products/:id" element={<ProductPage />} />
    </Routes>,
    { route: `/products/${productId}`, preloadedState },
  );
}

describe('ProductPage', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('loads a product on direct visit, caps quantity at stock, and adds to cart', async () => {
    const user = userEvent.setup();
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(dripper),
      } as Response),
    ) as typeof fetch;

    const { store } = renderProductRoute('prod-1');

    expect(screen.getByRole('status')).toHaveTextContent('Loading product...');
    expect(await screen.findByRole('heading', { name: dripper.name })).toBeInTheDocument();
    expect(screen.getByText(/\$\s*125\.000/)).toBeInTheDocument();
    expect(screen.getByText('3 units available')).toBeInTheDocument();
    expect(screen.getByText(dripper.description)).toBeInTheDocument();

    const increaseButton = screen.getByRole('button', { name: 'Increase quantity' });
    const decreaseButton = screen.getByRole('button', { name: 'Decrease quantity' });
    const quantityInput = screen.getByLabelText('Quantity') as HTMLInputElement;

    expect(decreaseButton).toBeDisabled();
    await user.click(increaseButton);
    await user.click(increaseButton);
    expect(quantityInput.value).toBe('3');
    expect(increaseButton).toBeDisabled();

    await user.click(decreaseButton);
    expect(quantityInput.value).toBe('2');

    await user.click(screen.getByRole('button', { name: 'Add to cart' }));

    expect(selectCartQuantityByProductId(store.getState(), 'prod-1')).toBe(2);
    expect(screen.getByRole('status')).toHaveTextContent('Added to cart.');
    expect(screen.getByText('2 in cart (1 more available to add)')).toBeInTheDocument();

    // Adding the final remaining unit switches the controls to the max-in-cart state.
    await user.click(screen.getByRole('button', { name: 'Add to cart' }));
    expect(selectCartQuantityByProductId(store.getState(), 'prod-1')).toBe(3);
    expect(screen.getByRole('button', { name: 'Max stock in cart' })).toBeDisabled();
  });

  it('clamps manually typed quantities between 1 and available stock', async () => {
    const user = userEvent.setup();
    renderProductRoute('prod-1', {
      catalog: {
        items: [dripper],
        status: 'succeeded',
        error: null,
        detailProductId: null,
        detailStatus: 'idle',
        detailError: null,
        detailErrorCode: null,
      },
    });

    const input = screen.getByLabelText('Quantity') as HTMLInputElement;
    await user.clear(input);
    expect(input.value).toBe('1');

    await user.type(input, '9');
    expect(input.value).toBe('3');
  });

  it('prevents adding an out-of-stock product', () => {
    renderProductRoute('prod-2', {
      catalog: {
        items: [soldOutKettle],
        status: 'succeeded',
        error: null,
        detailProductId: null,
        detailStatus: 'idle',
        detailError: null,
        detailErrorCode: null,
      },
    });

    expect(screen.getByText('This product is currently out of stock.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Out of stock' })).toBeDisabled();
    expect(screen.queryByLabelText('Quantity')).not.toBeInTheDocument();
  });

  it('shows a not-found state when the backend returns PRODUCT_NOT_FOUND', async () => {
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        json: () =>
          Promise.resolve({
            error: { code: 'PRODUCT_NOT_FOUND', message: 'Product not found' },
          }),
      } as Response),
    ) as typeof fetch;

    renderProductRoute('unknown-id');

    expect(await screen.findByRole('heading', { name: 'Product not found' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('shows an error alert with retry when loading fails due to a transient error', async () => {
    const user = userEvent.setup();
    globalThis.fetch = jest
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.resolve(dripper),
      } as Response) as typeof fetch;

    renderProductRoute('prod-1');

    expect(await screen.findByRole('heading', { name: 'Could not load product' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: dripper.name })).toBeInTheDocument();
  });
});
