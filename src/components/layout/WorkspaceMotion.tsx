import { useEffect, useRef } from 'react';

export function CursorGlow() {
  const glow = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const layer = glow.current;
    const workspace = layer?.parentElement;
    if (!layer || !workspace || !window.matchMedia) return;
    const enabled = window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
    const hide = () => { layer.style.opacity = '0'; };
    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      layer.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0) translate(-50%, -50%)`;
      layer.style.opacity = '1';
    };
    const sync = () => {
      hide();
      workspace.removeEventListener('pointermove', move);
      if (enabled.matches) workspace.addEventListener('pointermove', move, { passive: true });
    };
    sync();
    enabled.addEventListener('change', sync);
    workspace.addEventListener('pointerleave', hide);
    window.addEventListener('blur', hide);
    return () => {
      enabled.removeEventListener('change', sync);
      workspace.removeEventListener('pointermove', move);
      workspace.removeEventListener('pointerleave', hide);
      window.removeEventListener('blur', hide);
    };
  }, []);
  return <div ref={glow} className="cm-glow-layer" aria-hidden="true" />;
}
