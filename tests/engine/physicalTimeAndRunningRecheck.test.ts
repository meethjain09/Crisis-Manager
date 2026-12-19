import { describe, expect, it } from 'vitest';
import {
  applyUpdateToWorldState,
  createInitialWorldState,
  getOccupiedSlots,
  solveScenario,
  validateSnapshot,
  type Scenario,
  type Slot,
} from '../../src/engine/index.js';

const ZERO_OPS = { volunteerCostPerSlot: 0, fixedOverhead: 0 };

function makeBase(overrides: Partial<Scenario>): Scenario {
  return {
    name: 'P21 Physical Time Regression',
    currency: 'INR',
    budget: 20000,
    slots: [],
    venues: [{ id: 'A', name: 'Room A', capacity: 150, costPerSlot: 500, closedSlotIds: [] }],
    events: [],
    volunteers: [],
    operatingCosts: ZERO_OPS,
    updates: [],
    ...overrides,
  };
}

describe('Prompt 21: physical day+time progress, outage propagation & running rechecks', () => {
  it('1. treats staggered 09:00-11:00 event as in_progress at 10:00 and interrupts on venue close', () => {
    const slots: Slot[] = [
      { id: 'S_LONG', index: 0, day: 1, start: '09:00', end: '11:00' },
      { id: 'S_MID', index: 1, day: 1, start: '10:00', end: '11:00' },
    ];
    const baseEvent = {
      id: 'E_LONG', name: 'Long Session', category: 'workshop' as const, priority: 8,
      expectedAttendance: 80, durationSlots: 1, minVolunteers: 0, baseCost: 1000,
      sunkCost: 500, scheduledSlotId: 'S_LONG', scheduledVenueId: 'A',
    };

    const case1a = solveScenario(makeBase({
      slots,
      events: [baseEvent],
      updates: [{ id: 'U1', type: 'BUDGET_CHANGE', atSlotId: 'S_MID', delta: 0 }],
    }));
    const a1 = case1a.final.assignments.at(0)!;
    expect(a1.status).toBe('in_progress');
    expect(case1a.final.impact.eventsCompletedLocked).toBe(0);
    expect(case1a.final.validation.valid).toBe(true);

    const case1b = solveScenario(makeBase({
      slots,
      events: [baseEvent],
      updates: [{ id: 'U2', type: 'VENUE_CLOSE', atSlotId: 'S_MID', venueIds: ['A'] }],
    }));
    const b1 = case1b.final.assignments.at(0)!;
    expect(b1.status).toBe('cancelled');
    expect(b1.cost.sunk).toBe(500);
    expect(case1b.final.impact.eventsCompletedLocked).toBe(0);
    expect(case1b.final.validation.valid).toBe(true);
  });

  it('2. handles simultaneous parallel starts, exact 10:00 end-to-start boundary, and getOccupiedSlots continuation', () => {
    const slots: Slot[] = [
      { id: 'S1A', index: 0, day: 1, start: '09:00', end: '10:00' },
      { id: 'S1B', index: 1, day: 1, start: '09:00', end: '10:00' },
      { id: 'S2', index: 2, day: 1, start: '10:00', end: '11:00' },
    ];
    expect(getOccupiedSlots(slots, 'S1A', 2)).toEqual(['S1A', 'S2']);

    const res = solveScenario(makeBase({
      slots,
      venues: [
        { id: 'A', name: 'Room A', capacity: 100, costPerSlot: 500, closedSlotIds: [] },
        { id: 'B', name: 'Room B', capacity: 100, costPerSlot: 500, closedSlotIds: [] },
      ],
      events: [
        { id: 'E_A', name: 'Track A', category: 'talk', priority: 8, expectedAttendance: 50, durationSlots: 1, minVolunteers: 1, baseCost: 500, scheduledSlotId: 'S1A', scheduledVenueId: 'A' },
        { id: 'E_B', name: 'Track B', category: 'talk', priority: 8, expectedAttendance: 50, durationSlots: 1, minVolunteers: 1, baseCost: 500, scheduledSlotId: 'S1B', scheduledVenueId: 'B' },
      ],
      volunteers: [
        { id: 'V1', name: 'Vol 1', availableSlotIds: ['S1A', 'S1B', 'S2'] },
        { id: 'V2', name: 'Vol 2', availableSlotIds: ['S1A', 'S1B', 'S2'] },
      ],
      updates: [
        { id: 'U1', type: 'VENUE_CLOSE', atSlotId: 'S1B', venueIds: ['A'] },
        { id: 'U2', type: 'BUDGET_CHANGE', atSlotId: 'S2', delta: 0 },
      ],
    }));

    expect(res.snapshots.at(0)?.assignments.filter((a) => a.status === 'scheduled')).toHaveLength(2);
    const step1 = res.snapshots.at(1)!;
    const eA1 = step1.assignments.find((a) => a.eventId === 'E_A')!;
    expect(eA1.status).toBe('scheduled');
    expect(eA1.slotId).toBe('S2');
    expect(step1.impact.eventsCompletedLocked).toBe(0);
    expect(step1.validation.valid).toBe(true);

    const step2 = res.snapshots.at(2)!;
    const eB2 = step2.assignments.find((a) => a.eventId === 'E_B')!;
    expect(eB2.status).toBe('completed');
    expect(step2.impact.eventsCompletedLocked).toBe(1);
    expect(step2.validation.valid).toBe(true);
  });

  it('3. propagates partial outages to physically overlapping slot IDs while preserving non-overlapping slots', () => {
    const slots: Slot[] = [
      { id: 'S_EARLY', index: 0, day: 1, start: '08:00', end: '09:00' },
      { id: 'S_LONG', index: 1, day: 1, start: '09:00', end: '11:00' },
      { id: 'S_MID', index: 2, day: 1, start: '10:00', end: '11:00' },
      { id: 'S_LATE', index: 3, day: 1, start: '11:00', end: '12:00' },
    ];
    const baseScenario = makeBase({
      slots,
      venues: [{ id: 'A', name: 'Room A', capacity: 100, costPerSlot: 500, closedSlotIds: [] }],
      volunteers: [{ id: 'P', name: 'Vol P', availableSlotIds: ['S_EARLY', 'S_LONG', 'S_MID', 'S_LATE'] }],
    });
    const w0 = createInitialWorldState(baseScenario);

    const wVenue = applyUpdateToWorldState(w0, { id: 'U1', type: 'VENUE_CLOSE', atSlotId: 'S_EARLY', venueIds: ['A'], slotIds: ['S_MID'] });
    expect(wVenue.venues.get('A')?.closedSlotIds).toContain('S_LONG');
    expect(wVenue.venues.get('A')?.closedSlotIds).not.toContain('S_EARLY');
    expect(wVenue.venues.get('A')?.closedSlotIds).not.toContain('S_LATE');

    const wVol = applyUpdateToWorldState(w0, { id: 'U2', type: 'VOLUNTEER_UNAVAILABLE', atSlotId: 'S_EARLY', volunteerIds: ['P'], slotIds: ['S_MID'] });
    expect(wVol.volunteers.get('P')?.availableSlotIds).not.toContain('S_LONG');
    expect(wVol.volunteers.get('P')?.availableSlotIds).toContain('S_EARLY');
    expect(wVol.volunteers.get('P')?.availableSlotIds).toContain('S_LATE');

    const wSpk = applyUpdateToWorldState(w0, { id: 'U3', type: 'SPEAKER_CANCEL', atSlotId: 'S_EARLY', speakerId: 'Q', slotIds: ['S_MID'] });
    expect(wSpk.speakerUnavailableSlots.get('Q')?.has('S_LONG')).toBe(true);
    expect(wSpk.speakerUnavailableSlots.get('Q')?.has('S_EARLY')).toBe(false);
    expect(wSpk.speakerUnavailableSlots.get('Q')?.has('S_LATE')).toBe(false);
  });

  it('4. interrupts running event on ATTENDANCE_CHANGE overflow and keeps completed-conflict invalid at Step 1+', () => {
    const slots: Slot[] = [
      { id: 'S1', index: 0, day: 1, start: '09:00', end: '10:00' },
      { id: 'S2', index: 1, day: 1, start: '10:00', end: '11:00' },
    ];
    const runRes = solveScenario(makeBase({
      slots,
      venues: [{ id: 'A', name: 'Room A', capacity: 150, costPerSlot: 500, closedSlotIds: [] }],
      events: [{
        id: 'E_RUN', name: 'Running', category: 'workshop', priority: 8,
        expectedAttendance: 120, durationSlots: 2, minVolunteers: 0, baseCost: 1000,
        scheduledSlotId: 'S1', scheduledVenueId: 'A',
      }],
      updates: [
        { id: 'U1', type: 'BUDGET_CHANGE', atSlotId: 'S2', delta: 0 },
        { id: 'U2', type: 'ATTENDANCE_CHANGE', atSlotId: 'S2', eventId: 'E_RUN', expectedAttendance: 190 },
      ],
    }));
    expect(runRes.snapshots.at(1)?.assignments.at(0)?.status).toBe('in_progress');
    expect(runRes.snapshots.at(2)?.assignments.at(0)?.status).toBe('cancelled');
    expect(runRes.snapshots.at(2)?.validation.valid).toBe(true);

    const conflictRes = solveScenario(makeBase({
      slots,
      venues: [{ id: 'A', name: 'Small', capacity: 120, costPerSlot: 500, closedSlotIds: [] }],
      events: [{
        id: 'X', name: 'Conflict', category: 'keynote', priority: 9,
        expectedAttendance: 200, durationSlots: 1, minVolunteers: 0, baseCost: 1000,
        scheduledSlotId: 'S1', scheduledVenueId: 'A', initialStatus: 'completed',
      }],
      updates: [{ id: 'U1', type: 'BUDGET_CHANGE', atSlotId: 'S2', delta: 0 }],
    }));
    expect(conflictRes.snapshots.at(0)?.validation.valid).toBe(false);
    expect(conflictRes.snapshots.at(0)?.validation.violations.map((v) => v.code)).toContain('CAPACITY');
    expect(conflictRes.snapshots.at(1)?.validation.valid).toBe(false);
    expect(conflictRes.snapshots.at(1)?.validation.violations.map((v) => v.code)).toContain('CAPACITY');
  });

  it('5. independent validator rejects all 4 tampered physical-time / running-capacity snapshot copies', () => {
    // (a) Staggered 09:00-11:00 event tampered to completed at 10:00 clock -> LOCKED_CHANGED
    const staggerScenario = makeBase({
      slots: [
        { id: 'S_LONG', index: 0, day: 1, start: '09:00', end: '11:00' },
        { id: 'S_MID', index: 1, day: 1, start: '10:00', end: '11:00' },
      ],
      events: [{
        id: 'E_LONG', name: 'Long', category: 'talk', priority: 8,
        expectedAttendance: 50, durationSlots: 1, minVolunteers: 0, baseCost: 500,
        scheduledSlotId: 'S_LONG', scheduledVenueId: 'A',
      }],
      updates: [{ id: 'U1', type: 'BUDGET_CHANGE', atSlotId: 'S_MID', delta: 0 }],
    });
    const staggerRes = solveScenario(staggerScenario);
    const wStagger = applyUpdateToWorldState(createInitialWorldState(staggerScenario), staggerScenario.updates.at(0)!);
    const badA = structuredClone(staggerRes.snapshots.at(1)!);
    badA.assignments.at(0)!.status = 'completed';
    const valA = validateSnapshot(wStagger, badA, staggerRes.snapshots.at(0)!);
    expect(valA.valid).toBe(false);
    expect(valA.violations.map((v) => v.code)).toContain('LOCKED_CHANGED');

    // (b) Running in_progress event tampered to stay in 150-seat room after surge to 190 -> CAPACITY
    const surgeScenario = makeBase({
      slots: [
        { id: 'S1', index: 0, day: 1, start: '09:00', end: '10:00' },
        { id: 'S2', index: 1, day: 1, start: '10:00', end: '11:00' },
      ],
      venues: [{ id: 'A', name: 'A', capacity: 150, costPerSlot: 500, closedSlotIds: [] }],
      events: [{
        id: 'E_RUN', name: 'Run', category: 'talk', priority: 8,
        expectedAttendance: 120, durationSlots: 2, minVolunteers: 0, baseCost: 500,
        scheduledSlotId: 'S1', scheduledVenueId: 'A',
      }],
      updates: [
        { id: 'U1', type: 'BUDGET_CHANGE', atSlotId: 'S2', delta: 0 },
        { id: 'U2', type: 'ATTENDANCE_CHANGE', atSlotId: 'S2', eventId: 'E_RUN', expectedAttendance: 190 },
      ],
    });
    const surgeRes = solveScenario(surgeScenario);
    const wSurge = surgeScenario.updates.reduce(applyUpdateToWorldState, createInitialWorldState(surgeScenario));
    const badB = structuredClone(surgeRes.snapshots.at(1)!);
    badB.step = 2;
    badB.updateId = 'U2';
    const valB = validateSnapshot(wSurge, badB, surgeRes.snapshots.at(1)!);
    expect(valB.valid).toBe(false);
    expect(valB.violations.map((v) => v.code)).toContain('CAPACITY');

    // (c) Scheduled event placed in S_LONG (09:00-11:00) when Venue A closed on S_MID (10:00-11:00) -> VENUE_CLOSED
    const outageScenario = makeBase({
      slots: [
        { id: 'S_EARLY', index: 0, day: 1, start: '08:00', end: '09:00' },
        { id: 'S_LONG', index: 1, day: 1, start: '09:00', end: '11:00' },
        { id: 'S_MID', index: 2, day: 1, start: '10:00', end: '11:00' },
      ],
      events: [{
        id: 'E_LONG', name: 'Long', category: 'talk', priority: 8,
        expectedAttendance: 50, durationSlots: 1, minVolunteers: 0, baseCost: 500,
        scheduledSlotId: 'S_LONG', scheduledVenueId: 'A',
      }],
    });
    const outageRes = solveScenario(outageScenario);
    const wOutage = applyUpdateToWorldState(createInitialWorldState(outageScenario), { id: 'U1', type: 'VENUE_CLOSE', atSlotId: 'S_EARLY', venueIds: ['A'], slotIds: ['S_MID'] });
    const valC = validateSnapshot(wOutage, structuredClone(outageRes.snapshots.at(0)!), null);
    expect(valC.valid).toBe(false);
    expect(valC.violations.map((v) => v.code)).toContain('VENUE_CLOSED');

    // (d) Unlocked event placed in 09:00 slot when clock is 10:00 -> PAST_SLOT_ASSIGNMENT
    const pastScenario = makeBase({
      slots: [
        { id: 'S_LONG', index: 0, day: 1, start: '09:00', end: '11:00' },
        { id: 'S_MID', index: 1, day: 1, start: '10:00', end: '11:00' },
      ],
      events: [{
        id: 'E_PAST', name: 'Past', category: 'talk', priority: 8,
        expectedAttendance: 50, durationSlots: 1, minVolunteers: 0, baseCost: 500,
        scheduledSlotId: 'S_LONG', scheduledVenueId: 'A',
      }],
    });
    const pastRes = solveScenario(pastScenario);
    const wPast = applyUpdateToWorldState(createInitialWorldState(pastScenario), { id: 'U1', type: 'BUDGET_CHANGE', atSlotId: 'S_MID', delta: 0 });
    const valD = validateSnapshot(wPast, structuredClone(pastRes.snapshots.at(0)!), null);
    expect(valD.valid).toBe(false);
    expect(valD.violations.map((v) => v.code)).toContain('PAST_SLOT_ASSIGNMENT');
  });
});
