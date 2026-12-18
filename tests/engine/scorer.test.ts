import { describe, expect, it } from 'vitest';
import { computeActiveEventCost } from '../../src/engine/cost';
import { computeRubricScore } from '../../src/engine/scorer';
import { createInitialWorldState } from '../../src/engine/worldState';
import type { Scenario, Snapshot } from '../../src/engine/types';

function makeScenario(): Scenario {
  return {
    name: 'Scorer Test',
    currency: 'INR',
    budget: 100000,
    slots: [{ id: 'S1', index: 0, day: 1, start: '09:00', end: '11:00' }],
    venues: [{ id: 'V1', name: 'Main', capacity: 200, costPerSlot: 5000, closedSlotIds: [] }],
    events: [
      { id: 'E1', name: 'Keynote', category: 'keynote', priority: 10, expectedAttendance: 180, durationSlots: 1, minVolunteers: 2, baseCost: 10000 },
    ],
    volunteers: [
      { id: 'VOL1', name: 'Asha', availableSlotIds: ['S1'] },
      { id: 'VOL2', name: 'Rohan', availableSlotIds: ['S1'] },
    ],
    operatingCosts: { volunteerCostPerSlot: 500, fixedOverhead: 5000 },
    updates: [],
  };
}

function makeSnapshot(world: ReturnType<typeof createInitialWorldState>, overrides: Partial<Snapshot> = {}): Snapshot {
  const cost = computeActiveEventCost(world.events.get('E1')!, world.venues.get('V1')!, 2, world.operatingCosts);
  const totalSpend = world.operatingCosts.fixedOverhead + cost.total;
  return {
    step: 0,
    updateId: null,
    updateSummary: 'test',
    clockSlotId: null,
    budget: world.budget,
    fixedOverhead: world.operatingCosts.fixedOverhead,
    lockedSpend: 0,
    totalSpend,
    remainingFunds: world.budget - totalSpend,
    assignments: [
      { eventId: 'E1', slotId: 'S1', slotIds: ['S1'], venueId: 'V1', volunteerIds: ['VOL1', 'VOL2'], status: 'scheduled', disposition: 'initial', locked: false, cost },
    ],
    unassignedVolunteerIds: [],
    unassignedBySlot: { S1: [] },
    changeLog: [],
    impact: {
      budgetBefore: world.budget,
      budgetAfter: world.budget,
      eventsCompletedLocked: 0,
      eventsKept: 1,
      eventsMoved: 0,
      eventsCancelledNow: 0,
      eventsReinstated: 0,
      spendDelta: 0,
      attendanceServedDelta: 0,
      priorityScoreDelta: 0,
    },
    validation: { valid: true, violations: [] },
    score: { completedEvents: 0, budgetEfficiency: 0, resourceAllocation: 0, disruptionAdaptation: 0, consistency: 0, total: 0 },
    ...overrides,
  };
}

describe('computeRubricScore', () => {
  it('scores a valid tight-fit plan at 100/100', () => {
    const world = createInitialWorldState(makeScenario());
    const score = computeRubricScore(world, makeSnapshot(world), null);
    expect(score).toEqual({
      completedEvents: 30,
      budgetEfficiency: 20,
      resourceAllocation: 20,
      disruptionAdaptation: 20,
      consistency: 10,
      total: 100,
    });
  });

  it('gives 0 completion credit to infeasible events and 0 budgetEfficiency when over budget', () => {
    const world = createInitialWorldState(makeScenario());
    const overBudgetSnap = makeSnapshot(world, {
      validation: { valid: false, violations: [{ code: 'OVER_BUDGET', message: 'over' }] },
    });
    const overScore = computeRubricScore(world, overBudgetSnap, null);
    expect(overScore.completedEvents).toBe(0);
    expect(overScore.budgetEfficiency).toBe(0);

    const capSnap = makeSnapshot(world, {
      validation: { valid: false, violations: [{ code: 'CAPACITY', eventId: 'E1', message: 'too small' }] },
    });
    expect(computeRubricScore(world, capSnap, null).completedEvents).toBe(0);
  });

  it('drops consistency score from 10 -> 5 -> 0 as consistency violations accumulate', () => {
    const world = createInitialWorldState(makeScenario());
    const one = makeSnapshot(world, {
      validation: { valid: false, violations: [{ code: 'COST_MISMATCH', message: 'm1' }] },
    });
    const two = makeSnapshot(world, {
      validation: {
        valid: false,
        violations: [
          { code: 'COST_MISMATCH', message: 'm1' },
          { code: 'CHANGELOG_INCONSISTENT', message: 'm2' },
        ],
      },
    });
    expect(computeRubricScore(world, one, null).consistency).toBe(5);
    expect(computeRubricScore(world, two, null).consistency).toBe(0);
  });
});
