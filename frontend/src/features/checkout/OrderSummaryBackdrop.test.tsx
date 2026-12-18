import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EnrichedCartLine } from '../cart/cartSlice';
import { OrderSummaryBackdrop } from './OrderSummaryBackdrop';

const lines: EnrichedCartLine[] = [
  {
    productId: 'prod-1',
    quantity: 2,
    lineTotalInCents: 25_000_000,
    product: {
      id: 'prod-1',
      name: 'Ceramic Dripper',
      description: 'Handcrafted.',
      priceInCents: 12_500_000,
      stock: 5,
      imageUrl: '/images/dripper.webp',
    },
  },
];

const pricing = {
  baseFeeInCents: 200_000,
  deliveryFeeInCents: 800_000,
  minimumTotalInCents: 150_000,
  currency: 'COP',
};

const acceptance = {
  acceptanceToken: 'acc-jwt',
  acceptancePermalink: 'https://sandbox.example/terms.pdf',
  personalDataAuthToken: 'pda-jwt',
  personalDataAuthPermalink: 'https://sandbox.example/privacy.pdf',
};

const baseProps = {
  lines,
  subtotalInCents: 25_000_000,
  pricing,
  pricingStatus: 'succeeded' as const,
  pricingError: null,
  acceptance,
  acceptanceStatus: 'succeeded' as const,
  acceptanceError: null,
  cardSummary: { brand: 'VISA' as const, lastFour: '4242', installments: 1 },
  customer: { email: 'ada@example.com', fullName: 'Ada Lovelace', phone: '3001234567' },
  delivery: {
    recipientName: 'Ada Lovelace',
    phone: '3001234567',
    addressLine: 'Carrera 7 # 71-21',
    city: 'Bogota',
    region: 'Cundinamarca',
  },
  isSubmitting: false,
  onRetryPricing: jest.fn(),
  onRetryAcceptance: jest.fn(),
  onBack: jest.fn(),
  onClose: jest.fn(),
  onConfirmPay: jest.fn(),
};

describe('OrderSummaryBackdrop', () => {
  it('renders lines, fees, total, legal permalinks, and requires acceptance before Pay', async () => {
    const user = userEvent.setup();
    const onConfirmPay = jest.fn();

    render(<OrderSummaryBackdrop {...baseProps} onConfirmPay={onConfirmPay} />);

    expect(screen.getByText('Ceramic Dripper')).toBeInTheDocument();
    expect(screen.getAllByText(/\$\s*250\.000/)).toHaveLength(2);
    expect(screen.getByText(/\$\s*2\.000/)).toBeInTheDocument();
    expect(screen.getByText(/\$\s*8\.000/)).toBeInTheDocument();
    expect(screen.getByText(/\$\s*260\.000/)).toBeInTheDocument();
    expect(screen.getByText(/VISA ending in 4242/)).toBeInTheDocument();

    const termsLink = screen.getByRole('link', { name: 'terms and conditions' });
    const privacyLink = screen.getByRole('link', { name: 'personal data authorization' });
    expect(termsLink).toHaveAttribute('href', 'https://sandbox.example/terms.pdf');
    expect(privacyLink).toHaveAttribute('href', 'https://sandbox.example/privacy.pdf');

    const payButton = screen.getByRole('button', { name: 'Pay' });
    expect(payButton).toBeDisabled();

    await user.click(screen.getByRole('checkbox'));
    expect(payButton).toBeEnabled();

    await user.click(payButton);
    expect(onConfirmPay).toHaveBeenCalledTimes(1);
  });

  it('blocks payment when total is below the minimum amount', async () => {
    const user = userEvent.setup();
    render(
      <OrderSummaryBackdrop
        {...baseProps}
        subtotalInCents={50_000}
        pricing={{ ...pricing, baseFeeInCents: 0, deliveryFeeInCents: 0, minimumTotalInCents: 150_000 }}
      />,
    );

    expect(screen.getByText(/minimum total for card payments/i)).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox'));
    expect(screen.getByRole('button', { name: 'Pay' })).toBeDisabled();
  });

  it('renders retry actions when pricing or gateway acceptance fails to load', async () => {
    const user = userEvent.setup();
    const onRetryPricing = jest.fn();
    const onRetryAcceptance = jest.fn();

    render(
      <OrderSummaryBackdrop
        {...baseProps}
        pricing={null}
        pricingStatus="failed"
        pricingError="Pricing unavailable"
        acceptance={null}
        acceptanceStatus="failed"
        acceptanceError="Terms unavailable"
        onRetryPricing={onRetryPricing}
        onRetryAcceptance={onRetryAcceptance}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Retry fees' }));
    await user.click(screen.getByRole('button', { name: 'Retry terms' }));

    expect(onRetryPricing).toHaveBeenCalledTimes(1);
    expect(onRetryAcceptance).toHaveBeenCalledTimes(1);
  });
});
