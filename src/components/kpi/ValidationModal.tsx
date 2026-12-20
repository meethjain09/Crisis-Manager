import { useModalFocusTrap } from '../../lib/useModalFocusTrap';
import type { Snapshot, ViolationCode } from '../../engine';

interface ValidationModalProps {
  open: boolean;
  snapshot: Snapshot;
  onClose: () => void;
}

interface ConstraintCheck {
  label: string;
  codes: readonly ViolationCode[];
}

const CONSTRAINT_CHECKS: readonly ConstraintCheck[] = [
  { label: 'Venue Capacities', codes: ['CAPACITY'] },
  { label: 'Minimum Staffing & Shifts', codes: ['UNDERSTAFFED', 'VOLUNTEER_UNAVAILABLE', 'VOLUNTEER_MAX_SLOTS', 'SKILL_MISMATCH'] },
  { label: 'No Time/Room/Speaker Conflicts', codes: ['VENUE_CLOSED', 'VENUE_DOUBLE_BOOKED', 'VOLUNTEER_DOUBLE_BOOKED', 'SPEAKER_DOUBLE_BOOKED', 'SPEAKER_UNAVAILABLE', 'INVALID_SLOT', 'CROSSES_DAY', 'NOT_ALLOWED_SLOT'] },
  { label: 'Budget ≤ Revised Limit', codes: ['OVER_BUDGET'] },
  { label: 'Completed Events Locked', codes: ['LOCKED_CHANGED', 'PAST_SLOT_ASSIGNMENT'] },
  { label: 'Schedule ↔ Cost ↔ ChangeLog 1:1 Sync', codes: ['COST_MISMATCH', 'CHANGELOG_INCONSISTENT', 'UNKNOWN_REFERENCE'] },
];

export function ValidationModal({ open, snapshot, onClose }: ValidationModalProps) {
  const dialogRef = useModalFocusTrap(open, onClose);

  if (!open) return null;

  const { validation } = snapshot;
  const draft = validation.violations.some(v => v.code === 'INVALID_DRAFT');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="validation-modal-title"
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h2
              id="validation-modal-title"
              className="text-lg font-bold text-slate-900 dark:text-slate-50"
            >
              Hard Constraint Verification
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Step {snapshot.step} · {snapshot.updateSummary}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Close
          </button>
        </div>

        <div className="mt-4 space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Hard Constraint Checks
          </h3>
          {draft ? (
            <div role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
              <p>Fix these input issues before checking the schedule.</p>
              {validation.violations.map((issue, i) => <p key={i}>{issue.message}</p>)}
            </div>
          ) : CONSTRAINT_CHECKS.map((check) => {
            const matched = validation.violations.filter((v) => check.codes.includes(v.code));
            const passed = matched.length === 0;
            return (
              <div
                key={check.label}
                className={`rounded-lg border px-3 py-2 text-xs ${
                  passed
                    ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-200'
                    : 'border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/40 text-rose-950 dark:text-rose-200'
                }`}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span>{check.label}</span>
                  <span>{passed ? 'PASS ✓' : `${matched.length} VIOLATION(S)`}</span>
                </div>
                {matched.length > 0 ? (
                  <ul className="mt-1.5 list-disc pl-4 space-y-0.5 font-normal">
                    {matched.map((v, idx) => (
                      <li key={`${v.code}-${v.eventId ?? 'g'}-${idx}`}>
                        {v.code}: {v.message}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
