import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parseScenarioStrict } from '../../src/engine/schema';
import { solveScenario } from '../../src/engine/updates';
import type { Scenario } from '../../src/engine/types';
import * as budgetOptimizer from '../../src/engine/budgetOptimizer.js';

function loadDemoCase(): Scenario {
  return parseScenarioStrict(JSON.parse(readFileSync('samples/demo-case.json', 'utf8')) as unknown);
}

describe('Official Demo Case — 30% Budget Drop & 200-Seat Workshop', () => {
  it('Test 1: moves WS200 to V_220 (never V_120) and hits exact INR 3,35,750 spend', () => {
    const scenario = loadDemoCase();
    const optimizerSpy = vi.spyOn(budgetOptimizer, 'optimizeBudgetSchedule')
      .mockImplementationOnce(() => ({ method: 'heuristic', limitReached: false }));
    let result: ReturnType<typeof solveScenario>;
    try {
      result = solveScenario(scenario);
    } finally {
      optimizerSpy.mockRestore();
    }

    expect(result.snapshots).toHaveLength(3);
    for (const snap of result.snapshots) {
      expect(snap.validation.valid).toBe(true);
    }

    const step0 = result.snapshots.at(0)!;
    expect(step0.totalSpend).toBe(463250);
    expect(step0.assignments.filter((a) => a.status !== 'cancelled')).toHaveLength(6);

    const step1 = result.snapshots.at(1)!;
    expect(step1.budget).toBe(350000);
    expect(step1.totalSpend).toBeLessThanOrEqual(350000);
    expect(step1.assignments.find((a) => a.eventId === 'EV1')?.locked).toBe(true);
    expect(step1.assignments.find((a) => a.eventId === 'EV1')?.status).toBe('completed');
    expect(step1.assignments.find((a) => a.eventId === 'EV2')?.locked).toBe(true);
    expect(step1.assignments.find((a) => a.eventId === 'EV2')?.status).toBe('completed');
    expect(step1.assignments.find((a) => a.eventId === 'EV6')?.status).toBe('cancelled');
    expect(step1.changeLog.find((c) => c.eventId === 'EV6')?.reasonCode).toBe('OVER_BUDGET');

    const step2 = result.final;
    const ws200 = step2.assignments.find((a) => a.eventId === 'WS200');
    expect(ws200?.status).toBe('scheduled');
    expect(ws200?.slotId).toBe('S3');
    expect(ws200?.venueId).toBe('V_220');
    expect(ws200?.venueId).not.toBe('V_120');

    // WS200 was already downsized from V_300 -> V_220 in Step 1 (U1 budget drop)
    // before V_300 closed in Step 2 (U2), so Step 2 leaves it unchanged in V_220.
    const wsLog =
      step2.changeLog.find((c) => c.eventId === 'WS200') ??
      step1.changeLog.find((c) => c.eventId === 'WS200');
    expect(wsLog?.reason).toContain('V_120');
    expect(step2.totalSpend).toBe(335750);
    expect(step2.remainingFunds).toBe(14250);
  });

  it('Test 2 (Variant B): moves WS200 to upcoming slot S4 in V_220 when V_220 is closed in S2 & S3', () => {
    const scenario = loadDemoCase();
    scenario.updates.push({
      id: 'U2_B',
      type: 'VENUE_CLOSE',
      atSlotId: 'S2',
      venueIds: ['V_220'],
      slotIds: ['S2', 'S3'],
      description: 'V_220 closed in S2 and S3; open in S4',
    });
    const result = solveScenario(scenario);
    for (const snap of result.snapshots) {
      expect(snap.validation.valid).toBe(true);
    }
    const ws200 = result.final.assignments.find((a) => a.eventId === 'WS200');
    expect(ws200?.status).toBe('scheduled');
    expect(ws200?.slotId).toBe('S4');
    expect(ws200?.venueId).toBe('V_220');
    expect(ws200?.venueId).not.toBe('V_120');
  });

  it('keeps the optimized real demo flow valid with WS200 in V_220 at S3', () => {
    const result = solveScenario(loadDemoCase());
    expect(result.snapshots.every((snap) => snap.validation.valid)).toBe(true);
    const ws200 = result.final.assignments.find((a) => a.eventId === 'WS200');
    expect(ws200).toMatchObject({ status: 'scheduled', slotId: 'S3', venueId: 'V_220' });
    expect(ws200?.venueId).not.toBe('V_120');
    expect(result.final.totalSpend).toBe(335750);
    expect(result.final.assignments.filter((a) => a.status !== 'cancelled').length).toBe(5);
  });

  it('Test 3 (Variant C): cleanly cancels WS200 (never placing in V_120) when no >=200 room remains open', () => {
    const scenario = loadDemoCase();
    scenario.updates = [
      { id: 'U1', type: 'SPONSOR_WITHDRAW', atSlotId: 'S2', percent: 30 },
      { id: 'U2', type: 'VENUE_CLOSE', atSlotId: 'S2', venueIds: ['V_300', 'V_220', 'V_MAIN'], slotIds: ['S2', 'S3', 'S4'] },
    ];
    const result = solveScenario(scenario);
    for (const snap of result.snapshots) {
      expect(snap.validation.valid).toBe(true);
    }
    const ws200 = result.final.assignments.find((a) => a.eventId === 'WS200');
    expect(ws200?.status).toBe('cancelled');
    expect(ws200?.venueId).toBeNull();
    expect(ws200?.cost.total).toBe(0);
  });
});
