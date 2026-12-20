import { describe, expect, it } from 'vitest';
import { solveScenario } from '../../src/engine/updates';
import { generateScenario } from './fuzzScenario';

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
