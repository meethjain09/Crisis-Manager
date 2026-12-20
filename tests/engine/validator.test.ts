import { describe, expect, it } from 'vitest';
import { computeActiveEventCost, computeLockedSpend, computeTotalSpend } from '../../src/engine/cost';
import { validateSnapshot } from '../../src/engine/validator';
import {
  applyUpdateToWorldState,
  computeUnassignedVolunteers,
  createInitialWorldState,
} from '../../src/engine/worldState';
import type { Assignment, Scenario, Snapshot, ViolationCode } from '../../src/engine/types';

function makeScenario(): Scenario {
  return {
    name: 'Validator Test Scenario',
    currency: 'INR',
    budget: 200000,
    slots: [
      { id: 'D1S1', index: 0, day: 1, start: '09:00', end: '11:00' },
      { id: 'D1S2', index: 1, day: 1, start: '11:00', end: '13:00' },
      { id: 'D2S1', index: 2, day: 2, start: '09:00', end: '11:00' },
    ],
    venues: [
      { id: 'V220', name: 'Hall 220', capacity: 220, costPerSlot: 8000, closedSlotIds: [] },
      { id: 'V120', name: 'Room 120', capacity: 120, costPerSlot: 4000, closedSlotIds: [] },
    ],
    events: [
      {
        id: 'E1',
        name: 'Morning Keynote',
        category: 'keynote',
        priority: 10,
        expectedAttendance: 200,
        durationSlots: 1,
        minVolunteers: 2,
        requiredSkills: ['AV'],
        baseCost: 10000,
        speakerId: 'SPK1',
      },
      {
        id: 'E2',
        name: 'Day 2 Workshop',
        category: 'workshop',
        priority: 8,
        expectedAttendance: 100,
        durationSlots: 1,
        minVolunteers: 1,
        baseCost: 5000,
        speakerId: 'SPK2',
        allowedSlotIds: ['D2S1'],
      },
    ],
    volunteers: [
      { id: 'VOL1', name: 'Asha', availableSlotIds: ['D1S1', 'D1S2', 'D2S1'], maxSlots: 2, skills: ['AV'] },
      { id: 'VOL2', name: 'Rohan', availableSlotIds: ['D1S1', 'D2S1'], maxSlots: 2 },
    ],
    operatingCosts: { volunteerCostPerSlot: 500, fixedOverhead: 10000 },
    updates: [],
  };
}

function buildSnapshot(
  scenario: Scenario,
  world: ReturnType<typeof createInitialWorldState>,
  assignments: Assignment[],
  overrides: Partial<Snapshot> = {},
): Snapshot {
  const totalSpend = computeTotalSpend(assignments, world.operatingCosts);
  const lockedSpend = computeLockedSpend(assignments);
  const { unassignedVolunteerIds, unassignedBySlot } = computeUnassignedVolunteers(world, assignments);
  return {
    scenarioRevision: world.scenarioRevision, rulesVersion: world.rulesVersion,
    step: world.step,
    updateId: null,
    updateSummary: 'test',
    clockSlotId: world.clockSlotId,
    budget: world.budget,
    fixedOverhead: world.operatingCosts.fixedOverhead,
    lockedSpend,
    incurredSpend: 10000 + lockedSpend,
    bookedSpend: totalSpend - 10000 - lockedSpend,
    commitmentDeficit: 0,
    totalSpend,
    remainingFunds: world.budget - totalSpend,
    assignments: assignments.map(a => ({ ...a, incurred: a.locked ? a.cost.total : 0, attempts: world.attempts.get(a.eventId) })),
    unassignedVolunteerIds,
    unassignedBySlot,
    changeLog: assignments.map((a) => ({
      updateId: null,
      cause: 'Initial timetable', statusBefore: null, statusAfter: a.status,
      costBreakdownBefore: null, costBreakdownAfter: a.cost,
      eventId: a.eventId,
      action: a.status === 'cancelled' ? 'cancelled' : 'scheduled',
      from: null,
      to: a.status === 'cancelled' ? null : { slotId: a.slotId, slotIds: a.slotIds, venueId: a.venueId, volunteerIds: a.volunteerIds },
      reasonCode: 'INITIAL_PLAN',
      reason: 'test',
      costBefore: 0,
      costAfter: a.cost.total,
      costDelta: a.cost.total,
    })),
    impact: {
      budgetBefore: scenario.budget,
      budgetAfter: world.budget,
      eventsCompletedLocked: 0,
      eventsKept: 2,
      eventsMoved: 0,
      eventsCancelledNow: 0,
      eventsReinstated: 0,
      budgetDelta: 0, overheadDelta: 0, noEffect: false, spendDelta: 0,
      attendanceServedDelta: 0,
      priorityScoreDelta: 0,
    },
    validation: { valid: true, violations: [] },
    ...overrides,
  };
}

function codes(result: ReturnType<typeof validateSnapshot>): ViolationCode[] {
  return result.violations.map((v) => v.code);
}

describe('validateSnapshot', () => {
  it('passes a valid Step-0 snapshot with zero violations', () => {
    const scenario = makeScenario();
    const w0 = createInitialWorldState(scenario);
    const e1 = w0.events.get('E1')!;
    const e2 = w0.events.get('E2')!;
    const v220 = w0.venues.get('V220')!;
    const v120 = w0.venues.get('V120')!;
    const snap = buildSnapshot(scenario, w0, [
      { eventId: 'E1', slotId: 'D1S1', slotIds: ['D1S1'], venueId: 'V220', volunteerIds: ['VOL1', 'VOL2'], status: 'scheduled', disposition: 'initial', locked: false, cost: computeActiveEventCost(e1, v220, 2, w0.operatingCosts) },
      { eventId: 'E2', slotId: 'D2S1', slotIds: ['D2S1'], venueId: 'V120', volunteerIds: ['VOL2'], status: 'scheduled', disposition: 'initial', locked: false, cost: computeActiveEventCost(e2, v120, 1, w0.operatingCosts) },
    ]);
    const res = validateSnapshot(w0, snap, null);
    expect(res.valid).toBe(true);
    expect(res.violations).toEqual([]);
  });

  it('catches capacity, venue_closed, double-bookings, volunteer, skill, speaker, budget, slot, and consistency violations', () => {
    const scenario = makeScenario();
    scenario.budget = 10000;
    scenario.venues[1]!.closedSlotIds = ['D1S2'];
    scenario.events[0]!.durationSlots = 2;
    const w0 = createInitialWorldState(scenario);
    const e1 = w0.events.get('E1')!;
    const v120 = w0.venues.get('V120')!;

    const snap = buildSnapshot(
      scenario,
      w0,
      [
        {
          eventId: 'E1',
          slotId: 'D1S2',
          slotIds: ['D1S2', 'D2S1'],
          venueId: 'V120',
          volunteerIds: ['VOL2'],
          status: 'scheduled',
          disposition: 'initial',
          locked: false,
          cost: computeActiveEventCost(e1, v120, 1, w0.operatingCosts),
        },
        {
          eventId: 'E2',
          slotId: 'D1S2',
          slotIds: ['D1S2'],
          venueId: 'V120',
          volunteerIds: ['VOL2', 'VOL2'],
          status: 'scheduled',
          disposition: 'initial',
          locked: false,
          cost: { base: 1, venue: 1, staff: 1, sunk: 0, total: 3 },
        },
      ],
      { changeLog: [], totalSpend: 99999 },
    );

    const w1 = applyUpdateToWorldState(w0, {
      id: 'U1',
      type: 'SPEAKER_CANCEL',
      atSlotId: 'D2S1',
      speakerId: 'SPK1',
    });
    const list = codes(validateSnapshot(w1, snap, null));

    expect(list).toContain('CAPACITY');
    expect(list).toContain('VENUE_CLOSED');
    expect(list).toContain('VENUE_DOUBLE_BOOKED');
    expect(list).toContain('VOLUNTEER_DOUBLE_BOOKED');
    expect(list).toContain('VOLUNTEER_UNAVAILABLE');
    expect(list).toContain('UNDERSTAFFED');
    expect(list).toContain('SKILL_MISMATCH');
    expect(list).toContain('SPEAKER_UNAVAILABLE');
    expect(list).toContain('OVER_BUDGET');
    expect(list).toContain('PAST_SLOT_ASSIGNMENT');
    expect(list).toContain('CROSSES_DAY');
    expect(list).toContain('NOT_ALLOWED_SLOT');
    expect(list).toContain('COST_MISMATCH');
    expect(list).toContain('CHANGELOG_INCONSISTENT');
  });

  it('catches VOLUNTEER_MAX_SLOTS and SPEAKER_DOUBLE_BOOKED', () => {
    const scenario = makeScenario();
    scenario.events[1]!.speakerId = 'SPK1';
    scenario.volunteers[0]!.maxSlots = 1;
    scenario.events[1]!.allowedSlotIds = ['D1S1'];
    const w0 = createInitialWorldState(scenario);
    const snap = buildSnapshot(scenario, w0, [
      {
        eventId: 'E1',
        slotId: 'D1S1',
        slotIds: ['D1S1'],
        venueId: 'V220',
        volunteerIds: ['VOL1', 'VOL2'],
        status: 'scheduled',
        disposition: 'initial',
        locked: false,
        cost: computeActiveEventCost(w0.events.get('E1')!, w0.venues.get('V220')!, 2, w0.operatingCosts),
      },
      {
        eventId: 'E2',
        slotId: 'D1S1',
        slotIds: ['D1S1'],
        venueId: 'V120',
        volunteerIds: ['VOL1'],
        status: 'scheduled',
        disposition: 'initial',
        locked: false,
        cost: computeActiveEventCost(w0.events.get('E2')!, w0.venues.get('V120')!, 1, w0.operatingCosts),
      },
    ]);
    const list = codes(validateSnapshot(w0, snap, null));
    expect(list).toContain('VOLUNTEER_MAX_SLOTS');
    expect(list).toContain('SPEAKER_DOUBLE_BOOKED');
  });

  it('does not falsely flag completed locked D1S1 event when speaker cancels/venue closes at D2S1, and flags LOCKED_CHANGED if mutated', () => {
    const scenario = makeScenario();
    const w0 = createInitialWorldState(scenario);
    const e1Cost = computeActiveEventCost(w0.events.get('E1')!, w0.venues.get('V220')!, 2, w0.operatingCosts);
    const e2Cost = computeActiveEventCost(w0.events.get('E2')!, w0.venues.get('V120')!, 1, w0.operatingCosts);

    const snap0 = buildSnapshot(scenario, w0, [
      { eventId: 'E1', slotId: 'D1S1', slotIds: ['D1S1'], venueId: 'V220', volunteerIds: ['VOL1', 'VOL2'], status: 'scheduled', disposition: 'initial', locked: false, cost: e1Cost },
      { eventId: 'E2', slotId: 'D2S1', slotIds: ['D2S1'], venueId: 'V120', volunteerIds: ['VOL2'], status: 'scheduled', disposition: 'initial', locked: false, cost: e2Cost },
    ]);

    const w1 = applyUpdateToWorldState(
      applyUpdateToWorldState(w0, { id: 'U1', type: 'SPEAKER_CANCEL', atSlotId: 'D2S1', speakerId: 'SPK1' }),
      { id: 'U2', type: 'VENUE_CLOSE', atSlotId: 'D2S1', venueIds: ['V220'] },
    );

    w1.attempts.set('E1', [{ number: 1, venueId: 'V220', volunteerIds: ['VOL1', 'VOL2'], fixedFee: 10000,
      worked: [{ slotId: 'D1S1', venueRate: 8000, staffRate: 500, end: '11:00' }] }]);
    const snap1Valid = buildSnapshot(
      scenario,
      w1,
      [
        { eventId: 'E1', slotId: 'D1S1', slotIds: ['D1S1'], venueId: 'V220', volunteerIds: ['VOL1', 'VOL2'], status: 'completed', disposition: 'locked', locked: true, cost: e1Cost },
        { eventId: 'E2', slotId: 'D2S1', slotIds: ['D2S1'], venueId: 'V120', volunteerIds: ['VOL2'], status: 'scheduled', disposition: 'unchanged', locked: false, cost: e2Cost },
      ],
      {
        updateId: 'U2',
        changeLog: [
          {
            updateId: 'U2',
            eventId: 'E1',
            cause: 'test', statusBefore: 'scheduled', statusAfter: 'completed',
            costBreakdownBefore: e1Cost, costBreakdownAfter: e1Cost,
            action: 'locked',
            from: { slotId: 'D1S1', slotIds: ['D1S1'], venueId: 'V220', volunteerIds: ['VOL1', 'VOL2'] },
            to: { slotId: 'D1S1', slotIds: ['D1S1'], venueId: 'V220', volunteerIds: ['VOL1', 'VOL2'] },
            reasonCode: 'EVENT_COMPLETED_LOCKED',
            reason: 'Completed before D2S1',
            costBefore: e1Cost.total,
            costAfter: e1Cost.total,
            costDelta: 0,
          },
        ],
        impact: {
          budgetBefore: scenario.budget, budgetAfter: w1.budget,
          eventsCompletedLocked: 1, eventsKept: 1, eventsMoved: 0,
          eventsCancelledNow: 0, eventsReinstated: 0,
          budgetDelta: 0, overheadDelta: 0, noEffect: false, spendDelta: 0, attendanceServedDelta: 0, priorityScoreDelta: 0,
        },
      },
    );
    expect(validateSnapshot(w1, snap1Valid, snap0)).toEqual({ valid: true, violations: [] });

    const snap1BadFrom = {
      ...snap1Valid,
      changeLog: [{ ...snap1Valid.changeLog[0]!, from: null }],
    };
    expect(codes(validateSnapshot(w1, snap1BadFrom, snap0))).toContain('CHANGELOG_INCONSISTENT');

    const snap1Mutated = {
      ...snap1Valid,
      assignments: [
        { ...snap1Valid.assignments[0]!, venueId: 'V120', locked: false, status: 'scheduled' as const },
        snap1Valid.assignments[1]!,
      ],
    };
    expect(codes(validateSnapshot(w1, snap1Mutated, snap0))).toContain('LOCKED_CHANGED');
  });
});
