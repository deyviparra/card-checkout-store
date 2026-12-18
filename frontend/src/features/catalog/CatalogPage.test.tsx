import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../app/testUtils';
import type { Product } from '../../services/apiClient';
import { selectCartItemCount } from '../cart/cartSlice';
import { CatalogPage } from './CatalogPage';

const sampleProducts: Product[] = [
  {
    id: 'prod-1',
    name: 'Ceramic Pour-Over Dripper',
    description: 'Handcrafted ceramic dripper.',
    priceInCents: 12_500_000,
    stock: 2,
    imageUrl: '/images/dripper.webp',
  },
  {
    id: 'prod-2',
    name: 'Gooseneck Kettle',
    description: 'Matte black pouring kettle.',
    priceInCents: 24_000_000,
    stock: 0,
    imageUrl: '/images/kettle.webp',
  },
  {
    id: 'prod-3',
    name: 'Manual Coffee Grinder',
    description: 'Stainless steel burrs.',
    priceInCents: 18_000_000,
    stock: 1,
    imageUrl: '/images/grinder.webp',
  },
];

describe('CatalogPage', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows loading state and then renders product cards with accessible images and stock', async () => {
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(sampleProducts),
      } as Response),
    ) as typeof fetch;

    renderWithProviders(<CatalogPage />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading products...');

    expect(await screen.findByText('Ceramic Pour-Over Dripper')).toBeInTheDocument();
    expect(screen.getByText('Gooseneck Kettle')).toBeInTheDocument();
    expect(screen.getByText(/\$\s*125\.000/)).toBeInTheDocument();
    expect(screen.getByText('2 available')).toBeInTheDocument();
    expect(screen.getByText('1 available')).toBeInTheDocument();

    const dripperImage = screen.getByAltText('Ceramic Pour-Over Dripper');
    expect(dripperImage).toHaveAttribute('loading', 'lazy');
    expect(dripperImage).toHaveAttribute('width', '400');
    expect(dripperImage).toHaveAttribute('height', '300');

    const kettleCard = screen.getByText('Gooseneck Kettle').closest('article');
    expect(kettleCard).not.toBeNull();
    const outOfStockButton = within(kettleCard as HTMLElement).getByRole('button', {
      name: 'Out of stock',
    });
    expect(outOfStockButton).toBeDisabled();
  });

  it('adds an in-stock product to the cart and disables the button once stock limit is reached', async () => {
    const user = userEvent.setup();
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(sampleProducts),
      } as Response),
    ) as typeof fetch;

    const { store } = renderWithProviders(<CatalogPage />);

    const dripperCard = (await screen.findByText('Ceramic Pour-Over Dripper')).closest(
      'article',
    ) as HTMLElement;
    const addButton = within(dripperCard).getByRole('button', { name: 'Add to cart' });
    await user.click(addButton);
    expect(selectCartItemCount(store.getState())).toBe(1);

    await user.click(addButton);
    expect(selectCartItemCount(store.getState())).toBe(2);

    expect(within(dripperCard).getByRole('button', { name: 'Max in cart' })).toBeDisabled();
  });

  it('shows an error alert and retries fetching when the user clicks Try again', async () => {
    const user = userEvent.setup();
    globalThis.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
        json: () =>
          Promise.resolve({
            error: { code: 'UNAVAILABLE', message: 'Catalog temporarily unavailable' },
          }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.resolve([sampleProducts[0]]),
      } as Response) as typeof fetch;

    renderWithProviders(<CatalogPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Catalog temporarily unavailable');

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Ceramic Pour-Over Dripper')).toBeInTheDocument();
  });

  it('renders an empty message when the API returns no products', async () => {
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve([]),
      } as Response),
    ) as typeof fetch;

    renderWithProviders(<CatalogPage />);

    expect(await screen.findByText('No products are available right now.')).toBeInTheDocument();
  });
});
