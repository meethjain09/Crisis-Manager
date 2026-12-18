import { describe, expect, it } from 'vitest';
import { solveScenario } from '../../src/engine/updates';
import type { EventCategory, Scenario, Update } from '../../src/engine/types';

function nextRand(state: { seed: number }): number {
  state.seed = (Math.imul(state.seed, 1664525) + 1013904223) >>> 0;
  return state.seed / 0x1_0000_0000;
}

function randInt(state: { seed: number }, min: number, max: number): number {
  return min + Math.floor(nextRand(state) * (max - min + 1));
}

function pick<T>(state: { seed: number }, list: readonly T[]): T {
  const item = list.at(randInt(state, 0, list.length - 1));
  if (item === undefined) throw new Error('Cannot pick from empty list');
  return item;
}

const CATEGORIES: readonly EventCategory[] = ['keynote', 'workshop', 'competition', 'cultural', 'talk', 'other'];

function generateScenario(seed: number): Scenario {
  const rng = { seed };
  const slots = [
    { id: 'D1S1', index: 0, day: 1, start: '09:00', end: '11:00' },
    { id: 'D1S2', index: 1, day: 1, start: '11:00', end: '13:00' },
    { id: 'D1S3', index: 2, day: 1, start: '14:00', end: '16:00' },
    { id: 'D2S1', index: 3, day: 2, start: '09:00', end: '11:00' },
    { id: 'D2S2', index: 4, day: 2, start: '11:00', end: '13:00' },
    { id: 'D2S3', index: 5, day: 2, start: '14:00', end: '16:00' },
  ];
  const slotIds = slots.map((s) => s.id);
  const venues = [
    { id: 'V1', name: 'Main', capacity: 400, costPerSlot: 9000, closedSlotIds: [] },
    { id: 'V2', name: 'Hall 220', capacity: 220, costPerSlot: 5500, closedSlotIds: [] },
    { id: 'V3', name: 'Studio 160', capacity: 160, costPerSlot: 4000, closedSlotIds: [] },
    { id: 'V4', name: 'Room 120', capacity: 120, costPerSlot: 2500, closedSlotIds: [] },
    { id: 'V5', name: 'Lab 80', capacity: 80, costPerSlot: 1500, closedSlotIds: [] },
  ];
  const eventCount = randInt(rng, 7, 12);
  const events = Array.from({ length: eventCount }, (_, idx) => ({
    id: `E${idx + 1}`,
    name: `Event ${idx + 1}`,
    category: pick(rng, CATEGORIES),
    priority: randInt(rng, 1, 10),
    expectedAttendance: randInt(rng, 50, 260),
    durationSlots: nextRand(rng) < 0.2 ? 2 : 1,
    minVolunteers: randInt(rng, 1, 3),
    baseCost: randInt(rng, 3000, 14000),
    speakerId: nextRand(rng) < 0.5 ? `SPK${randInt(rng, 1, 5)}` : undefined,
    scheduledSlotId: pick(rng, slotIds),
    scheduledVenueId: pick(rng, venues).id,
  }));
  const volCount = randInt(rng, 10, 18);
  const volunteers = Array.from({ length: volCount }, (_, idx) => ({
    id: `VOL${idx + 1}`,
    name: `Vol ${idx + 1}`,
    availableSlotIds: slotIds.filter(() => nextRand(rng) < 0.8),
    maxSlots: randInt(rng, 2, 5),
  }));

  const updateCount = randInt(rng, 2, 5);
  const updates: Update[] = [];
  let clockIdx = 0;
  for (let u = 0; u < updateCount; u++) {
    clockIdx = Math.min(slots.length - 1, clockIdx + randInt(rng, 0, 2));
    const atSlotId = slots.at(clockIdx)?.id ?? 'D1S1';
    const roll = randInt(rng, 0, 5);
    const id = `U${u + 1}`;
    if (roll === 0) {
      updates.push({ id, type: 'SPEAKER_CANCEL', atSlotId, speakerId: `SPK${randInt(rng, 1, 5)}` });
    } else if (roll === 1) {
      updates.push({ id, type: 'VENUE_CLOSE', atSlotId, venueIds: [pick(rng, venues).id] });
    } else if (roll === 2) {
      updates.push({ id, type: 'SPONSOR_WITHDRAW', atSlotId, percent: randInt(rng, 10, 35) });
    } else if (roll === 3) {
      updates.push({ id, type: 'VOLUNTEER_UNAVAILABLE', atSlotId, volunteerIds: [pick(rng, volunteers).id] });
    } else if (roll === 4) {
      updates.push({ id, type: 'ATTENDANCE_CHANGE', atSlotId, eventId: pick(rng, events).id, expectedAttendance: randInt(rng, 70, 380) });
    } else {
      updates.push({ id, type: 'BUDGET_CHANGE', atSlotId, delta: randInt(rng, -25000, 40000) });
    }
  }

  return {
    name: `Fuzz Scenario ${seed}`,
    currency: 'INR',
    budget: randInt(rng, 120000, 220000),
    slots,
    venues,
    events,
    volunteers,
    operatingCosts: { volunteerCostPerSlot: 250, fixedOverhead: 15000 },
    updates,
  };
}

describe('Deterministic LCG fuzz suite (25 multi-update scenarios)', () => {
  it('maintains 100% validity across all feasible snapshots and produces identical output on replay', () => {
    for (let i = 1; i <= 25; i++) {
      const scenario = generateScenario(1000 + i * 7919);
      const run1 = solveScenario(scenario);
      const run2 = solveScenario(scenario);
      expect(run1).toEqual(run2);

      for (const snap of run1.snapshots) {
        if (snap.fixedOverhead + snap.lockedSpend <= snap.budget) {
          expect(snap.validation.valid).toBe(true);
        }
      }
    }
  });
});
