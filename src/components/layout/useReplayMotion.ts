import { useLayoutEffect, useRef, type RefObject } from 'react';

// Compare with the last displayed step, which may be later than the new step.
export function useReplayMotion(main: RefObject<HTMLElement | null>, tab: string, revision: string, step: number) {
  const previous = useRef<{ tab: string; step: number; values: Map<string, string> } | null>(null);
  useLayoutEffect(() => {
    const root = main.current;
    if (!root || !root.animate || tab === 'editor' || !window.matchMedia) {
      previous.current = null;
      return;
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const before = previous.current;
    const values = new Map<string, string>();
    const animations: Animation[] = [];
    const direction = before && step < before.step ? -1 : 1;
    function record(node: Element, key: string) {
      const value = node.textContent ?? '';
      values.set(key, value);
      if (reduced.matches || before?.tab !== tab || before.values.get(key) === value || animations.length >= 48) return;
      const distance = direction * 6;
      animations.push(node.animate([
        { opacity: .58, translate: `0 ${distance}px`, backgroundColor: 'var(--cm-select)' },
        { opacity: 1, translate: '0 0' },
      ], { duration: 250, delay: Math.min(animations.length, 8) * 15, easing: 'cubic-bezier(.23,1,.32,1)', fill: 'backwards' }));
    }
    root.querySelectorAll<HTMLElement>('[data-motion-row]').forEach(row => {
      Array.from(row.children).forEach((cell, index) => record(cell, `row:${row.dataset.motionRow}:${index}`));
    });
    root.querySelectorAll<HTMLElement>('[data-motion-value]').forEach(node => record(node, `value:${node.dataset.motionValue}`));
    for (const selector of ['.cm-metric', '.cm-plot-caption', '.cm-plot-points button', '.cm-preview-list li', '.cm-ledger > div', '.cm-booking-cost']) {
      root.querySelectorAll(selector).forEach((node, index) => record(node, `${selector}:${index}`));
    }
    previous.current = { tab, step, values };
    const cancel = () => animations.forEach(animation => animation.cancel());
    reduced.addEventListener('change', cancel);
    return () => {
      reduced.removeEventListener('change', cancel);
      cancel();
    };
  }, [main, tab, revision, step]);
}
