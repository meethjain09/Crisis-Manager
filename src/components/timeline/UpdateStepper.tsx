import type { Snapshot } from '../../engine';

interface UpdateStepperProps {
  snapshots: readonly Snapshot[];
  activeStep: number;
  onSelectStep: (step: number) => void;
}

export function UpdateStepper({ snapshots, activeStep, onSelectStep }: UpdateStepperProps) {
  const maxStep = Math.max(0, snapshots.length - 1);
  const current = snapshots.at(activeStep) ?? snapshots.at(0);
  const completedCount = current ? current.assignments.filter((a) => a.status === 'completed').length : 0;
  const inProgressCount = current ? current.assignments.filter((a) => a.status === 'in_progress').length : 0;
  const scheduledCount = current ? current.assignments.filter((a) => a.status === 'scheduled').length : 0;
  const cancelledCount = current ? current.assignments.filter((a) => a.status === 'cancelled').length : 0;
  const pct = maxStep > 0 ? Math.round((activeStep / maxStep) * 100) : 100;

  return (
    <nav
      aria-label="Disruption update timeline"
      className="border-b border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/50"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {snapshots.map((snap) => {
            const isActive = snap.step === activeStep;
            const shortLabel =
              snap.step === 0
                ? '0. Baseline'
                : `${snap.step}. ${snap.updateId ?? `U${snap.step}`}`;
            return (
              <button
                key={snap.step}
                type="button"
                title={snap.updateSummary}
                aria-current={isActive ? 'step' : undefined}
                onClick={() => onSelectStep(snap.step)}
                className={
                  isActive
                    ? 'rounded-full bg-blue-600 px-3 py-1 text-xs font-semibold text-white shadow-xs'
                    : 'rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }
              >
                {shortLabel}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={activeStep <= 0}
              onClick={() => onSelectStep(Math.max(0, activeStep - 1))}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              ← Prev
            </button>
            <button
              type="button"
              disabled={activeStep >= maxStep}
              onClick={() => onSelectStep(Math.min(maxStep, activeStep + 1))}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              Next →
            </button>
            {activeStep > 0 ? (
              <button
                type="button"
                onClick={() => onSelectStep(0)}
                className="rounded-md px-2 py-1 text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
              >
                Reset
              </button>
            ) : null}
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
            <svg aria-hidden="true" className="h-3 w-3 text-slate-500 dark:text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
            {current?.clockSlotId
              ? `Clock: ${current.clockSlotId} · ${completedCount} completed · ${inProgressCount > 0 ? `${inProgressCount} running · ` : ''}${scheduledCount} scheduled · ${cancelledCount} cancelled`
              : `Pre-Fest · Step ${activeStep} / ${maxStep}`}
          </span>
        </div>
      </div>

      <div
        role="progressbar"
        aria-label="Timeline step progress"
        aria-valuemin={0}
        aria-valuemax={maxStep}
        aria-valuenow={activeStep}
        className="h-0.5 w-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden"
      >
        <div
          className="h-full bg-blue-600 transition-all duration-200"
          style={{ width: `${pct}%` }}
        />
      </div>
    </nav>
  );
}
