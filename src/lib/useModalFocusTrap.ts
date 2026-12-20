import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled], [type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

export function useModalFocusTrap(
  open: boolean,
  onClose: () => void,
): RefObject<HTMLDivElement | null> {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const background = Array.from(document.querySelectorAll<HTMLElement>('[data-modal-background]'))
      .filter((element) => dialog && !element.contains(dialog) && !element.closest('[inert]'));

    if (dialog) {
      const initial = dialog.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      if (initial) initial.focus();
      else dialog.focus();
    }
    for (const element of background) element.setAttribute('inert', '');

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const container = dialogRef.current;
      if (!container) return;
      const list = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
        .filter((element) => element.tabIndex >= 0 && !element.closest('[hidden], [inert], details:not([open]) :not(summary, summary *)'));
      if (list.length === 0) {
        event.preventDefault();
        return;
      }
      const first = list.at(0);
      const last = list.at(-1);
      if (!first || !last) return;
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

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      for (const element of background) element.removeAttribute('inert');
      if (opener?.isConnected) opener.focus();
      else document.querySelector<HTMLElement>('#main-content')?.focus();
    };
  }, [open]);

  return dialogRef;
}
