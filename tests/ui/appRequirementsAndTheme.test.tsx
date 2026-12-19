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

function renderDemoApp(): void {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Continue with Demo Workspace (1-Click)' }));
}

describe('App requirements, accessibility, and Light/Dark theme', () => {
  it('0. renders AuthScreen on cold start, switches to Create Account, enters demo, and signs out', () => {
    render(<App />);
    expect(document.body.textContent ?? '').toContain('Crisis Manager — Multi-User Festival Disruption Planner');
    expect(screen.getByRole('tab', { name: 'Sign In' }).getAttribute('aria-selected')).toBe('true');

    fireEvent.click(screen.getByRole('tab', { name: 'Create Account' }));
    expect(screen.getByLabelText('Full Name')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Continue with Demo Workspace (1-Click)' }));
    expect(document.body.textContent ?? '').toContain('Demo Organizer');

    fireEvent.click(screen.getByRole('button', { name: 'Sign Out' }));
    expect(screen.getByRole('button', { name: 'Continue with Demo Workspace (1-Click)' })).toBeTruthy();
  });

  it('1. renders skip link, main landmark, lang=en, and default 30-event VALID plan immediately', () => {
    renderDemoApp();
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
    renderDemoApp();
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
    renderDemoApp();
    const planSelect = screen.getByLabelText('My Plans');
    fireEvent.change(planSelect, { target: { value: 'preset-demo' } });

    const step2Btn = screen.getByRole('button', { name: /^2\.\s*U2/i });
    fireEvent.click(step2Btn);

    const text = document.body.textContent ?? '';
    expect(text).toContain('WS200');
    expect(text).toContain('V_220');
    expect(text).toContain('₹3,35,750');
    expect(text).toContain('₹14,250');

    fireEvent.click(screen.getByRole('tab', { name: /^Changes \(/i }));
    const allStepsBtn = screen.getByRole('button', { name: /All Steps/i });
    fireEvent.click(allStepsBtn);
    expect(document.body.textContent ?? '').toContain('V_120');
  });

  it('4. opens ValidationModal with hard constraint checks and closes on Escape', () => {
    renderDemoApp();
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
    renderDemoApp();
    const addBtn = screen.getByRole('button', { name: '+ Disruption' });
    fireEvent.click(addBtn);

    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent ?? '').toContain('Inject Live Disruption');

    const applyBtn = screen.getByRole('button', { name: 'Apply Disruption' });
    fireEvent.click(applyBtn);

    const progress = screen.getByRole('progressbar', { name: 'Timeline step progress' });
    expect(progress.getAttribute('aria-valuenow')).toBe('4');
    expect(progress.getAttribute('aria-valuemax')).toBe('4');
    expect(document.body.textContent ?? '').toContain('VALID ✓');
  });

  it('6. opens lazy + New Plan wizard and creates a new valid festival plan', async () => {
    renderDemoApp();
    fireEvent.click(screen.getByRole('button', { name: '+ New Plan' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent ?? '').toContain('Create New Festival Plan');

    fireEvent.change(screen.getByLabelText('Plan Name'), { target: { value: 'College Cultural Fest 2026' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Plan' }));

    const text = document.body.textContent ?? '';
    expect(text).toContain('College Cultural Fest 2026');
    expect(text).toContain('3 Events');
    expect(text).toContain('VALID ✓');
  });
});
