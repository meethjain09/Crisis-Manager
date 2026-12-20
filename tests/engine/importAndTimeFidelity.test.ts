import { describe, expect, it } from 'vitest';
import { computeActiveEventCost, computeTotalSpend } from '../../src/engine/cost.js';
import { normalizeScenarioInput } from '../../src/engine/normalize.js';
import { ScenarioInputError } from '../../src/engine/sanitize.js';
import { parseScenarioStrict } from '../../src/engine/schema.js';
import type { Scenario, Snapshot } from '../../src/engine/types.js';
import { solveScenario } from '../../src/engine/updates.js';
import { validateSnapshot } from '../../src/engine/validator.js';
import { computeUnassignedVolunteers, createInitialWorldState } from '../../src/engine/worldState.js';

function expectSchemaInvalid(fn: () => unknown, substring?: string): void {
  try {
    fn();
    throw new Error('Expected Schema/Scenario validation failure');
  } catch (err) {
    if (err instanceof ScenarioInputError) {
      expect(err.code).toBe('SCHEMA_INVALID');
      if (substring) expect(err.message).toContain(substring);
      return;
    }
    if (substring && err instanceof Error) {
      expect(err.message).toContain(substring);
      return;
    }
    throw err;
  }
}

function makeMinimalOverlapScenario(s2Start: string, s2End: string): Scenario {
  return {
    name: 'Overlap Check',
    currency: 'INR',
    budget: 100000,
    slots: [
      { id: 'S1', index: 0, day: 1, start: '09:00', end: s2Start === '10:00' && s2End === '11:00' ? '10:00' : '10:30' },
      { id: 'S2', index: 1, day: 1, start: s2Start, end: s2End },
    ],
    venues: [{ id: 'A', name: 'Room A', capacity: 200, costPerSlot: 2000, closedSlotIds: [] }],
    events: [
      {
        id: 'X',
        name: 'Event X',
        category: 'talk',
        priority: 8,
        expectedAttendance: 100,
        durationSlots: 1,
        minVolunteers: 1,
        baseCost: 5000,
        speakerId: 'Q',
        allowedSlotIds: ['S1'],
      },
      {
        id: 'Y',
        name: 'Event Y',
        category: 'talk',
        priority: 7,
        expectedAttendance: 100,
        durationSlots: 1,
        minVolunteers: 1,
        baseCost: 5000,
        speakerId: 'Q',
        allowedSlotIds: ['S2'],
      },
    ],
    volunteers: [{ id: 'P', name: 'Volunteer P', availableSlotIds: ['S1', 'S2'] }],
    operatingCosts: { volunteerCostPerSlot: 200, fixedOverhead: 1000 },
    updates: [],
  };
}

describe('Prompt 17 — import fidelity, sequential refs & physical time overlaps', () => {
  it('1. csv-120 vs json-120 parity: never inflates declared or default venue capacity', () => {
    const csv =
      'event_id,event_name,slot_id,venue_id,venue_capacity,attendance,min_staff,base_cost\n' +
      'WS200,Workshop,S1,R120,120,200,1,1000\n';
    const { scenario } = normalizeScenarioInput(csv);
    expect(scenario.venues.at(0)?.capacity).toBe(120);
    const result = solveScenario(scenario);
    expect(result.final.validation.valid).toBe(true);
    expect(result.final.assignments.filter((a) => a.status !== 'cancelled')).toHaveLength(0);

    const omittedCapCsv =
      'event_id,event_name,slot_id,venue_id,attendance,min_staff,base_cost\n' +
      'WS200,Workshop,S1,R120,200,1,1000\n';
    const omitted = normalizeScenarioInput(omittedCapCsv, { defaultVenueCapacity: 120 });
    expect(omitted.scenario.venues.at(0)?.capacity).toBe(120);
  });

  it('2. rejects conflicting duplicate venue definitions in flat CSV', () => {
    const csv = [
      'event_id,event_name,slot_id,venue_id,venue_capacity,attendance,min_staff,base_cost',
      'E1,Talk 1,S1,R120,120,80,1,1000',
      'E2,Talk 2,S2,R120,250,80,1,1000',
    ].join('\n');
    expectSchemaInvalid(() => normalizeScenarioInput(csv), 'R120');
  });

  it('3. csv-fifth-slot: rolls 5th synthesized slot onto Day 2 without repeating Day 1 times', () => {
    const csv = [
      'event_id,event_name,slot_id,venue_id,venue_capacity,attendance,min_staff,base_cost',
      'E1,Ev 1,S1,V1,200,50,1,1000',
      'E2,Ev 2,S2,V1,200,50,1,1000',
      'E3,Ev 3,S3,V1,200,50,1,1000',
      'E4,Ev 4,S4,V1,200,50,1,1000',
      'E5,Ev 5,S5,V1,200,50,1,1000',
    ].join('\n');
    const { scenario, warnings } = normalizeScenarioInput(csv);
    const pairs = new Set(scenario.slots.map((s) => `${s.day}:${s.start}`));
    expect(pairs.size).toBe(5);
    const s5 = scenario.slots.find((s) => s.id === 'S5');
    expect(s5?.day).toBe(2);
    expect(s5?.start).toBe('09:00');
    expect(s5?.end).toBe('11:00');
    expect(warnings.some((w) => w.toLowerCase().includes('slot'))).toBe(true);
    expect(warnings.some((w) => w.toLowerCase().includes('volunteer'))).toBe(true);
  });

  it('4. csv-shift: respects VOLUNTEER availableSlotIds even when volunteer name is blank', () => {
    const csv = [
      'record_type,id,name,col4,col5,col6,col7,col8,col9,col10,col11',
      'META,Shift Test,50000,100,100,1000,,,,,',
      'SLOT,S1,1,09:00,11:00,Morning,,,,,',
      'SLOT,S2,1,11:00,13:00,Midday,,,,,',
      'VENUE,A,Hall A,250,1000,,,,,,',
      'VOLUNTEER,P,,S2,1,,,,,,',
      'EVENT,X,Workshop,workshop,8,200,1,1,1000,S1,A',
    ].join('\n');
    const { scenario } = normalizeScenarioInput(csv);
    expect(scenario.volunteers.at(0)?.availableSlotIds).toEqual(['S2']);
    expect(scenario.volunteers.at(0)?.availableSlotIds).not.toContain('S1');
  });

  it('5. rejects invalid TBD costs in JSON and CSV, while warning on omitted JSON baseCost', () => {
    const baseJson = {
      name: 'Cost Check',
      budget: 50000,
      slots: [{ id: 'S1', index: 0, day: 1, start: '09:00', end: '11:00' }],
      venues: [{ id: 'A', name: 'Hall', capacity: 200, costPerSlot: 1000, closedSlotIds: [] }],
      events: [{ id: 'E1', name: 'Talk', priority: 5, expectedAttendance: 50, durationSlots: 1, minVolunteers: 0, baseCost: 'TBD' }],
      volunteers: [],
      operatingCosts: { volunteerCostPerSlot: 0, fixedOverhead: 0 },
      updates: [],
    };
    expectSchemaInvalid(() => normalizeScenarioInput(baseJson), 'TBD');

    const flatTbd =
      'event_id,event_name,slot_id,venue_id,venue_capacity,attendance,min_staff,base_cost\n' +
      'E1,Talk,S1,A,200,50,1,TBD\n';
    expectSchemaInvalid(() => normalizeScenarioInput(flatTbd), 'TBD');

    const formatATbd = [
      'record_type,id,name,col4,col5,col6,col7,col8,col9,col10,col11',
      'META,Cost A,50000,100,100,0,,,,,',
      'SLOT,S1,1,09:00,11:00,,,,,,',
      'VENUE,A,Hall,200,1000,,,,,,',
      'EVENT,E1,Talk,talk,5,50,1,0,TBD,S1,A',
    ].join('\n');
    expectSchemaInvalid(() => normalizeScenarioInput(formatATbd), 'TBD');

    const omittedBaseJson = {
      ...baseJson,
      events: [{ id: 'E1', name: 'Talk', priority: 5, expectedAttendance: 50, durationSlots: 1, minVolunteers: 0 }],
    };
    const { scenario, warnings } = normalizeScenarioInput(omittedBaseJson);
    expect(scenario.events.at(0)?.baseCost).toBe(0);
    expect(warnings.some((w) => w.includes('baseCost'))).toBe(true);
  });

  it('6. validates unknown-room and sequential VENUE_ADD ordering', () => {
    const base = {
      name: 'Ref Check',
      budget: 50000,
      slots: [{ id: 'S1', index: 0, day: 1, start: '09:00', end: '11:00' }],
      venues: [{ id: 'A', name: 'Hall A', capacity: 200, costPerSlot: 1000, closedSlotIds: [] }],
      events: [{ id: 'E1', name: 'Talk', category: 'talk', priority: 5, expectedAttendance: 50, durationSlots: 1, minVolunteers: 0, baseCost: 1000 }],
      volunteers: [],
      operatingCosts: { volunteerCostPerSlot: 0, fixedOverhead: 0 },
    };
    expectSchemaInvalid(
      () => normalizeScenarioInput({ ...base, updates: [{ id: 'U1', type: 'VENUE_CLOSE', atSlotId: 'S1', venueIds: ['A1'] }] }),
      'A1',
    );
    expectSchemaInvalid(
      () =>
        normalizeScenarioInput({
          ...base,
          updates: [
            { id: 'U1', type: 'VENUE_CLOSE', atSlotId: 'S1', venueIds: ['V_ADDED'] },
            { id: 'U2', type: 'VENUE_ADD', atSlotId: 'S1', venue: { id: 'V_ADDED', name: 'New Hall', capacity: 150, costPerSlot: 500, closedSlotIds: [] } },
          ],
        }),
      'V_ADDED',
    );
    const validSeq = normalizeScenarioInput({
      ...base,
      updates: [
        { id: 'U1', type: 'VENUE_ADD', atSlotId: 'S1', venue: { id: 'V_ADDED', name: 'New Hall', capacity: 150, costPerSlot: 500, closedSlotIds: [] } },
        { id: 'U2', type: 'VENUE_CLOSE', atSlotId: 'S1', venueIds: ['V_ADDED'] },
      ],
    });
    expect(validSeq.scenario.updates).toHaveLength(2);
  });

  it('7. rejects reversed, zero-length, and impossible HH:MM slot times', () => {
    const mk = (start: string, end: string) => ({
      name: 'Bad Time',
      currency: 'INR' as const,
      budget: 10000,
      slots: [{ id: 'S1', index: 0, day: 1, start, end }],
      venues: [{ id: 'A', name: 'Hall', capacity: 100, costPerSlot: 0, closedSlotIds: [] }],
      events: [{ id: 'E1', name: 'Talk', category: 'talk' as const, priority: 5, expectedAttendance: 50, durationSlots: 1, minVolunteers: 0, baseCost: 0 }],
      volunteers: [],
      operatingCosts: { volunteerCostPerSlot: 0, fixedOverhead: 0 },
      updates: [],
    });
    expect(() => parseScenarioStrict(mk('09:00', '08:30'))).toThrow();
    expect(() => parseScenarioStrict(mk('10:00', '10:00'))).toThrow();
    expect(() => parseScenarioStrict(mk('25:00', '26:00'))).toThrow();
    expectSchemaInvalid(() => normalizeScenarioInput(mk('09:00', '08:30')));
    expectSchemaInvalid(() => normalizeScenarioInput(mk('25:00', '26:00')));
  });

  it('8. enforces physical time-overlap conflicts while permitting adjacent slots', () => {
    const overlapScenario = makeMinimalOverlapScenario('10:00', '11:00');
    overlapScenario.slots[0]!.end = '10:30';
    const overlapRes = solveScenario(overlapScenario);
    expect(overlapRes.final.validation.valid).toBe(true);
    expect(overlapRes.final.assignments.filter((a) => a.status !== 'cancelled').length).toBeLessThanOrEqual(1);

    const w0 = createInitialWorldState(overlapScenario);
    const eX = w0.events.get('X')!;
    const eY = w0.events.get('Y')!;
    const vA = w0.venues.get('A')!;
    const assignments = [
      { eventId: 'X', slotId: 'S1', slotIds: ['S1'], venueId: 'A', volunteerIds: ['P'], status: 'scheduled' as const, disposition: 'initial' as const, locked: false, cost: computeActiveEventCost(eX, vA, 1, w0.operatingCosts) },
      { eventId: 'Y', slotId: 'S2', slotIds: ['S2'], venueId: 'A', volunteerIds: ['P'], status: 'scheduled' as const, disposition: 'initial' as const, locked: false, cost: computeActiveEventCost(eY, vA, 1, w0.operatingCosts) },
    ];
    const totalSpend = computeTotalSpend(assignments, w0.operatingCosts);
    const { unassignedVolunteerIds, unassignedBySlot } = computeUnassignedVolunteers(w0, assignments);
    const forcedSnap: Snapshot = {
      step: 0, updateId: null, updateSummary: 'forced overlap', clockSlotId: null, budget: w0.budget,
      incurredSpend: w0.operatingCosts.fixedOverhead, bookedSpend: totalSpend - w0.operatingCosts.fixedOverhead, commitmentDeficit: 0,
      fixedOverhead: w0.operatingCosts.fixedOverhead, lockedSpend: 0, totalSpend, remainingFunds: w0.budget - totalSpend,
      assignments, unassignedVolunteerIds, unassignedBySlot, changeLog: [],
      impact: { budgetBefore: w0.budget, budgetAfter: w0.budget, eventsCompletedLocked: 0, eventsKept: 2, eventsMoved: 0, eventsCancelledNow: 0, eventsReinstated: 0, spendDelta: 0, attendanceServedDelta: 0, priorityScoreDelta: 0 },
      validation: { valid: true, violations: [] },
    };
    const codes = validateSnapshot(w0, forcedSnap, null).violations.map((v) => v.code);
    expect(codes).toContain('VENUE_DOUBLE_BOOKED');
    expect(codes).toContain('VOLUNTEER_DOUBLE_BOOKED');
    expect(codes).toContain('SPEAKER_DOUBLE_BOOKED');

    const adjacentScenario = makeMinimalOverlapScenario('10:00', '11:00');
    const adjRes = solveScenario(adjacentScenario);
    expect(adjRes.final.validation.valid).toBe(true);
    expect(adjRes.final.assignments.filter((a) => a.status !== 'cancelled')).toHaveLength(2);
  });
});
