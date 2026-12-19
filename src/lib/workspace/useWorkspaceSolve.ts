import { useMemo } from 'react';
import {
  applyUpdateToWorldState,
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

  const solveResult = useMemo(() => {
    try {
      return solveScenario(scenario);
    } catch {
      return solveScenario(fallbackScenario);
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

  const activeWorld = useMemo(() => {
    const buildWorld = (target: Scenario): WorldState => {
      let world = createInitialWorldState(target);
      for (const update of target.updates.slice(0, clampedStep)) {
        world = applyUpdateToWorldState(world, update);
      }
      return world;
    };
    try {
      return buildWorld(scenario);
    } catch {
      return buildWorld(fallbackScenario);
    }
  }, [scenario, fallbackScenario, clampedStep]);

  return { solveResult, maxStep, clampedStep, activeSnapshot, prevSnapshot, activeWorld };
}
