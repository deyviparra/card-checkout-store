import { useRef, useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useDialogFocusTrap } from './useDialogFocusTrap';

function DialogHarness({
  onEscape,
  empty = false,
}: {
  readonly onEscape?: () => void;
  readonly empty?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open dialog
      </button>
      {open ? (
        <InnerDialog
          dialogRef={dialogRef}
          empty={empty}
          onEscape={() => {
            onEscape?.();
            setOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

function InnerDialog({
  dialogRef,
  empty,
  onEscape,
}: {
  readonly dialogRef: React.RefObject<HTMLDivElement | null>;
  readonly empty: boolean;
  readonly onEscape: () => void;
}) {
  useDialogFocusTrap(dialogRef, { onEscape });
  return (
    <div ref={dialogRef} role="dialog" aria-modal="true" tabIndex={-1}>
      {empty ? (
        <p>Static content only</p>
      ) : (
        <>
          <button type="button">First action</button>
          <button type="button">Last action</button>
        </>
      )}
    </div>
  );
}

describe('useDialogFocusTrap', () => {
  afterEach(() => {
    document.body.classList.remove('modal-open');
  });

  it('moves focus inside the dialog, wraps Tab and Shift+Tab, locks body scroll, and restores focus on Escape', async () => {
    const user = userEvent.setup();
    const onEscape = jest.fn();
    render(<DialogHarness onEscape={onEscape} />);

    const trigger = screen.getByRole('button', { name: 'Open dialog' });
    await user.click(trigger);

    const first = screen.getByRole('button', { name: 'First action' });
    const last = screen.getByRole('button', { name: 'Last action' });

    expect(document.body).toHaveClass('modal-open');
    expect(first).toHaveFocus();

    await user.tab();
    expect(last).toHaveFocus();

    await user.tab();
    expect(first).toHaveFocus();

    await user.tab({ shift: true });
    expect(last).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(onEscape).toHaveBeenCalledTimes(1);
    expect(document.body).not.toHaveClass('modal-open');
    expect(trigger).toHaveFocus();
  });

  it('focuses the dialog container itself when there are no focusable descendants', async () => {
    const user = userEvent.setup();
    render(<DialogHarness empty />);

    await user.click(screen.getByRole('button', { name: 'Open dialog' }));

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveFocus();

    await user.tab();
    expect(dialog).toHaveFocus();
  });
});
