import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CardDeliveryModal } from './CardDeliveryModal';
import { emptyCustomer, emptyDelivery } from './checkoutSlice';

const emptyCard = {
  number: '',
  expiry: '',
  cvc: '',
  cardHolder: '',
  installments: 1,
};

describe('CardDeliveryModal', () => {
  it('detects VISA and MasterCard brands live and shows accessible validation errors', async () => {
    const user = userEvent.setup();
    const onSubmit = jest.fn();
    const onClose = jest.fn();

    render(
      <CardDeliveryModal
        initialCard={emptyCard}
        initialCustomer={emptyCustomer}
        initialDelivery={emptyDelivery}
        onClose={onClose}
        onSubmit={onSubmit}
      />,
    );

    const cardInput = screen.getByLabelText('Card number');
    await user.type(cardInput, '4242');
    expect(screen.getByRole('img', { name: 'VISA' })).toBeInTheDocument();

    await user.clear(cardInput);
    await user.type(cardInput, '5555');
    expect(screen.getByRole('img', { name: 'MasterCard' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Continue to summary' }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('Enter a valid card number.')).toBeInTheDocument();
    expect(screen.getByText(/Use MM\/YY format/i)).toBeInTheDocument();
    expect(screen.getByText(/Enter a 3 or 4 digit security code/i)).toBeInTheDocument();
    expect(screen.getByText(/Enter the cardholder name/i)).toBeInTheDocument();
    expect(screen.getByText(/Enter a valid email address/i)).toBeInTheDocument();
    expect(cardInput).toHaveAttribute('aria-invalid', 'true');
  });

  it('submits valid card, customer, and delivery details and supports copying customer contact', async () => {
    const user = userEvent.setup();
    const onSubmit = jest.fn();
    const onClose = jest.fn();

    render(
      <CardDeliveryModal
        initialCard={emptyCard}
        initialCustomer={emptyCustomer}
        initialDelivery={emptyDelivery}
        onClose={onClose}
        onSubmit={onSubmit}
      />,
    );

    fireEvent.change(screen.getByLabelText('Card number'), {
      target: { value: '4242424242424242' },
    });
    fireEvent.change(screen.getByLabelText('Expiration (MM/YY)'), { target: { value: '0829' } });
    fireEvent.change(screen.getByLabelText('Security code (CVC)'), { target: { value: '123' } });
    fireEvent.change(screen.getByLabelText('Cardholder name'), {
      target: { value: 'Ada Lovelace' },
    });
    await user.selectOptions(screen.getByLabelText('Installments'), '3');

    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'ada@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Ada Lovelace' } });
    fireEvent.change(screen.getByLabelText('Mobile phone'), { target: { value: '3001234567' } });

    await user.click(screen.getByRole('button', { name: 'Use customer contact' }));
    expect(screen.getByLabelText('Recipient name')).toHaveValue('Ada Lovelace');
    expect(screen.getByLabelText('Delivery phone')).toHaveValue('3001234567');

    fireEvent.change(screen.getByLabelText('Street address'), {
      target: { value: 'Carrera 7 # 71-21' },
    });
    fireEvent.change(screen.getByLabelText('City'), { target: { value: 'Bogota' } });
    fireEvent.change(screen.getByLabelText('Department / Region'), {
      target: { value: 'Cundinamarca' },
    });

    await user.click(screen.getByRole('button', { name: 'Continue to summary' }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        card: expect.objectContaining({
          brand: 'VISA',
          lastFour: '4242',
          expMonth: '08',
          expYear: '29',
          installments: 3,
        }),
        customer: {
          email: 'ada@example.com',
          fullName: 'Ada Lovelace',
          phone: '3001234567',
        },
        delivery: {
          recipientName: 'Ada Lovelace',
          phone: '3001234567',
          addressLine: 'Carrera 7 # 71-21',
          city: 'Bogota',
          region: 'Cundinamarca',
        },
      }),
    );
  });

  it('closes when pressing Escape or clicking Cancel', async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();

    render(
      <CardDeliveryModal
        initialCard={emptyCard}
        initialCustomer={emptyCustomer}
        initialDelivery={emptyDelivery}
        onClose={onClose}
        onSubmit={jest.fn()}
      />,
    );

    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('traps Tab focus inside the checkout dialog', async () => {
    const user = userEvent.setup();
    render(
      <div>
        <button type="button">Outside trigger</button>
        <CardDeliveryModal
          initialCard={emptyCard}
          initialCustomer={emptyCustomer}
          initialDelivery={emptyDelivery}
          onClose={jest.fn()}
          onSubmit={jest.fn()}
        />
      </div>,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Shift+Tab from the first focusable control wraps to the last focusable button inside the dialog.
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Continue to summary' })).toHaveFocus();
  });

  it('shows the card reentry notice when restored and only emits draft changes for non-sensitive fields', () => {
    const onDraftChange = jest.fn();

    render(
      <CardDeliveryModal
        initialCard={emptyCard}
        initialCustomer={emptyCustomer}
        initialDelivery={emptyDelivery}
        showCardReentryNotice={true}
        onDraftChange={onDraftChange}
        onClose={jest.fn()}
        onSubmit={jest.fn()}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent(
      /please enter your card details again/i,
    );

    // Card edits must never invoke onDraftChange.
    fireEvent.change(screen.getByLabelText('Card number'), {
      target: { value: '4242424242424242' },
    });
    fireEvent.change(screen.getByLabelText('Expiration (MM/YY)'), { target: { value: '0829' } });
    fireEvent.change(screen.getByLabelText('Security code (CVC)'), { target: { value: '987' } });
    expect(onDraftChange).not.toHaveBeenCalled();

    // Non-sensitive customer and delivery edits emit drafts.
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'ada@example.com' },
    });
    fireEvent.change(screen.getByLabelText('City'), { target: { value: 'Medellin' } });

    expect(onDraftChange).toHaveBeenCalledTimes(2);
    expect(onDraftChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        customer: expect.objectContaining({ email: 'ada@example.com' }),
        delivery: expect.objectContaining({ city: 'Medellin' }),
      }),
    );
  });
});
