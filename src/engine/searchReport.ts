import type { BudgetSearchReport, Snapshot } from './types.js';

type SearchMethod = Pick<BudgetSearchReport, 'method' | 'limitReached'>;

export function finalizeBudgetSearch(snapshot: Snapshot, search: SearchMethod): BudgetSearchReport {
  const deficit = snapshot.commitmentDeficit;
  const outcome = snapshot.validation.valid ? 'feasible' : deficit > 0 ? 'deficit' : 'unresolved';
  return {
    ...search,
    outcome,
    ...(deficit > 0 ? { deficit } : {}),
  };
}
