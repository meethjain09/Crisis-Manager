import { useMemo } from 'react';
import {
  buildStepWorlds,
  createInitialWorldState,
  solveScenario,
  safeParseScenarioStrict,
  type Scenario,
  type Snapshot,
  type SolveResult,
  type WorldState,
} from '../../engine';
import { createMinimalCustomScenario } from '../../data/presets';
import type { PlanDraft } from './planDraftStore';

export function useWorkspaceSolve(params: {
  scenario: Scenario;
  fallbackScenario: Scenario;
  activeDraft: PlanDraft | null;
  activeStep: number;
}): {
  solveResult: SolveResult;
  blocked: boolean;
  maxStep: number;
  clampedStep: number;
  activeSnapshot: Snapshot;
  prevSnapshot: Snapshot | null;
  activeWorld: WorldState;
} {
  const { scenario, fallbackScenario, activeDraft, activeStep } = params;

  const { solveResult, stepWorlds, issues } = useMemo(() => {
    const solve = (input: Scenario, issues: string[]) => {
      const result = solveScenario(input);
      return { solveResult: result, stepWorlds: buildStepWorlds(input, result), issues };
    };
    const checked = safeParseScenarioStrict(scenario);
    let issues = activeDraft?.issues ?? (checked.success ? [] : checked.error.issues.map(i => i.message));
    if (!activeDraft && checked.success) {
      try {
        return solve(scenario, []);
      } catch (error) {
        issues = [error instanceof Error ? error.message : 'Unable to calculate the plan'];
      }
    }
    if (!issues.length) issues = ['Pending draft'];
    if (fallbackScenario !== scenario && safeParseScenarioStrict(fallbackScenario).success) {
      try { return solve(fallbackScenario, issues); } catch { /* The saved plan also failed. */ }
    }
    return solve(createMinimalCustomScenario(), issues);
  }, [scenario, fallbackScenario, activeDraft]);

  const maxStep = Math.max(0, solveResult.snapshots.length - 1);
  const clampedStep = Math.max(0, Math.min(activeStep, maxStep));
  const baseSnapshot = solveResult.snapshots.at(clampedStep) ?? solveResult.final;
  const prevSnapshot = clampedStep > 0 ? (solveResult.snapshots.at(clampedStep - 1) ?? null) : null;

  const activeSnapshot = useMemo(() => {
    if (!issues.length) return baseSnapshot;
    const draftViolations = issues.map((message) => ({
      code: 'INVALID_DRAFT' as const,
      message,
    }));
    return {
      ...baseSnapshot,
      search: undefined,
      updateSummary: 'Draft has no validated result',
      validation: {
        valid: false,
        violations: draftViolations,
      },
    };
  }, [baseSnapshot, issues]);

  const activeWorld = useMemo(
    () => stepWorlds.at(clampedStep) ?? createInitialWorldState(fallbackScenario),
    [stepWorlds, clampedStep, fallbackScenario],
  );

  return { blocked: issues.length > 0, solveResult, maxStep, clampedStep, activeSnapshot, prevSnapshot, activeWorld };
}
