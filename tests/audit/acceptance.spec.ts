import { expect, it } from 'vitest';
import { normalizeScenarioInput, parseDisruptionLocally, solveScenario } from '../../src/engine';
import defaultInput from '../../samples/default-scenario.json';
import type { Scenario } from '../../src/engine/types';
import { fixture, input } from './fixtures';
import { check } from './check';

// These assertions stay strict while later phases repair the product.
it.each([1, 2, 3, 4, 5, 10, 11, 12])('case %i has no independent replay violations', n => {
  const s = normalizeScenarioInput(input(n)).scenario;
  expect(check(fixture(n), solveScenario(s).snapshots)).toEqual([]);
});

it.each([
  [6, /scheduledVenueId|venue|room/i],
  [7, /availableSlotIds|shift/i],
  [8, /updates|disruptions/i],
] as const)('case %i rejects the malformed field explicitly', (n, field) => {
  expect(() => normalizeScenarioInput(input(n))).toThrow(field);
});

it('09 states the effective cap after both operations', () => {
  const { final } = solveScenario(fixture(9));
  expect(final.budget).toBe(200000);
  expect(final.updateSummary.replaceAll(',', '')).toContain('200000');
});

it('13 explains the staffing substitution without claiming a move', () => {
  const change = solveScenario(fixture(13)).final.changeLog[0]!;
  expect(change.action).toBe('restaffed');
  expect(change.reason).not.toMatch(/moved to|relocated to/i);
});

it('14 explains the overhead increase at the step level', () => {
  const { final } = solveScenario(fixture(14));
  expect(final.impact.spendDelta).toBe(500);
  expect(final.updateSummary).toMatch(/overhead/i);
  expect(final.updateSummary).toContain('500');
});

it('15 fits E3 at A, E2 at B and E4 at C or an equivalent recovery', () => {
  const { final } = solveScenario(fixture(15));
  expect(final.assignments.filter(a => a.status !== 'cancelled').map(a => a.eventId).sort()).toEqual(['E2', 'E3', 'E4']);
  expect(final.totalSpend).toBeLessThanOrEqual(13150);
});

it('default festival retains at least 24 events after the cut', () => {
  const original = normalizeScenarioInput(defaultInput).scenario;
  const { final } = solveScenario(original);
  expect(final.assignments.filter(a => a.status !== 'cancelled').length).toBeGreaterThanOrEqual(24);
  expect(final.totalSpend).toBeLessThanOrEqual(350000);
});

it('checks all 45 room pairs at six disruption timings', () => {
  const clocks = [
    ['D1S5', 'D1S5', 'D1S6'], ['D1S5', 'D1S6', 'D2S1'], ['D1S5', 'D2S1', 'D2S2'],
    ['D1S5', 'D2S2', 'D2S3'], ['D1S5', 'D2S3', 'D2S4'], ['D1S2', 'D1S3', 'D1S4'],
  ] as const;
  const failures: string[] = [];
  const timings: number[] = [];
  const rooms = defaultInput.venues.map(v => v.id);
  for (const [speaker, closure, cut] of clocks) {
    for (const [i, a] of rooms.entries()) for (const b of rooms.slice(i + 1)) {
      const s = structuredClone(defaultInput) as Scenario;
      s.updates = [
        { id: 'U1', type: 'SPEAKER_CANCEL', speakerId: 'SPK05', atSlotId: speaker },
        { id: 'U2', type: 'VENUE_CLOSE', venueIds: [a, b], atSlotId: closure },
        { id: 'U3', type: 'SPONSOR_WITHDRAW', percent: 30, atSlotId: cut },
      ];
      const start = performance.now();
      const result = solveScenario(structuredClone(s));
      timings.push(performance.now() - start);
      const issues = check(s, result.snapshots);
      if (issues.length) failures.push([a, b, closure, ...issues].join(' '));
    }
  }
  expect(timings).toHaveLength(270);
  timings.sort((a, b) => a - b);
  console.info('270 solves including input copy, median / p95 (ms)', timings[134], timings[256]);
  expect(failures).toEqual([]);
}, 30000);

it('reprices only unstarted slots of an ongoing booking', () => {
  const s = fixture(10);
  s.events[0]!.baseCost = 1000;
  s.updates = [{ id: 'price', atSlotId: 'B', type: 'COST_CHANGE', venueId: 'R', costPerSlot: 200 }];
  expect(solveScenario(s).final.totalSpend).toBe(1400);
});

it('recognizes JSON pasted with a byte order mark', () => {
  expect(normalizeScenarioInput('\uFEFF' + input(2)).scenario).toEqual(normalizeScenarioInput(input(2)).scenario);
});

function parse(text: string) {
  return parseDisruptionLocally(text, {
    venueIds: ['V04', 'V07'], slotIds: ['D2S1', 'D2S3'], volunteerIds: ['VOL01'],
    venueNames: [], eventIds: [], speakerIds: [],
  });
}

it('distinguishes a target from the previous budget', () => {
  expect(parse('Budget drops from INR 5 lakh to INR 3.5 lakh')).toMatchObject([
    { type: 'BUDGET_CHANGE', newBudget: 350000 },
  ]);
});

it('reads the lakh suffix on a withdrawal', () => {
  expect(parse('Sponsor withdraws INR 1.5L')).toMatchObject([{ type: 'SPONSOR_WITHDRAW', amount: 150000 }]);
});

it('keeps an explicitly available volunteer', () => {
  expect(parse('Volunteer VOL01 is available at D2S1')).toEqual([]);
});

it('keeps each closure bound to its own time', () => {
  expect(parse('Close V04 at D2S1 and V07 at D2S3')).toMatchObject([
    { type: 'VENUE_CLOSE', venueIds: ['V04'], atSlotId: 'D2S1' },
    { type: 'VENUE_CLOSE', venueIds: ['V07'], atSlotId: 'D2S3' },
  ]);
});
