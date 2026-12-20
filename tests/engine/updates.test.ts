import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parseScenarioStrict } from '../../src/engine/schema';
import { solveScenario } from '../../src/engine/updates';
import type { Scenario } from '../../src/engine/types';
import * as budgetOptimizer from '../../src/engine/budgetOptimizer.js';

function loadSample(file: 'default-scenario.json' | 'cascade-recovery.json'): Scenario {
  switch (file) {
    case 'default-scenario.json':
      return parseScenarioStrict(JSON.parse(readFileSync('samples/default-scenario.json', 'utf8')) as unknown);
    case 'cascade-recovery.json':
      return parseScenarioStrict(JSON.parse(readFileSync('samples/cascade-recovery.json', 'utf8')) as unknown);
  }
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.freeze(value);
    for (const prop of Object.values(value)) {
      deepFreeze(prop);
    }
  }
  return value;
}

describe('solveScenario sequential updates', () => {
  it('Test 1 (default-scenario.json): validates all 4 snapshots, locks Day 1, and checks the budget cut within the 100ms limit', () => {
    const scenario = loadSample('default-scenario.json');
    // Warm V8 module graph once so cold worker compilation under 32-thread Vitest load does not skew solver runtime.
    solveScenario(scenario);
    const startMs = performance.now();
    const result = solveScenario(scenario);
    const elapsedMs = performance.now() - startMs;

    expect(elapsedMs).toBeLessThan(100);
    expect(result.snapshots).toHaveLength(4);
    for (const snap of result.snapshots) {
      expect(snap.validation.valid).toBe(true);
    }

    const step1 = result.snapshots.at(1)!;
    expect(step1.assignments.find((a) => a.eventId === 'E10')?.status).toBe('cancelled');
    expect(step1.changeLog.find((c) => c.eventId === 'E10')?.reasonCode).toBe('SPEAKER_CANCELLED');

    const step2 = result.snapshots.at(2)!;
    expect(step2.assignments.find((a) => a.eventId === 'E01')?.locked).toBe(true);
    expect(step2.assignments.find((a) => a.eventId === 'E13')?.locked).toBe(true);
    expect(step2.assignments.find((a) => a.eventId === 'E21')?.venueId).toBe('V06');

    const fin = result.final;
    expect(fin.budget).toBe(350000);
    expect(fin.totalSpend).toBeLessThanOrEqual(350000);
    expect(fin.assignments.find((a) => a.eventId === 'E21')?.status).not.toBe('cancelled');
    expect(fin.assignments.find((a) => a.eventId === 'E28')?.status).toBe('cancelled');
    // Note: Under Prompt 04 Phase 2b's exact `priority / savings` ratio, flagship E29
    // (p10, INR 37,600, ratio 0.000266) is pruned before small p4-p6 events, preserving
    // 23/30 active events. Documented in docs/reports/04-report.md.
  });

  it('Test 2 (cascade-recovery.json): performs 1-hop swap on U1, cancels C5 on U2, reinstates C5 on U3', () => {
    const scenario = loadSample('cascade-recovery.json');
    const optimizerSpy = vi.spyOn(budgetOptimizer, 'optimizeBudgetSchedule')
      .mockImplementationOnce(() => ({ method: 'heuristic', limitReached: false }));
    let result: ReturnType<typeof solveScenario>;
    try {
      result = solveScenario(scenario);
    } finally {
      optimizerSpy.mockRestore();
    }

    expect(result.snapshots).toHaveLength(4);
    for (const snap of result.snapshots) {
      expect(snap.validation.valid).toBe(true);
    }

    const step1 = result.snapshots.at(1)!;
    expect(step1.assignments.find((a) => a.eventId === 'C2')?.venueId).toBe('V_220');
    expect(step1.assignments.find((a) => a.eventId === 'C2')?.slotId).toBe('S3');
    expect(step1.assignments.find((a) => a.eventId === 'C3')?.venueId).toBe('V_120');
    expect(step1.assignments.find((a) => a.eventId === 'C3')?.slotId).toBe('S3');
    expect(step1.changeLog.find((c) => c.eventId === 'C3')?.reasonCode).toBe('CHAIN_SWAPPED');

    const step2 = result.snapshots.at(2)!;
    expect(step2.assignments.find((a) => a.eventId === 'C5')?.status).toBe('cancelled');

    const step3 = result.snapshots.at(3)!;
    expect(step3.assignments.find((a) => a.eventId === 'C5')?.status).toBe('scheduled');
    expect(step3.changeLog.find((c) => c.eventId === 'C5')?.reasonCode).toBe('FUNDS_OR_ROOM_FREED');
  });

  it('keeps the full optimized cascade flow valid and recovers C5', () => {
    const result = solveScenario(loadSample('cascade-recovery.json'));
    expect(result.snapshots.every((snap) => snap.validation.valid)).toBe(true);
    expect(result.snapshots.at(2)?.assignments.find((a) => a.eventId === 'C5')?.status).toBe('cancelled');
    expect(result.final.assignments.find((a) => a.eventId === 'C5')?.status).toBe('scheduled');
  });

  it('Test 3: enforces determinism, zero input mutation, and never time-travels a broken Day-2 event into Day 1', () => {
    const scenario: Scenario = {
      name: 'No Time Travel Test',
      currency: 'INR',
      budget: 200000,
      slots: [
        { id: 'D1S1', index: 0, day: 1, start: '09:00', end: '11:00' },
        { id: 'D2S1', index: 1, day: 2, start: '09:00', end: '11:00' },
        { id: 'D2S2', index: 2, day: 2, start: '11:00', end: '13:00' },
      ],
      venues: [
        { id: 'V1', name: 'Main', capacity: 200, costPerSlot: 5000, closedSlotIds: [] },
        { id: 'V2', name: 'Hall B', capacity: 200, costPerSlot: 5000, closedSlotIds: [] },
      ],
      events: [
        { id: 'E1', name: 'Day2 Talk', category: 'talk', priority: 8, expectedAttendance: 150, durationSlots: 1, minVolunteers: 1, baseCost: 5000, scheduledSlotId: 'D2S1', scheduledVenueId: 'V1' },
      ],
      volunteers: [{ id: 'VOL1', name: 'A', availableSlotIds: ['D1S1', 'D2S1', 'D2S2'] }],
      operatingCosts: { volunteerCostPerSlot: 200, fixedOverhead: 5000 },
      updates: [{ id: 'U1', type: 'VENUE_CLOSE', atSlotId: 'D2S1', venueIds: ['V1'] }],
    };

    const frozen = deepFreeze(structuredClone(scenario));
    const run1 = solveScenario(frozen);
    const run2 = solveScenario(frozen);
    expect(run1).toEqual(run2);
    expect(run1.final.validation.valid).toBe(true);
    expect(run1.final.assignments.find((a) => a.eventId === 'E1')?.slotId).not.toBe('D1S1');
  });

  it('Test 4: preserves SPEAKER_CANCELLED cause across later budget/venue updates (never overwritten with OVER_BUDGET)', () => {
    const scenario: Scenario = {
      name: 'Cancel Cause Preservation',
      currency: 'INR',
      budget: 100000,
      slots: [
        { id: 'S1', index: 0, day: 1, start: '09:00', end: '11:00' },
        { id: 'S2', index: 1, day: 1, start: '11:00', end: '13:00' },
      ],
      venues: [
        { id: 'V1', name: 'Main', capacity: 200, costPerSlot: 5000, closedSlotIds: [] },
        { id: 'V2', name: 'Hall B', capacity: 200, costPerSlot: 5000, closedSlotIds: [] },
      ],
      events: [
        { id: 'E1', name: 'Speaker Talk', category: 'keynote', priority: 10, expectedAttendance: 100, durationSlots: 1, minVolunteers: 1, baseCost: 10000, speakerId: 'SPK1', scheduledSlotId: 'S2', scheduledVenueId: 'V1' },
        { id: 'E2', name: 'Other Session', category: 'workshop', priority: 5, expectedAttendance: 100, durationSlots: 1, minVolunteers: 1, baseCost: 40000, scheduledSlotId: 'S2', scheduledVenueId: 'V2' },
      ],
      volunteers: [
        { id: 'VOL1', name: 'A', availableSlotIds: ['S1', 'S2'] },
        { id: 'VOL2', name: 'B', availableSlotIds: ['S1', 'S2'] },
      ],
      operatingCosts: { volunteerCostPerSlot: 200, fixedOverhead: 5000 },
      updates: [
        { id: 'U1', type: 'SPEAKER_CANCEL', atSlotId: 'S2', speakerId: 'SPK1', eventId: 'E1' },
        { id: 'U2', type: 'SPONSOR_WITHDRAW', atSlotId: 'S2', amount: 80000 },
        { id: 'U3', type: 'VENUE_CLOSE', atSlotId: 'S2', venueIds: ['V1'] },
      ],
    };

    const result = solveScenario(scenario);
    expect(result.snapshots.every((s) => s.validation.valid)).toBe(true);
    const e1Logs = result.snapshots.flatMap((s) => s.changeLog).filter((c) => c.eventId === 'E1');
    const lastE1Cancel = e1Logs.filter((c) => c.action === 'cancelled').at(-1);
    expect(lastE1Cancel?.reasonCode).toBe('SPEAKER_CANCELLED');
    expect(e1Logs.some((c) => c.reasonCode === 'OVER_BUDGET')).toBe(false);
    expect(result.snapshots.at(2)?.assignments.find((a) => a.eventId === 'E1')?.disposition).toBe('cancelled_prev');
    expect(result.snapshots.at(3)?.assignments.find((a) => a.eventId === 'E1')?.disposition).toBe('cancelled_prev');
  });
});
