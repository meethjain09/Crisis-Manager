import { BUDGET_WARN_RATIO, type Snapshot } from '../../engine';
import { formatInr, formatSignedInr } from '../../lib/format';

interface KpiStripProps {
  snapshot: Snapshot;
  onJumpToVolunteers: () => void;
  onOpenValidation: () => void;
}

export function KpiStrip({ snapshot, onJumpToVolunteers, onOpenValidation }: KpiStripProps) {
  const budgetRatio = snapshot.budget > 0 ? Math.min(100, Math.round((snapshot.totalSpend / snapshot.budget) * 100)) : 100;
  const overBudget = snapshot.totalSpend > snapshot.budget;
  const barColor = overBudget
    ? 'bg-rose-600'
    : budgetRatio > BUDGET_WARN_RATIO
      ? 'bg-amber-500'
      : 'bg-emerald-600';

  const totalCount = snapshot.assignments.length;
  const cancelledCount = snapshot.assignments.filter((a) => a.status === 'cancelled').length;
  const activeCount = totalCount - cancelledCount;
  const completedCount = snapshot.assignments.filter((a) => a.status === 'completed').length;
  const upcomingCount = snapshot.assignments.filter(
    (a) => a.status === 'scheduled' || a.status === 'in_progress',
  ).length;

  const slotIdleCounts = Object.values(snapshot.unassignedBySlot).map((ids) => ids.length);
  const idleInClockSlot =
    snapshot.clockSlotId !== null
      ? ((Reflect.get(snapshot.unassignedBySlot, snapshot.clockSlotId) as string[] | undefined)?.length ?? 0)
      : (slotIdleCounts.length > 0 ? Math.max(...slotIdleCounts) : 0);

  const { impact, validation } = snapshot;
  const violationCount = validation.violations.length;

  return (
    <section
      aria-label="Key schedule metrics"
      className="mx-auto max-w-[1440px] px-4 sm:px-6 pt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
    >
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-xs">
        <div className="text-xs font-medium text-slate-600 dark:text-slate-400">Spend &amp; Budget</div>
        <div className="mt-1 text-base font-bold text-slate-900 dark:text-slate-50">
          {formatInr(snapshot.totalSpend)}{' '}
          <span className="text-xs font-normal text-slate-600 dark:text-slate-400">
            of {formatInr(snapshot.budget)}
          </span>
        </div>
        <div className="mt-1 text-xs text-slate-700 dark:text-slate-300">
          Remaining: <span className="font-semibold">{formatInr(snapshot.remainingFunds)}</span>
        </div>
        <div
          role="progressbar"
          aria-label="Budget utilization"
          aria-valuemin={0}
          aria-valuemax={snapshot.budget}
          aria-valuenow={Math.min(snapshot.totalSpend, snapshot.budget)}
          className="mt-2 h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
        >
          <div className={`h-full ${barColor} transition-all duration-150`} style={{ width: `${budgetRatio}%` }} />
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-xs">
        <div className="text-xs font-medium text-slate-600 dark:text-slate-400">Events Status</div>
        <div className="mt-1 text-base font-bold text-slate-900 dark:text-slate-50">
          {activeCount} / {totalCount} Active
        </div>
        <div className="mt-1 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
          {completedCount} Completed (Fixed) · {upcomingCount} Upcoming · {cancelledCount} Cancelled
        </div>
      </div>

      <button
        type="button"
        onClick={onJumpToVolunteers}
        className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-xs hover:border-blue-400 dark:hover:border-blue-600 transition-colors"
      >
        <div className="text-xs font-medium text-slate-600 dark:text-slate-400">
          Unassigned Volunteers
        </div>
        <div className="mt-1 text-base font-bold text-slate-900 dark:text-slate-50">
          {idleInClockSlot} idle in {snapshot.clockSlotId ?? 'peak slot'}
        </div>
        <div className="mt-1 text-xs text-blue-700 dark:text-blue-400 font-medium">
          {snapshot.unassignedVolunteerIds.length} idle full-fest → View staffing
        </div>
      </button>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-xs">
        <div className="text-xs font-medium text-slate-600 dark:text-slate-400">Update Impact</div>
        <div className="mt-1 text-xs text-slate-800 dark:text-slate-200 font-semibold leading-relaxed">
          Moved: {impact.eventsMoved} · Cut: {impact.eventsCancelledNow}
        </div>
        <div className="mt-1 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
          Spend: {formatSignedInr(impact.spendDelta)} · Seats:{' '}
          {impact.attendanceServedDelta >= 0 ? '+' : ''}
          {impact.attendanceServedDelta}
        </div>
      </div>

      <button
        type="button"
        onClick={onOpenValidation}
        className={`text-left rounded-xl border p-3.5 shadow-xs transition-colors ${
          validation.valid
            ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 hover:border-emerald-500'
            : 'border-rose-300 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/40 hover:border-rose-500'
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
        <div className="mt-1 text-base font-bold text-slate-900 dark:text-slate-50">
          {validation.valid
            ? '0 violations'
            : `${violationCount} issue${violationCount === 1 ? '' : 's'}`}
        </div>
        <div className="mt-1 text-xs text-slate-700 dark:text-slate-300 underline decoration-dotted">
          Click for constraint checks
        </div>
      </button>
    </section>
  );
}
