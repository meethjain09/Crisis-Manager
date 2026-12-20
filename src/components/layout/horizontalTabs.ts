import type { KeyboardEvent } from 'react';

export function moveHorizontalTabFocus(event: KeyboardEvent<HTMLElement>) {
  const key = event.key;
  if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return;
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([disabled])'));
  const current = tabs.indexOf(event.target as HTMLButtonElement);
  if (current < 0) return;
  event.preventDefault();
  const next = key === 'Home' ? 0 : key === 'End' ? tabs.length - 1 : (current + tabs.length + (key === 'ArrowRight' ? 1 : -1)) % tabs.length;
  tabs.at(next)?.focus();
}
