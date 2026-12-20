// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as localParser from '../../api/_lib/localCrisisParser';
import App from '../../src/App';
import { createMinimalCustomScenario } from '../../src/data/presets';
import { createInitialWorldState, solveScenario, type Scenario } from '../../src/engine';
import { runOneForTwoExchange, type BudgetState } from '../../src/engine/budgetExchange';
import { bookResource, isResourceFree, releaseResource } from '../../src/engine/plannerBudget';
import { commitVolunteers, createVolunteerUsage, releaseVolunteers } from '../../src/engine/staffing';
import { requestParsedDisruptions } from '../../src/lib/apiClient';
import type { Assignment } from '../../src/engine/types';

const DEFAULT_SCENARIO = JSON.parse(
  readFileSync(resolve('samples/default-scenario.json'), 'utf8'),
) as Scenario;

const TEST_CONTEXT = {
  slotIds: ['D1S5', 'D2S1', 'D2S2', 'D2S3'],
  venueIds: ['V04', 'V06', 'V07'],
  venueNames: [
    { id: 'V04', name: 'Seminar Hall A' },
    { id: 'V06', name: 'Lecture Hall 220' },
    { id: 'V07', name: 'Innovation Studio' },
  ],
  eventIds: ['E10', 'E21'],
  speakerIds: ['SPK05'],
  volunteerIds: ['VOL01', 'VOL02'],
};

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.classList.remove('dark');
  document.documentElement.dataset.theme = 'light';
});

afterEach(() => {
  cleanup();
});

function enterDemo(): void {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Open local demo' }));
}

describe('Prompt 20: NL parser, full event history, labels & modal focus trap', () => {
  it('1. preserves clause order, per-clause clocks, grants, drops-to, and flags ambiguities', () => {
    const u1 = localParser.parseDisruptionLocally(
      'Close V04 and V07 at D2S1 and drop budget by 30%',
      TEST_CONTEXT,
    );
    expect(u1.map((u) => [u.type, u.atSlotId])).toEqual([
      ['VENUE_CLOSE', 'D2S1'],
      ['SPONSOR_WITHDRAW', 'D2S1'],
    ]);
    const firstU = u1.at(0);
    const secondU = u1.at(1);
    expect(firstU?.type === 'VENUE_CLOSE' ? firstU.venueIds : []).toEqual(['V04', 'V07']);
    expect(secondU?.type === 'SPONSOR_WITHDRAW' ? secondU.percent : 0).toBe(30);

    const u2 = localParser.parseDisruptionLocally(
      'Speaker SPK05 cancels at D1S5. Close V04 and V07 at D2S1. Sponsor withdraws 30% at D2S2.',
      TEST_CONTEXT,
    );
    expect(u2.map((u) => [u.type, u.atSlotId])).toEqual([
      ['SPEAKER_CANCEL', 'D1S5'],
      ['VENUE_CLOSE', 'D2S1'],
      ['SPONSOR_WITHDRAW', 'D2S2'],
    ]);

    const grant = localParser.parseDisruptionLocally('Grant of INR 85000 at D2S3', TEST_CONTEXT);
    expect(grant).toHaveLength(1);
    expect(grant.at(0)).toMatchObject({ type: 'BUDGET_CHANGE', atSlotId: 'D2S3', delta: 85000 });

    const dropsTo = localParser.parseDisruptionLocally('Budget drops to INR 3.5 lakh', TEST_CONTEXT);
    const setTo = localParser.parseDisruptionLocally('Set budget to INR 3.5 lakh', TEST_CONTEXT);
    expect(dropsTo.at(0)).toMatchObject({ type: 'BUDGET_CHANGE', atSlotId: null, newBudget: 350000 });
    expect(setTo.at(0)).toMatchObject({ type: 'BUDGET_CHANGE', atSlotId: null, newBudget: 350000 });

    const base = { ...createMinimalCustomScenario(), budget: 500000, updates: dropsTo };
    expect(solveScenario(base).final.budget).toBe(350000);

    const parseDiag = (localParser as unknown as {
      parseDisruptionWithDiagnostics?: (t: string, c: typeof TEST_CONTEXT) => { ambiguities: string[] };
    }).parseDisruptionWithDiagnostics;
    expect(typeof parseDiag).toBe('function');
    expect(parseDiag?.('Budget INR 50000', TEST_CONTEXT).ambiguities.length ?? 0).toBeGreaterThan(0);
    expect(parseDiag?.('Close hall at D2S1', TEST_CONTEXT).ambiguities.length ?? 0).toBeGreaterThan(0);
  });

  it('2. falls back to local deterministic parser when offline', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => {
      throw new Error('offline simulation');
    };
    try {
      const res = await requestParsedDisruptions(
        'Close V04 and V07 at D2S1 and drop budget by 30%',
        DEFAULT_SCENARIO,
      );
      expect(res.ok).toBe(true);
      expect(res.provider).toBe('local-fallback');
      expect(res.updates).toHaveLength(2);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('3. opens View full history on All Steps for WS200 with Initial placement Step-0 labels', () => {
    enterDemo();
    fireEvent.change(screen.getByLabelText('My Plans'), { target: { value: 'preset-demo' } });
    fireEvent.change(screen.getByLabelText('Replay step'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Schedule' }));
    fireEvent.click(screen.getByRole('button', { name: /WS200/i }));
    fireEvent.click(screen.getByRole('button', { name: 'View full history' }));

    expect(screen.getByRole('button', { name: /^All Steps \(/i }).getAttribute('aria-pressed')).toBe('true');
    const logText = screen.getByLabelText('Audit and change log').textContent ?? '';
    expect(logText).toContain('Showing full history for WS200');
    expect(logText).toContain('V_120');
    expect(logText).toContain('Initial placement →');
    expect(logText).not.toContain('Cancelled →');
  });

  it('4. shows separate completed/scheduled/cancelled KPI counts and defaults disruption clock to D2S2', async () => {
    enterDemo();
    fireEvent.change(screen.getByLabelText('Replay step'), { target: { value: '3' } });
    const kpiText = screen.getByLabelText('Key schedule metrics').textContent ?? '';
    expect(kpiText).toMatch(/Completed\s*16/);
    expect(kpiText).toContain('8 scheduled');
    expect(kpiText).toContain('6 cancelled');

    fireEvent.click(screen.getByRole('button', { name: 'Add disruption' }));
    const slotSelect = (await screen.findByLabelText('Effective Clock Slot')) as HTMLSelectElement;
    expect(slotSelect.value).toBe('D2S2');
  });

  it('5. moves focus inside dialog, wraps Tab focus, and restores opener focus on Escape', async () => {
    enterDemo();
    const trigger = screen.getByRole('button', { name: 'Add disruption' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = await screen.findByRole('dialog');
    await waitFor(() => {
      expect(dialog.contains(document.activeElement)).toBe(true);
    });

    const focusables = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    const first = focusables.at(0)!;
    const last = focusables.at(-1)!;
    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('6. does not double-count volunteer assignedSlotCount during 1-for-2 exchange', () => {
    const scenario: Scenario = {
      name: 'Vol Count Check',
      currency: 'INR',
      budget: 2500,
      slots: [
        { id: 'S1', index: 0, day: 1, start: '09:00', end: '10:00' },
        { id: 'S2', index: 1, day: 1, start: '10:00', end: '11:00' },
      ],
      venues: [
        { id: 'A', name: 'A', capacity: 100, costPerSlot: 1000, closedSlotIds: [] },
        { id: 'B', name: 'B', capacity: 100, costPerSlot: 1000, closedSlotIds: [] },
      ],
      events: [
        { id: 'D', name: 'D', category: 'talk', priority: 6, expectedAttendance: 90, durationSlots: 1, minVolunteers: 1, baseCost: 1500, scheduledSlotId: 'S1', scheduledVenueId: 'A' },
        { id: 'R1', name: 'R1', category: 'talk', priority: 3, expectedAttendance: 60, durationSlots: 1, minVolunteers: 1, baseCost: 250, allowedSlotIds: ['S1'] },
        { id: 'R2', name: 'R2', category: 'talk', priority: 3, expectedAttendance: 50, durationSlots: 1, minVolunteers: 1, baseCost: 250, allowedSlotIds: ['S2'] },
      ],
      volunteers: [{ id: 'P', name: 'P', availableSlotIds: ['S1', 'S2'], maxSlots: 2 }],
      operatingCosts: { volunteerCostPerSlot: 0, fixedOverhead: 0 },
      updates: [],
    };
    const world = createInitialWorldState(scenario);
    const volUsage = createVolunteerUsage();
    const venueBusy = new Map<string, string>();
    const speakerBusy = new Map<string, string>();
    const map = new Map<string, Assignment>([
      ['D', { eventId: 'D', slotId: 'S1', slotIds: ['S1'], venueId: 'A', volunteerIds: ['P'], status: 'scheduled', disposition: 'initial', locked: false, cost: { base: 1500, venue: 1000, staff: 0, sunk: 0, total: 2500 } }],
      ['R1', { eventId: 'R1', slotId: null, slotIds: [], venueId: null, volunteerIds: [], status: 'cancelled', disposition: 'initial', locked: false, cost: { base: 0, venue: 0, staff: 0, sunk: 0, total: 0 } }],
      ['R2', { eventId: 'R2', slotId: null, slotIds: [], venueId: null, volunteerIds: [], status: 'cancelled', disposition: 'initial', locked: false, cost: { base: 0, venue: 0, staff: 0, sunk: 0, total: 0 } }],
    ]);
    bookResource(venueBusy, 'A', ['S1'], 'D');
    commitVolunteers(volUsage, ['S1'], ['P']);

    const unbook = (ev: { id: string }) => {
      const a = map.get(ev.id);
      if (a && a.status !== 'cancelled' && a.venueId) {
        releaseResource(venueBusy, a.venueId, a.slotIds);
        releaseVolunteers(volUsage, a.slotIds, a.volunteerIds);
      }
      map.delete(ev.id);
    };
    const state: BudgetState = {
      step: 0, world, venueBusy, speakerBusy, volUsage,
      getSpend: () => Array.from(map.values()).reduce((s, a) => s + a.cost.total, 0),
      assignments: () => map.values(),
      isEligibleForRecover: (ev) => map.get(ev.id)?.status === 'cancelled',
      save: (ev) => { const a = map.get(ev.id); return a ? { assignment: { ...a, slotIds: [...a.slotIds], volunteerIds: [...a.volunteerIds], cost: { ...a.cost } }, reasonCode: undefined, reason: undefined } : undefined; },
      restore: (ev, saved) => { unbook(ev); if (saved) { map.set(ev.id, saved.assignment); if (saved.assignment.status !== 'cancelled' && saved.assignment.venueId) { bookResource(venueBusy, saved.assignment.venueId, saved.assignment.slotIds, ev.id); commitVolunteers(volUsage, saved.assignment.slotIds, saved.assignment.volunteerIds); } } },
      bookActive: (ev, cand) => {
        if (isResourceFree(venueBusy, cand.venue.id, cand.slotIds)) bookResource(venueBusy, cand.venue.id, cand.slotIds, ev.id);
        commitVolunteers(volUsage, cand.slotIds, cand.volunteerIds);
        map.set(ev.id, { eventId: ev.id, slotId: cand.slot.id, slotIds: cand.slotIds, venueId: cand.venue.id, volunteerIds: cand.volunteerIds, status: 'scheduled', disposition: 'initial', locked: false, cost: cand.cost });
      },
      unbook,
      cancel: (ev) => { unbook(ev); map.set(ev.id, { eventId: ev.id, slotId: null, slotIds: [], venueId: null, volunteerIds: [], status: 'cancelled', disposition: 'initial', locked: false, cost: { base: 0, venue: 0, staff: 0, sunk: 0, total: 0 } }); },
      downsizeVenue: () => {},
    };
    runOneForTwoExchange(state, (a, b) => b.priority - a.priority || (a.id < b.id ? -1 : 1));
    expect(Array.from(map.values()).filter((a) => a.status !== 'cancelled')).toHaveLength(2);
    expect(volUsage.assignedSlotCount.get('P')).toBe(2);
  });
});
