import { useEffect, useState, type FormEvent } from 'react';
import { DEFAULT_CSV_IMPORT_DEFAULTS } from '../../engine';
import { createPlanFromWizard, type SavedPlan } from '../../lib/workspace/scenarioStore';

interface CreatePlanModalProps {
  open: boolean;
  onCreatePlan: (plan: SavedPlan, includeStarterEvents: boolean) => void;
  onClose: () => void;
}

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100';

function parseBoundedInt(raw: string, min: number, max: number, fallback: number): number {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

export function CreatePlanModal({ open, onCreatePlan, onClose }: CreatePlanModalProps) {
  const [name, setName] = useState('');
  const [totalAttendees, setTotalAttendees] = useState(DEFAULT_CSV_IMPORT_DEFAULTS.totalAttendees);
  const [budget, setBudget] = useState(DEFAULT_CSV_IMPORT_DEFAULTS.budget);
  const [days, setDays] = useState(2);
  const [slotsPerDay, setSlotsPerDay] = useState(6);
  const [volunteerCostPerSlot, setVolunteerCostPerSlot] = useState(DEFAULT_CSV_IMPORT_DEFAULTS.volunteerCostPerSlot);
  const [fixedOverhead, setFixedOverhead] = useState(DEFAULT_CSV_IMPORT_DEFAULTS.fixedOverhead);
  const [venueCount, setVenueCount] = useState(5);
  const [volunteerCount, setVolunteerCount] = useState(20);
  const [includeStarterEvents, setIncludeStarterEvents] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (event: FormEvent): void => {
    event.preventDefault();
    setErrorMsg(null);
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setErrorMsg('Please enter a plan name.');
      return;
    }
    try {
      const plan = createPlanFromWizard({
        name: trimmed,
        totalAttendees,
        budget,
        days,
        slotsPerDay,
        volunteerCostPerSlot,
        fixedOverhead,
        venueCount,
        volunteerCount,
        includeStarterEvents,
      });
      onCreatePlan(plan, includeStarterEvents);
      setName('');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create plan.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-plan-modal-title"
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h2 id="create-plan-modal-title" className="text-lg font-bold text-slate-900 dark:text-slate-50">
              Create New Festival Plan
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Defaults are pre-filled so you can start planning in seconds and edit everything live.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1 text-xs font-medium text-slate-800 dark:text-slate-200"
          >
            Close
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div>
            <label htmlFor="wizard-plan-name" className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
              Plan Name
            </label>
            <input
              id="wizard-plan-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="College Cultural Fest 2026"
              className={INPUT_CLASS}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="wizard-attendees" className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                Total Attendees
              </label>
              <input
                id="wizard-attendees"
                type="number"
                min={0}
                value={totalAttendees}
                onChange={(e) => setTotalAttendees(parseBoundedInt(e.target.value, 0, 1_000_000, totalAttendees))}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="wizard-budget" className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                Available Budget (INR)
              </label>
              <input
                id="wizard-budget"
                type="number"
                min={0}
                value={budget}
                onChange={(e) => setBudget(parseBoundedInt(e.target.value, 0, 1_000_000_000, budget))}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="wizard-days" className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                Days (1–7)
              </label>
              <input
                id="wizard-days"
                type="number"
                min={1}
                max={7}
                value={days}
                onChange={(e) => setDays(parseBoundedInt(e.target.value, 1, 7, days))}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="wizard-slots-per-day" className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                Slots / Day (1–8)
              </label>
              <input
                id="wizard-slots-per-day"
                type="number"
                min={1}
                max={8}
                value={slotsPerDay}
                onChange={(e) => setSlotsPerDay(parseBoundedInt(e.target.value, 1, 8, slotsPerDay))}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="wizard-vol-cost" className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                Volunteer Cost / Slot (INR)
              </label>
              <input
                id="wizard-vol-cost"
                type="number"
                min={0}
                value={volunteerCostPerSlot}
                onChange={(e) => setVolunteerCostPerSlot(parseBoundedInt(e.target.value, 0, 100_000, volunteerCostPerSlot))}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="wizard-overhead" className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                Fixed Overhead (INR)
              </label>
              <input
                id="wizard-overhead"
                type="number"
                min={0}
                value={fixedOverhead}
                onChange={(e) => setFixedOverhead(parseBoundedInt(e.target.value, 0, 1_000_000_000, fixedOverhead))}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="wizard-venues" className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                Initial Venues (1–20)
              </label>
              <input
                id="wizard-venues"
                type="number"
                min={1}
                max={20}
                value={venueCount}
                onChange={(e) => setVenueCount(parseBoundedInt(e.target.value, 1, 20, venueCount))}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="wizard-volunteers" className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                Initial Volunteers (1–100)
              </label>
              <input
                id="wizard-volunteers"
                type="number"
                min={1}
                max={100}
                value={volunteerCount}
                onChange={(e) => setVolunteerCount(parseBoundedInt(e.target.value, 1, 100, volunteerCount))}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <label htmlFor="wizard-starter-events" className="flex items-center gap-2 text-xs text-slate-800 dark:text-slate-200 pt-1">
            <input
              id="wizard-starter-events"
              type="checkbox"
              checked={includeStarterEvents}
              onChange={(e) => setIncludeStarterEvents(e.target.checked)}
            />
            <span>Seed 3 editable starter events</span>
          </label>

          {errorMsg ? (
            <div role="alert" className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 p-2.5 text-xs text-rose-900 dark:text-rose-200">
              {errorMsg}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Create Plan
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
