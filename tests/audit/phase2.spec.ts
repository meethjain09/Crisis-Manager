import { expect, it } from 'vitest';
import {
  normalizeScenarioInput,
  parseDisruptionWithDiagnostics,
  parseDisruptionLocally,
  solveScenario,
} from '../../src/engine';
import { input } from './fixtures';

it('rejects a string where volunteer shifts must be a list', () => {
  expect(() => normalizeScenarioInput(input(7))).toThrow(/Volunteer V\.availableSlotIds/);
});

it('rejects a single update object instead of silently dropping it', () => {
  expect(() => normalizeScenarioInput(input(8))).toThrow(/Root\.updates/);
});

it('rejects scalar venue IDs instead of omitting a closure constraint', () => {
  const raw = JSON.parse(input(2)) as { updates: { venueIds: unknown }[] };
  raw.updates[0]!.venueIds = 'R';
  expect(() => normalizeScenarioInput(raw)).toThrow(/Update 1\.venueIds/);
});

it('rejects scalar allowed slots instead of treating the event as unrestricted', () => {
  const raw = JSON.parse(input(2)) as { events: { allowedSlotIds: unknown }[] };
  raw.events[0]!.allowedSlotIds = 'A';
  expect(() => normalizeScenarioInput(raw)).toThrow(/Event E\.allowedSlotIds/);
});

it('accepts valid JSON with a leading byte order mark', () => {
  expect(normalizeScenarioInput('\uFEFF' + input(2)).scenario.updates).toHaveLength(1);
});

it('normalizes a budget target to the target amount rather than the amount mentioned first', () => {
  const result = parseDisruptionWithDiagnostics('Budget drops from INR 5 lakh to INR 3.5 lakh', {
    slotIds: ['D1S1'], venueIds: [], venueNames: [], eventIds: [], speakerIds: [], volunteerIds: [],
  });
  expect(result.ambiguities).toEqual([]);
  expect(result.updates).toMatchObject([{ type: 'BUDGET_CHANGE', newBudget: 350000 }]);
});

it('uses the stated rupee target when a percentage and new cap are both present', () => {
  const result = parseDisruptionWithDiagnostics('Budget drops by 30% to INR 3.5 lakh', {
    slotIds: ['D1S1'], venueIds: [], venueNames: [], eventIds: [], speakerIds: [], volunteerIds: [],
  });
  expect(result.ambiguities).toEqual([]);
  expect(result.updates).toMatchObject([{ type: 'BUDGET_CHANGE', newBudget: 350000 }]);
});

it('reads lakh shorthand on a sponsor withdrawal', () => {
  const updates = parseDisruptionLocally('Sponsor withdraws INR 1.5L', {
    slotIds: [], venueIds: [], venueNames: [], eventIds: [], speakerIds: [], volunteerIds: [],
  });
  expect(updates).toMatchObject([{ type: 'SPONSOR_WITHDRAW', amount: 150000 }]);
});

it('does not mark an explicitly available volunteer unavailable', () => {
  const result = parseDisruptionWithDiagnostics('Volunteer VOL01 is available at D2S1', {
    slotIds: ['D2S1'], venueIds: [], venueNames: [], eventIds: [], speakerIds: [], volunteerIds: ['VOL01'],
  });
  expect(result.updates).toEqual([]);
  expect(result.ambiguities).toEqual([]);
});

it('marks a volunteer unavailable when the wording says not available', () => {
  const result = parseDisruptionWithDiagnostics('Volunteer VOL01 is not available at D2S1', {
    slotIds: ['D2S1'], venueIds: [], venueNames: [], eventIds: [], speakerIds: [], volunteerIds: ['VOL01'],
  });
  expect(result.updates).toMatchObject([{ type: 'VOLUNTEER_UNAVAILABLE', volunteerIds: ['VOL01'] }]);
  expect(result.ambiguities).toEqual([]);
});

it('keeps each venue closure associated with its own time', () => {
  const result = parseDisruptionWithDiagnostics('Close V04 at D2S1 and V07 at D2S3', {
    slotIds: ['D2S1', 'D2S3'], venueIds: ['V04', 'V07'], venueNames: [], eventIds: [], speakerIds: [], volunteerIds: [],
  });
  expect(result.ambiguities).toEqual([]);
  expect(result.updates).toMatchObject([
    { type: 'VENUE_CLOSE', venueIds: ['V04'], atSlotId: 'D2S1' },
    { type: 'VENUE_CLOSE', venueIds: ['V07'], atSlotId: 'D2S3' },
  ]);
});

it('does not propose a venue closure for a negated instruction', () => {
  const result = parseDisruptionWithDiagnostics('Do not close V04 at D2S1', {
    slotIds: ['D2S1'], venueIds: ['V04'], venueNames: [], eventIds: [], speakerIds: [], volunteerIds: [],
  });
  expect(result.updates).toEqual([]);
});

it('does not propose a sponsor withdrawal for a negated instruction', () => {
  const result = parseDisruptionWithDiagnostics('Sponsor does not withdraw INR 1.5 lakh', {
    slotIds: [], venueIds: [], venueNames: [], eventIds: [], speakerIds: [], volunteerIds: [],
  });
  expect(result.updates).toEqual([]);
});

it('does not propose a venue closure when the sentence says the room will stay open', () => {
  const result = parseDisruptionWithDiagnostics('Venue V04 will not be closed at D2S1', {
    slotIds: ['D2S1'], venueIds: ['V04'], venueNames: [], eventIds: [], speakerIds: [], volunteerIds: [],
  });
  expect(result.updates).toEqual([]);
});

it('does not mark a volunteer unavailable when the sentence says they are not unavailable', () => {
  const result = parseDisruptionWithDiagnostics('Volunteer VOL01 is not unavailable at D2S1', {
    slotIds: ['D2S1'], venueIds: [], venueNames: [], eventIds: [], speakerIds: [], volunteerIds: ['VOL01'],
  });
  expect(result.updates).toEqual([]);
  expect(result.ambiguities).toEqual([]);
});

it('does not propose a withdrawal when the sponsor will not withdraw funds', () => {
  const result = parseDisruptionWithDiagnostics("Sponsor won't withdraw INR 1.5 lakh", {
    slotIds: [], venueIds: [], venueNames: [], eventIds: [], speakerIds: [], volunteerIds: [],
  });
  expect(result.updates).toEqual([]);
});

it('does not broaden a corrected one-item shift list to every slot', () => {
  const raw = JSON.parse(input(7)) as { volunteers: { availableSlotIds: string[] }[] };
  raw.volunteers[0]!.availableSlotIds = ['A'];
  const scenario = normalizeScenarioInput(raw).scenario;
  expect(solveScenario(scenario).final.assignments[0]!.status).toBe('cancelled');
});

it('applies a corrected one-item update list exactly once', () => {
  const raw = JSON.parse(input(8)) as { updates: unknown };
  const scenario = normalizeScenarioInput({ ...raw, updates: [raw.updates] }).scenario;
  expect(solveScenario(scenario).snapshots.map(snapshot => snapshot.budget)).toEqual([500000, 350000]);
});
