import type { Snapshot } from '../../engine';

interface UpdateStepperProps {
  snapshots: readonly Snapshot[];
  activeStep: number;
  onSelectStep: (step: number) => void;
}

export function UpdateStepper({ snapshots, activeStep, onSelectStep }: UpdateStepperProps) {
  const maxStep = Math.max(0, snapshots.length - 1);
  const current = snapshots.at(activeStep) ?? snapshots.at(0);
  const lockedCount = current ? current.assignments.filter((a) => a.locked).length : 0;
  const pct = maxStep > 0 ? Math.round((activeStep / maxStep) * 100) : 100;

  return (
    <nav
      aria-label="Disruption update timeline"
      className="border-b border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900/60"
    >
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {snapshots.map((snap) => {
              const isActive = snap.step === activeStep;
              const shortLabel =
                snap.step === 0
                  ? '0. Starting Plan'
                  : `${snap.step}. ${snap.updateId ?? `U${snap.step}`}: ${snap.updateSummary.split(':').slice(1).join(':').trim().slice(0, 34) || 'Update'}`;
              return (
                <button
                  key={snap.step}
                  type="button"
                  aria-current={isActive ? 'step' : undefined}
                  onClick={() => onSelectStep(snap.step)}
                  className={
                    isActive
                      ? 'rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm'
                      : 'rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }
                >
                  {shortLabel}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={activeStep <= 0}
              onClick={() => onSelectStep(Math.max(0, activeStep - 1))}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-800 dark:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              ← Prev
            </button>
            <button
              type="button"
              disabled={activeStep >= maxStep}
              onClick={() => onSelectStep(Math.min(maxStep, activeStep + 1))}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-800 dark:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              Next →
            </button>
            <button
              type="button"
              disabled={activeStep === 0}
              onClick={() => onSelectStep(0)}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              Reset to Step 0
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-1 min-w-[160px] max-w-md">
            <div
              role="progressbar"
              aria-label="Timeline step progress"
              aria-valuemin={0}
              aria-valuemax={maxStep}
              aria-valuenow={activeStep}
              className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
            >
              <div
                className="h-full bg-blue-600 transition-all duration-150"
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
              Step {activeStep} / {maxStep}
            </span>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-0.5 text-xs font-medium text-slate-800 dark:text-slate-200">
            <svg
              aria-hidden="true"
              className="h-3.5 w-3.5 text-slate-600 dark:text-slate-300"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
            {current?.clockSlotId
              ? `Clock: ${current.clockSlotId} · ${lockedCount} completed event(s) fixed`
              : 'Clock: Pre-Festival (All Upcoming)'}
          </span>
        </div>
      </div>
    </nav>
  );
}
