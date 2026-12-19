import type { Assignment, CostBreakdown, FestEvent, OperatingCosts, Venue } from './types.js';

export const ZERO_COST: Readonly<CostBreakdown> = Object.freeze({
  base: 0,
  venue: 0,
  staff: 0,
  sunk: 0,
  total: 0,
});

export function computeActiveEventCost(
  event: Pick<FestEvent, 'baseCost' | 'durationSlots'>,
  venue: Pick<Venue, 'costPerSlot'>,
  volunteerCount: number,
  operatingCosts: Pick<OperatingCosts, 'volunteerCostPerSlot'>,
): CostBreakdown {
  const base = Math.round(event.baseCost);
  const venueCost = Math.round(venue.costPerSlot * event.durationSlots);
  const staff = Math.round(
    volunteerCount * operatingCosts.volunteerCostPerSlot * event.durationSlots,
  );
  const sunk = 0;
  const total = base + venueCost + staff;

  return {
    base,
    venue: venueCost,
    staff,
    sunk,
    total,
  };
}

export function computeCancelledEventCost(
  event: Pick<FestEvent, 'sunkCost'>,
): CostBreakdown {
  const sunk = Math.round(event.sunkCost ?? 0);
  if (sunk === 0) {
    return { ...ZERO_COST };
  }
  return {
    base: 0,
    venue: 0,
    staff: 0,
    sunk,
    total: sunk,
  };
}

export function computeTotalSpend(
  assignments: readonly Pick<Assignment, 'cost'>[],
  operatingCosts: Pick<OperatingCosts, 'fixedOverhead'>,
): number {
  return (
    Math.round(operatingCosts.fixedOverhead) +
    assignments.reduce((sum, assignment) => sum + Math.round(assignment.cost.total), 0)
  );
}

export function computeLockedSpend(
  assignments: readonly Pick<Assignment, 'locked' | 'cost'>[],
): number {
  return assignments.reduce(
    (sum, assignment) => (assignment.locked ? sum + Math.round(assignment.cost.total) : sum),
    0,
  );
}
