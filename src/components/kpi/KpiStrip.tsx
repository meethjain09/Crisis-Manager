import { BUDGET_WARN_RATIO, type Snapshot } from '../../engine';
import { formatInr } from '../../lib/format';

interface KpiStripProps {
  snapshot: Snapshot;
  onJumpToVolunteers: () => void;
  onOpenValidation: () => void;
}

export function KpiStrip({ snapshot, onJumpToVolunteers, onOpenValidation }: KpiStripProps) {
  const budgetRatio =
    snapshot.budget > 0
      ? Math.min(100, Math.round((snapshot.totalSpend / snapshot.budget) * 100))
      : 100;
  const overBudget = snapshot.totalSpend > snapshot.budget;
  const barColor = overBudget
    ? 'bg-rose-600'
    : budgetRatio > BUDGET_WARN_RATIO
      ? 'bg-amber-500'
      : 'bg-emerald-600';

  const totalCount = snapshot.assignments.length;
  const completedCount = snapshot.assignments.filter((a) => a.status === 'completed').length;
  const inProgressCount = snapshot.assignments.filter((a) => a.status === 'in_progress').length;
  const scheduledCount = snapshot.assignments.filter((a) => a.status === 'scheduled').length;
  const cancelledCount = snapshot.assignments.filter((a) => a.status === 'cancelled').length;
  const activeCount = totalCount - cancelledCount;
  const { impact, validation } = snapshot;
  const violationCount = validation.violations.length;

  return (
    <section
      aria-label="Key schedule metrics"
      className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-6 grid grid-cols-1 md:grid-cols-3 gap-4"
    >
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-2">
        <div className="text-xs font-medium text-slate-600 dark:text-slate-400">
          Budget Remaining
        </div>
        <div className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
          {formatInr(snapshot.remainingFunds)}{' '}
          <span className="text-xs font-normal text-slate-500 dark:text-slate-400">remaining</span>
        </div>
        <div className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
          Spend {formatInr(snapshot.totalSpend)} of {formatInr(snapshot.budget)}
        </div>
        <div
          role="progressbar"
          aria-label="Budget utilization"
          aria-valuemin={0}
          aria-valuemax={snapshot.budget}
          aria-valuenow={Math.min(snapshot.totalSpend, snapshot.budget)}
          className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
        >
          <div
            className={`h-full ${barColor} transition-all duration-150`}
            style={{ width: `${budgetRatio}%` }}
          />
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-2">
        <div className="text-xs font-medium text-slate-600 dark:text-slate-400">
          Events &amp; Staffing
        </div>
        <div className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
          {activeCount} / {totalCount} Active
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
          <span>
            {completedCount} completed · {inProgressCount > 0 ? `${inProgressCount} running · ` : ''}{scheduledCount} scheduled · {cancelledCount} cancelled
          </span>
          <button
            type="button"
            onClick={onJumpToVolunteers}
            className="font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
          >
            View staffing
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={onOpenValidation}
        className={`text-left rounded-xl border p-5 shadow-xs space-y-2 transition-colors ${
          validation.valid
            ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/30 hover:border-emerald-400 dark:hover:border-emerald-700'
            : 'border-rose-200 dark:border-rose-900 bg-rose-50/60 dark:bg-rose-950/30 hover:border-rose-400 dark:hover:border-rose-700'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
            Schedule Health
          </span>
          <span
            className={`text-xs font-bold ${
              validation.valid
                ? 'text-emerald-800 dark:text-emerald-300'
                : 'text-rose-800 dark:text-rose-300'
            }`}
          >
            {validation.valid ? 'VALID ✓' : 'INVALID'}
          </span>
        </div>
        <div className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
          {violationCount} violation{violationCount === 1 ? '' : 's'}
        </div>
        <div className="text-xs text-slate-600 dark:text-slate-400">
          {impact.eventsMoved} moved · {impact.eventsCancelledNow} cut{impact.eventsReinstated > 0 ? ` · ${impact.eventsReinstated} reinstated` : ''}
        </div>
      </button>
    </section>
  );
}
