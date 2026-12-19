import type { WorldState } from './worldState.js';
import type { RubricScore, Snapshot, ViolationCode } from './types.js';

const RESOURCE_CONFLICT_CODES = new Set<ViolationCode>([
  'CAPACITY',
  'VENUE_CLOSED',
  'VENUE_DOUBLE_BOOKED',
  'VOLUNTEER_DOUBLE_BOOKED',
  'VOLUNTEER_UNAVAILABLE',
  'VOLUNTEER_MAX_SLOTS',
  'SKILL_MISMATCH',
  'UNDERSTAFFED',
  'SPEAKER_DOUBLE_BOOKED',
]);

const CONSISTENCY_CODES = new Set<ViolationCode>([
  'COST_MISMATCH',
  'CHANGELOG_INCONSISTENT',
  'UNKNOWN_REFERENCE',
]);

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

export function computeRubricScore(
  world: WorldState,
  snapshot: Snapshot,
  step0Snapshot: Snapshot | null = null,
): RubricScore {
  const { validation } = snapshot;
  const violatingEventIds = new Set<string>();
  let overBudget = false;
  let resourceConflicts = false;
  let hasLockOrPastViolation = false;
  let consistencyViolations = 0;

  for (const violation of validation.violations) {
    if (violation.eventId !== undefined) violatingEventIds.add(violation.eventId);
    if (violation.code === 'OVER_BUDGET') overBudget = true;
    if (RESOURCE_CONFLICT_CODES.has(violation.code)) resourceConflicts = true;
    if (violation.code === 'LOCKED_CHANGED' || violation.code === 'PAST_SLOT_ASSIGNMENT') {
      hasLockOrPastViolation = true;
    }
    if (CONSISTENCY_CODES.has(violation.code)) consistencyViolations++;
  }

  const feasibleActive = snapshot.assignments.filter(
    (a) => a.status !== 'cancelled' && !overBudget && !violatingEventIds.has(a.eventId),
  );

  let totalPriority = 0;
  for (const event of world.events.values()) {
    totalPriority += event.priority;
  }

  let savedPriority = 0;
  for (const assignment of feasibleActive) {
    savedPriority += world.events.get(assignment.eventId)?.priority ?? 0;
  }

  const survivalRatio = totalPriority > 0 ? savedPriority / totalPriority : 1;
  const completedEvents = round1(clamp(30 * survivalRatio, 0, 30));

  let budgetEfficiency = 0;
  let resourceAllocation = 0;

  if (feasibleActive.length > 0) {
    const allVenues = Array.from(world.venues.values());
    let roomEconomySum = 0;
    let staffEconomySum = 0;
    let seatFitSum = 0;

    for (const assignment of feasibleActive) {
      const ev = world.events.get(assignment.eventId);
      const venue = assignment.venueId !== null ? world.venues.get(assignment.venueId) : undefined;
      if (!ev || !venue) continue;

      const fittingVenues = allVenues.filter((v) => v.capacity >= ev.expectedAttendance);
      const cheapestFittingSlotCost =
        fittingVenues.length > 0
          ? Math.min(...fittingVenues.map((v) => v.costPerSlot))
          : venue.costPerSlot;
      const tightestCapacity =
        fittingVenues.length > 0
          ? Math.min(...fittingVenues.map((v) => v.capacity))
          : venue.capacity;

      roomEconomySum +=
        venue.costPerSlot > 0 ? Math.min(1, cheapestFittingSlotCost / venue.costPerSlot) : 1;
      staffEconomySum +=
        assignment.volunteerIds.length > 0
          ? Math.min(1, ev.minVolunteers / assignment.volunteerIds.length)
          : 1;
      seatFitSum += venue.capacity > 0 ? Math.min(1, tightestCapacity / venue.capacity) : 1;
    }

    const count = feasibleActive.length;
    const roomEconomy = roomEconomySum / count;
    const staffEconomy = staffEconomySum / count;
    const avgSeatFit = seatFitSum / count;

    if (!overBudget && !(world.budget === 0 && snapshot.totalSpend > 0)) {
      budgetEfficiency = round1(
        clamp(20 * (0.5 * survivalRatio + 0.35 * roomEconomy + 0.15 * staffEconomy), 0, 20),
      );
    }

    const staffingHealth = resourceConflicts ? 0 : 1;
    resourceAllocation = round1(clamp(20 * (0.7 * avgSeatFit + 0.3 * staffingHealth), 0, 20));
  }

  let disruptionAdaptation = 0;
  if (snapshot.step === 0 || step0Snapshot === null) {
    disruptionAdaptation = validation.valid ? 20 : 0;
  } else if (!hasLockOrPastViolation) {
    const step0Budget = Math.max(1, step0Snapshot.budget);
    const budgetRatio = clamp(world.budget / step0Budget, 0.25, 1);
    const step0Priority = Math.max(
      1,
      step0Snapshot.assignments
        .filter((a) => a.status !== 'cancelled')
        .reduce((sum, a) => sum + (world.events.get(a.eventId)?.priority ?? 0), 0),
    );
    const normalizedRecovery = clamp(savedPriority / step0Priority / budgetRatio, 0, 1);
    const step0Map = new Map(step0Snapshot.assignments.map((a) => [a.eventId, a]));
    const keptPlacement = feasibleActive.filter((a) => {
      const prev = step0Map.get(a.eventId);
      return prev !== undefined && prev.slotId === a.slotId && prev.venueId === a.venueId;
    }).length;
    const stability = feasibleActive.length > 0 ? keptPlacement / feasibleActive.length : 0;
    disruptionAdaptation = round1(clamp(20 * (0.65 * normalizedRecovery + 0.35 * stability), 0, 20));
  }

  const consistency = consistencyViolations === 0 ? 10 : consistencyViolations === 1 ? 5 : 0;
  const total = clamp(
    Math.round(
      completedEvents + budgetEfficiency + resourceAllocation + disruptionAdaptation + consistency,
    ),
    0,
    100,
  );

  return {
    completedEvents,
    budgetEfficiency,
    resourceAllocation,
    disruptionAdaptation,
    consistency,
    total,
  };
}
