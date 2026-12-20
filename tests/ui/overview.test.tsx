// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import App from '../../src/App';
import { SCENARIO_PRESETS } from '../../src/data/presets';
import { signInDemoWorkspace } from '../../src/lib/auth/authService';
import { savePlanDraft } from '../../src/lib/workspace/planDraftStore';

afterEach(() => { cleanup(); localStorage.clear(); });

const step = (value: number) => fireEvent.change(screen.getByLabelText('Replay step'), { target: { value: String(value) } });
const view = (name: string) => screen.getByRole('region', { name });

it('previews seats without changing the active booking until a slot is picked', () => {
  signInDemoWorkspace();
  render(<App />);
  step(2);
  const plot = view('Planned seats by slot');
  const last = plot.querySelector('rect:last-child')!;
  fireEvent.mouseOver(last);
  expect(screen.getByRole('tooltip').textContent).toMatch(/1,570 seats.*D2S6.*17:00/);
  expect(plot.textContent).toContain('510 seats');
  expect(view('Booking evidence').textContent).toContain('E25');
  fireEvent.mouseLeave(last);
  expect(screen.queryByRole('tooltip')).toBeNull();
  const button = within(plot).getByRole('button', { name: /D2S2/ });
  fireEvent.focus(button);
  expect(screen.getByRole('tooltip').textContent).toContain('465 seats');
  fireEvent.keyDown(button, { key: 'Escape' });
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.click(last);
  expect((screen.getByLabelText('Plot slot') as HTMLSelectElement).value).toBe('D2S6');
});

it('opens the local demo at baseline and compares the actual closure move at step two', () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Open local demo' }));
  expect(screen.getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected')).toBe('true');
  expect(view('Key schedule metrics').textContent).toContain('₹26,700');
  step(2);
  expect(view('Key schedule metrics').textContent).toMatch(/29\s*\/\s*30.*13.*₹40,300.*15\s*\/\s*50/);
  const booking = view('Booking evidence');
  expect(booking.textContent).toMatch(/E25.*Compiler Construction Workshop.*V07.*Closed.*V06.*160\s*\/\s*220.*₹9,600.*₹10,100.*\+₹500/);
  expect(view('Planned seats by slot').textContent).toContain('510 seats');
  expect(view('Planned seats by slot').textContent).toContain('23 volunteers free');
  fireEvent.click(within(booking).getByText('Why this room?'));
  expect(booking.textContent).toMatch(/VOL30.*VOL31.*VOL32/);
  fireEvent.change(screen.getByLabelText('Plot slot'), { target: { value: 'D2S2' } });
  expect(view('Planned seats by slot').textContent).toContain('465 seats');
  expect(view('Key schedule metrics').textContent).toContain('₹40,300');
  fireEvent.click(screen.getByRole('button', { name: 'View slot' }));
  expect(screen.getByRole('tabpanel').textContent).toContain('Showing');
  expect(screen.getByRole('tabpanel').textContent).not.toContain('Compiler Construction Workshop');
});

it('shows cancellations without a room or capacity ring and never includes later history', () => {
  signInDemoWorkspace();
  render(<App />);
  step(1);
  const booking = view('Booking evidence');
  expect(booking.textContent).toMatch(/E10.*Cancelled.*Previous/);
  expect(booking.textContent).not.toContain('seats used');
  fireEvent.click(within(booking).getByRole('button', { name: 'History' }));
  expect(screen.getByRole('tab', { name: /^Changes/ }).getAttribute('aria-selected')).toBe('true');
  expect(screen.getByRole('tabpanel').textContent).not.toContain('Compiler Construction Workshop');
});

it('shows the official workshop already in the fitting room and compares capacity only', () => {
  signInDemoWorkspace();
  render(<App />);
  fireEvent.change(screen.getByLabelText('My Plans'), { target: { value: 'preset-demo' } });
  step(2);
  const booking = view('Booking evidence');
  expect(booking.textContent).toMatch(/WS200.*V_220.*200\s*\/\s*220/);
  fireEvent.click(within(booking).getByText('Why this room?'));
  expect(booking.textContent).toMatch(/V_120.*80 seats short.*V_220.*20 seats spare/);
  expect(view('This update').textContent).toContain('Schedule and spending unchanged');
});

it('suppresses stale overview results and counts while keeping invalid draft recovery available', () => {
  const session = signInDemoWorkspace();
  const scenario = structuredClone(SCENARIO_PRESETS[0]!.scenario);
  scenario.events = [];
  savePlanDraft(session.userId, { planId: 'preset-default', scenario, issues: ['Supply an event'], updatedAt: new Date().toISOString() });
  render(<App />);
  expect(screen.queryByRole('region', { name: 'Key schedule metrics' })).toBeNull();
  expect(screen.queryByRole('region', { name: 'Planned seats by slot' })).toBeNull();
  expect(screen.getByRole('tab', { name: 'Changes' })).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toContain('Supply an event');
  expect(screen.getByRole('button', { name: 'Review draft in Edit Setup' })).toBeTruthy();
});

it('keeps workspace tab arrow keys separate from replay and activates tabs explicitly', () => {
  signInDemoWorkspace();
  render(<App />);
  const overview = screen.getByRole('tab', { name: 'Overview' });
  const schedule = screen.getByRole('tab', { name: 'Schedule' });
  overview.focus();
  fireEvent.keyDown(overview, { key: 'ArrowRight' });
  expect((screen.getByLabelText('Replay step') as HTMLSelectElement).value).toBe('0');
  fireEvent.keyDown(overview, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(schedule);
  expect(overview.getAttribute('aria-selected')).toBe('true');
  fireEvent.keyDown(schedule, { key: 'Enter' });
  expect(schedule.getAttribute('aria-selected')).toBe('true');
});
