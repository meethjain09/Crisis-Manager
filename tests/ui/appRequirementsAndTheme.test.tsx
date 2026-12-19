// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import App from '../../src/App';

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.classList.remove('dark');
  document.documentElement.dataset.theme = 'light';
});

afterEach(() => {
  cleanup();
});

describe('App requirements, accessibility, and Light/Dark theme', () => {
  it('1. renders skip link, main landmark, lang=en, and default 30-event VALID plan immediately', () => {
    render(<App />);
    expect(document.documentElement.lang).toBe('en');
    const skip = screen.getByText('Skip to main content');
    expect(skip.getAttribute('href')).toBe('#main-content');
    expect(document.getElementById('main-content')).toBeTruthy();

    const text = document.body.textContent ?? '';
    expect(text).toContain('30 Events');
    expect(text).toContain('VALID ✓');
    expect(text).toContain('₹4,80,300');
  });

  it('2. toggles Light and Dark mode and persists to localStorage', () => {
    render(<App />);
    const toggle = screen.getByRole('button', { name: /switch to dark mode/i });
    fireEvent.click(toggle);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(window.localStorage.getItem('crisis-manager-theme')).toBe('dark');

    const toggleBack = screen.getByRole('button', { name: /switch to light mode/i });
    fireEvent.click(toggleBack);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(window.localStorage.getItem('crisis-manager-theme')).toBe('light');
  });

  it('3. switches to Official Demo Case, navigates to Step 2, and verifies WS200 -> V_220 & V_120 rejection', () => {
    render(<App />);
    const presetSelect = screen.getByLabelText('Scenario');
    fireEvent.change(presetSelect, { target: { value: 'demo' } });

    const step2Btn = screen.getByRole('button', { name: /^2\.\s*U2/i });
    fireEvent.click(step2Btn);

    const text = document.body.textContent ?? '';
    expect(text).toContain('WS200');
    expect(text).toContain('V_220');
    expect(text).toContain('₹3,35,750');
    expect(text).toContain('₹14,250');

    const allStepsBtn = screen.getByRole('button', { name: /All Steps/i });
    fireEvent.click(allStepsBtn);
    expect(document.body.textContent ?? '').toContain('V_120');
  });

  it('4. opens ValidationModal with hard constraint checks and closes on Escape', () => {
    render(<App />);
    const healthBtn = screen.getByRole('button', { name: /Schedule Health/i });
    fireEvent.click(healthBtn);

    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent ?? '').toContain('Hard Constraint Verification');
    expect(dialog.textContent ?? '').toContain('Venue Capacities');
    expect(dialog.textContent ?? '').not.toContain('100-Point');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('5. opens lazy AddDisruptionModal and injects a live SPONSOR_WITHDRAW update advancing timeline', async () => {
    render(<App />);
    const addBtn = screen.getByRole('button', { name: '+ Disruption' });
    fireEvent.click(addBtn);

    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent ?? '').toContain('Inject Live Disruption');

    const applyBtn = screen.getByRole('button', { name: 'Apply Disruption' });
    fireEvent.click(applyBtn);

    const text = document.body.textContent ?? '';
    expect(text).toContain('Step 4 / 4');
    expect(text).toContain('VALID ✓');
  });
});
