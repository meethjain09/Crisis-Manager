import { describe, expect, it } from 'vitest';
import {
  ZERO_COST,
  computeActiveEventCost,
  computeCancelledEventCost,
  computeLockedSpend,
  computeTotalSpend,
} from '../../src/engine/cost';

describe('cost helpers', () => {
  it('computes exact integer INR cost for a 1-slot active event', () => {
    const cost = computeActiveEventCost(
      { baseCost: 12000, durationSlots: 1 },
      { costPerSlot: 8000 },
      3,
      { volunteerCostPerSlot: 500 },
    );

    expect(cost).toEqual({
      base: 12000,
      venue: 8000,
      staff: 1500,
      sunk: 0,
      total: 21500,
    });
  });

  it('computes exact integer INR cost for a 2-slot active event', () => {
    const cost = computeActiveEventCost(
      { baseCost: 15000, durationSlots: 2 },
      { costPerSlot: 6000 },
      4,
      { volunteerCostPerSlot: 750 },
    );

    expect(cost).toEqual({
      base: 15000,
      venue: 12000,
      staff: 6000,
      sunk: 0,
      total: 33000,
    });
  });

  it('returns all zeros for cancelled event without sunkCost', () => {
    const cost = computeCancelledEventCost({});
    expect(cost).toEqual(ZERO_COST);
    expect(cost).not.toBe(ZERO_COST);
  });

  it('retains sunkCost in sunk and total when cancelled event has sunkCost', () => {
    const cost = computeCancelledEventCost({ sunkCost: 4500 });
    expect(cost).toEqual({
      base: 0,
      venue: 0,
      staff: 0,
      sunk: 4500,
      total: 4500,
    });
  });

  it('computes totalSpend including fixedOverhead, active, and sunk costs', () => {
    const assignments = [
      { cost: computeActiveEventCost({ baseCost: 10000, durationSlots: 1 }, { costPerSlot: 5000 }, 2, { volunteerCostPerSlot: 500 }) },
      { cost: computeCancelledEventCost({ sunkCost: 2000 }) },
      { cost: computeCancelledEventCost({}) },
    ];

    expect(computeTotalSpend(assignments, { fixedOverhead: 25000 })).toBe(43000);
  });

  it('computes lockedSpend across only locked assignments', () => {
    const assignments = [
      { locked: true, cost: { base: 10000, venue: 5000, staff: 1000, sunk: 0, total: 16000 } },
      { locked: false, cost: { base: 8000, venue: 4000, staff: 1000, sunk: 0, total: 13000 } },
      { locked: true, cost: { base: 0, venue: 0, staff: 0, sunk: 2500, total: 2500 } },
    ];

    expect(computeLockedSpend(assignments)).toBe(18500);
  });
});
