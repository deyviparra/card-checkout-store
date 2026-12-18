import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TransactionView } from '../../services/apiClient';
import { PaymentStatusBackdrop } from './PaymentStatusBackdrop';

const baseTx: TransactionView = {
  id: 'tx-1',
  reference: 'ORD-999',
  status: 'PENDING',
  items: [{ productId: 'prod-1', quantity: 1, unitPriceInCents: 12_500_000 }],
  subtotalInCents: 12_500_000,
  baseFeeInCents: 200_000,
  deliveryFeeInCents: 800_000,
  totalInCents: 13_500_000,
  currency: 'COP',
  card: { brand: 'VISA', lastFour: '4242' },
  statusMessage: null,
  createdAt: '2026-12-18T00:00:00Z',
  finalizedAt: null,
  delivery: {
    id: 'del-1',
    status: 'PENDING',
    recipientName: 'Ada Lovelace',
    phone: '3001234567',
    addressLine: 'Carrera 7 # 71-21',
    city: 'Bogota',
    region: 'Cundinamarca',
  },
};

describe('PaymentStatusBackdrop', () => {
  it('renders processing status with live reference', () => {
    render(
      <PaymentStatusBackdrop
        step="processing"
        transaction={baseTx}
        error={null}
        pollingTimedOut={false}
        onCheckStatusAgain={jest.fn()}
        onTryAnotherCard={jest.fn()}
        onBackToCatalog={jest.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Processing your payment' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByText('Reference: ORD-999')).toBeInTheDocument();
  });

  it('renders approved, declined, voided, error, and pending timeout outcomes with actions', async () => {
    const user = userEvent.setup();
    const onBackToCatalog = jest.fn();
    const onTryAnotherCard = jest.fn();
    const onCheckStatusAgain = jest.fn();

    const { rerender } = render(
      <PaymentStatusBackdrop
        step="result"
        transaction={{ ...baseTx, status: 'APPROVED' }}
        error={null}
        pollingTimedOut={false}
        onCheckStatusAgain={onCheckStatusAgain}
        onTryAnotherCard={onTryAnotherCard}
        onBackToCatalog={onBackToCatalog}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Payment approved' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByText(/Ada Lovelace, Carrera 7 # 71-21/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to catalog' }));
    expect(onBackToCatalog).toHaveBeenCalledTimes(1);

    rerender(
      <PaymentStatusBackdrop
        step="result"
        transaction={{
          ...baseTx,
          status: 'DECLINED',
          statusMessage: 'Transaction was declined (Sandbox)',
        }}
        error={null}
        pollingTimedOut={false}
        onCheckStatusAgain={onCheckStatusAgain}
        onTryAnotherCard={onTryAnotherCard}
        onBackToCatalog={onBackToCatalog}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Payment declined' })).toBeInTheDocument();
    expect(screen.getByText('Transaction was declined (Sandbox)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try another card' }));
    expect(onTryAnotherCard).toHaveBeenCalledTimes(1);

    rerender(
      <PaymentStatusBackdrop
        step="result"
        transaction={{ ...baseTx, status: 'VOIDED' }}
        error={null}
        pollingTimedOut={false}
        onCheckStatusAgain={onCheckStatusAgain}
        onTryAnotherCard={onTryAnotherCard}
        onBackToCatalog={onBackToCatalog}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Payment voided' })).toBeInTheDocument();

    rerender(
      <PaymentStatusBackdrop
        step="result"
        transaction={baseTx}
        error={null}
        pollingTimedOut={true}
        onCheckStatusAgain={onCheckStatusAgain}
        onTryAnotherCard={onTryAnotherCard}
        onBackToCatalog={onBackToCatalog}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Payment still processing' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Check status again' }));
    expect(onCheckStatusAgain).toHaveBeenCalledTimes(1);

    rerender(
      <PaymentStatusBackdrop
        step="result"
        transaction={null}
        error={null}
        pollingTimedOut={true}
        onCheckStatusAgain={onCheckStatusAgain}
        onTryAnotherCard={onTryAnotherCard}
        onBackToCatalog={onBackToCatalog}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Payment still processing' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check status again' })).toBeInTheDocument();

    rerender(
      <PaymentStatusBackdrop
        step="result"
        transaction={null}
        error="Gateway unavailable"
        pollingTimedOut={false}
        onCheckStatusAgain={onCheckStatusAgain}
        onTryAnotherCard={onTryAnotherCard}
        onBackToCatalog={onBackToCatalog}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Payment error' })).toBeInTheDocument();
    expect(screen.getByText('Gateway unavailable')).toBeInTheDocument();
  });
});
