import {
  assertSafeUploadPayload, normalizeScenarioInput, RULES_VERSION, safeParseScenarioStrict,
  scenarioRevision, solveScenario, type CsvImportDefaults, type Scenario, type Snapshot,
  type SolveResult, type WorldState,
} from '../../engine';

export function exportEligibility(scenario: Scenario, result: SolveResult, snapshot: Snapshot, world: WorldState) {
  const current = result.rulesVersion === RULES_VERSION && snapshot.rulesVersion === RULES_VERSION &&
    world.rulesVersion === RULES_VERSION && result.snapshots.at(snapshot.step) === snapshot &&
    snapshot.step === world.step && snapshot.scenarioRevision === world.scenarioRevision &&
    safeParseScenarioStrict(scenario).success && scenarioRevision(scenario) === result.scenarioRevision;
  const full = current && result.snapshots.every(step => step.validation.valid);
  return {current, full, step: current && snapshot.validation.valid, diagnostic: current && !full};
}

export function replayPreview(text: string, defaults: CsvImportDefaults) {
  if (text.trimStart().startsWith('{')) {
    assertSafeUploadPayload(text);
    const data: unknown = JSON.parse(text);
    if (data && typeof data === 'object' && Object.hasOwn(data, 'scenario')) {
      const normalized = normalizeScenarioInput(Reflect.get(data, 'scenario'), defaults);
      const saved = Reflect.get(data, 'result') ?? data;
      const previous = saved?.final;
      if (!previous || typeof previous.totalSpend !== 'number') return normalized;
      const replay = solveScenario(normalized.scenario);
      const oldRules = typeof saved.rulesVersion === 'string' ? saved.rulesVersion : 'unversioned';
      const changed = replay.snapshots.filter(s => {
        const old = saved.snapshots?.[s.step] ?? (s.step === replay.final.step ? previous : null);
        return s.totalSpend !== old?.totalSpend || s.remainingFunds !== old?.remainingFunds ||
          JSON.stringify(old?.assignments) !== JSON.stringify(s.assignments);
      });
      return {
        ...normalized,
        replay: {
          priorRules: oldRules, before: previous.totalSpend, after: replay.final.totalSpend,
          changedSteps: changed.map(s => s.step),
          preserve: oldRules !== RULES_VERSION || changed.length > 0,
        },
      };
    }
  }
  return normalizeScenarioInput(text, defaults);
}
