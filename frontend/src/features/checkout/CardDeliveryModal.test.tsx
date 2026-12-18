import { render, screen } from '@testing-library/react';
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

    await user.type(screen.getByLabelText('Card number'), '4242424242424242');
    await user.type(screen.getByLabelText('Expiration (MM/YY)'), '0829');
    await user.type(screen.getByLabelText('Security code (CVC)'), '123');
    await user.type(screen.getByLabelText('Cardholder name'), 'Ada Lovelace');
    await user.selectOptions(screen.getByLabelText('Installments'), '3');

    await user.type(screen.getByLabelText('Email address'), 'ada@example.com');
    await user.type(screen.getByLabelText('Full name'), 'Ada Lovelace');
    await user.type(screen.getByLabelText('Mobile phone'), '3001234567');

    await user.click(screen.getByRole('button', { name: 'Use customer contact' }));
    expect(screen.getByLabelText('Recipient name')).toHaveValue('Ada Lovelace');
    expect(screen.getByLabelText('Delivery phone')).toHaveValue('3001234567');

    await user.type(screen.getByLabelText('Street address'), 'Carrera 7 # 71-21');
    await user.type(screen.getByLabelText('City'), 'Bogota');
    await user.type(screen.getByLabelText('Department / Region'), 'Cundinamarca');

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
});
