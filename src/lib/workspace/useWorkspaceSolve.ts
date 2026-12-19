import { useMemo } from 'react';
import {
  buildStepWorlds,
  createInitialWorldState,
  solveScenario,
  type Scenario,
  type Snapshot,
  type SolveResult,
  type WorldState,
} from '../../engine';
import type { PlanDraft } from './planDraftStore';

export function useWorkspaceSolve(params: {
  scenario: Scenario;
  fallbackScenario: Scenario;
  activeDraft: PlanDraft | null;
  activeStep: number;
}): {
  solveResult: SolveResult;
  maxStep: number;
  clampedStep: number;
  activeSnapshot: Snapshot;
  prevSnapshot: Snapshot | null;
  activeWorld: WorldState;
} {
  const { scenario, fallbackScenario, activeDraft, activeStep } = params;

  const { solveResult, stepWorlds } = useMemo(() => {
    try {
      const result = solveScenario(scenario);
      return { solveResult: result, stepWorlds: buildStepWorlds(scenario, result) };
    } catch {
      const result = solveScenario(fallbackScenario);
      return { solveResult: result, stepWorlds: buildStepWorlds(fallbackScenario, result) };
    }
  }, [scenario, fallbackScenario]);

  const maxStep = Math.max(0, solveResult.snapshots.length - 1);
  const clampedStep = Math.min(activeStep, maxStep);
  const baseSnapshot = solveResult.snapshots.at(clampedStep) ?? solveResult.final;
  const prevSnapshot = clampedStep > 0 ? (solveResult.snapshots.at(clampedStep - 1) ?? null) : null;

  const activeSnapshot = useMemo(() => {
    if (!activeDraft) return baseSnapshot;
    const draftViolations = activeDraft.issues.map((message) => ({
      code: 'INVALID_SLOT' as const,
      message,
    }));
    return {
      ...baseSnapshot,
      validation: {
        valid: false,
        violations: [...draftViolations, ...baseSnapshot.validation.violations],
      },
    };
  }, [baseSnapshot, activeDraft]);

  const activeWorld = useMemo(
    () => stepWorlds.at(clampedStep) ?? createInitialWorldState(fallbackScenario),
    [stepWorlds, clampedStep, fallbackScenario],
  );

  return { solveResult, maxStep, clampedStep, activeSnapshot, prevSnapshot, activeWorld };
}
