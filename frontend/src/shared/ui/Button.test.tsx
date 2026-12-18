import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Button } from './Button';

describe('Button', () => {
  it('renders a semantic button defaulting to type="button"', async () => {
    const user = userEvent.setup();
    const onClick = jest.fn();

    render(<Button onClick={onClick}>Add to cart</Button>);

    const button = screen.getByRole('button', { name: 'Add to cart' });
    expect(button).toHaveAttribute('type', 'button');

    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('supports secondary, fullWidth, custom className, and disabled state', () => {
    render(
      <Button variant="secondary" fullWidth className="extra" disabled>
        Out of stock
      </Button>,
    );

    const button = screen.getByRole('button', { name: 'Out of stock' });
    expect(button).toBeDisabled();
    expect(button.className).toContain('secondary');
    expect(button.className).toContain('fullWidth');
    expect(button.className).toContain('extra');
  });
});
