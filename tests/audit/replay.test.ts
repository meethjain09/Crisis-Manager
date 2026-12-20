import festival from '../../samples/default-scenario.json';
import demo from '../../samples/demo-case.json';
import cascade from '../../samples/cascade-recovery.json';
import { it, expect } from 'vitest';
import { normalizeScenarioInput, solveScenario, type Scenario } from '../../src/engine';
import { check } from './check';
import { fixture, input } from './fixtures';

it.each([festival, demo, cascade])('checks every original $name step independently', raw => {
  const s = raw as Scenario;
  expect(check(s, solveScenario(s).snapshots)).toEqual([]);
});

it.each([1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 15])('case %i is repeatable and uses no future updates', n => {
  const s = normalizeScenarioInput(input(n)).scenario;
  const run = solveScenario(s);
  expect(run.snapshots).toHaveLength(fixture(n).updates.length + 1);
  expect(run.final).toEqual(run.snapshots.at(-1));
  for (const [i, snap] of run.snapshots.entries()) {
    const prefix = { ...s, updates: s.updates.slice(0, i) };
    expect(solveScenario(prefix).final).toEqual(snap);
  }
});

it('06 with a room keeps the historical cost and exposes its deficit', () => {
  const s = fixture(6);
  s.events[0]!.scheduledVenueId = 'R';
  const result = solveScenario(s);
  expect(result.final).toMatchObject({
    totalSpend: 1150, remainingFunds: -150, validation: { valid: false },
    assignments: [{ status: 'completed', venueId: 'R', slotId: 'A' }],
  });
  expect(check(s, result.snapshots)).toEqual(['0:over budget']);
});

it('07 corrected shift list does not allow a B booking', () => {
  const raw = JSON.parse(input(7)) as { volunteers: { availableSlotIds: string[] }[] };
  raw.volunteers[0]!.availableSlotIds = ['A'];
  const s = normalizeScenarioInput(raw).scenario;
  expect(solveScenario(s).final.assignments[0]!.status).toBe('cancelled');
});

it('08 corrected single-item list applies the cut once', () => {
  const raw = JSON.parse(input(8)) as Record<string, unknown>;
  const s = normalizeScenarioInput({ ...raw, updates: [raw.updates] }).scenario;
  expect(solveScenario(s).snapshots.map(step => step.budget)).toEqual([500000, 350000]);
});

it('11 rescues 200 people in the staffed 220-seat room', () => {
  const { final } = solveScenario(fixture(11));
  const event = final.assignments.find(a => a.eventId === 'WS200')!;
  expect(event).toMatchObject({ status: 'scheduled', venueId: 'V_220', slotId: 'S3' });
  expect(new Set(event.volunteerIds).size).toBe(4);
  expect(final.remainingFunds).toBe(14250);
});

it('12 cancels when only the 120-seat room remains', () => {
  const { final } = solveScenario(fixture(12));
  expect(final.assignments.find(a => a.eventId === 'WS200')).toMatchObject({ status: 'cancelled', venueId: null });
});
