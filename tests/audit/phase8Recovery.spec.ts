import { expect, it } from 'vitest';
import first from '../../docs/reports/phase8/R1-L-0-10.json';
import second from '../../docs/reports/phase8/R2-Q-3-5.json';
import { normalizeScenarioInput, solveScenario } from '../../src/engine';
import { check } from './check';

it.each([[first, 23], [second, 27]] as const)('recovers the missed event in $name', (raw, count) => {
  const { scenario } = normalizeScenarioInput(raw);
  const result = solveScenario(scenario);
  expect(check(scenario, result.snapshots)).toEqual([]);
  expect(result.final.validation.valid).toBe(true);
  expect(result.final.assignments.filter(a => a.status !== 'cancelled')).toHaveLength(count);
  const prefix = solveScenario({ ...scenario, updates: scenario.updates.slice(0, -1) });
  expect(result.snapshots.at(-2)).toEqual(prefix.final);
});
