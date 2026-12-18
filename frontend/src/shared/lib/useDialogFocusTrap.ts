import { useEffect, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

// Track nested or back-to-back modal mounts so scroll lock stays active during step transitions.
let openDialogCount = 0;

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => element.getAttribute('aria-hidden') !== 'true',
  );
}

export interface UseDialogFocusTrapOptions {
  /** Called when the user presses Escape. Omit when dismissal is disabled (e.g., while paying). */
  readonly onEscape?: () => void;
}

/**
 * Traps keyboard focus inside an open modal dialog, handles Escape dismissal,
 * restores focus to the trigger element on close, and locks background page scroll.
 */
export function useDialogFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  { onEscape }: UseDialogFocusTrapOptions = {},
): void {
  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    openDialogCount += 1;
    document.body.classList.add('modal-open');

    // Move initial focus inside the dialog if focus is still outside it.
    if (!container.contains(document.activeElement)) {
      const focusables = getFocusableElements(container);
      const initialTarget = focusables[0] ?? container;
      initialTarget.focus();
    }

    return () => {
      openDialogCount = Math.max(0, openDialogCount - 1);
      if (openDialogCount === 0) {
        document.body.classList.remove('modal-open');
      }
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus();
      }
    };
  }, [containerRef]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onEscape?.();
        return;
      }

      if (event.key !== 'Tab') {
        return;
      }

      const container = containerRef.current;
      if (!container) {
        return;
      }

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (event.shiftKey) {
        if (active === first || !container.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !container.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [containerRef, onEscape]);
}
