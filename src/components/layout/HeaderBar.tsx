import type { Scenario } from '../../engine';
import type { UserSession } from '../../lib/auth/authService';
import type { ThemeMode } from '../../lib/theme';
import type { SavedPlan } from '../../lib/workspace/scenarioStore';

interface HeaderBarProps {
  scenario: Scenario;
  plans: readonly SavedPlan[];
  activePlanId: string;
  onSelectPlan: (planId: string) => void;
  session: UserSession;
  onSignOut: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenCreatePlan?: () => void;
  onOpenImportExport?: () => void;
  onOpenAddDisruption?: () => void;
  onOpenApiInfo?: () => void;
  onOpenEditor?: () => void;
}

export function HeaderBar({
  scenario,
  plans,
  activePlanId,
  onSelectPlan,
  session,
  onSignOut,
  theme,
  onToggleTheme,
  onOpenCreatePlan,
  onOpenImportExport,
  onOpenAddDisruption,
  onOpenApiInfo,
  onOpenEditor,
}: HeaderBarProps) {
  const attendeeCount =
    scenario.totalAttendees ??
    scenario.events.reduce((sum, ev) => sum + ev.expectedAttendance, 0);

  return (
    <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-tight">
              Crisis Manager
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Festival Disruption Planner
            </p>
          </div>
          <span className="inline-flex items-center rounded-full border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200">
            {attendeeCount.toLocaleString('en-IN')} Attendees · {scenario.volunteers.length}{' '}
            Volunteers · {scenario.venues.length} Venues · {scenario.events.length} Events
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2">
            <label
              htmlFor="plan-select"
              className="text-xs font-medium text-slate-700 dark:text-slate-300 sr-only sm:not-sr-only"
            >
              My Plans
            </label>
            <select
              id="plan-select"
              value={activePlanId}
              onChange={(e) => onSelectPlan(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100 max-w-[230px] sm:max-w-[280px]"
            >
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.scenario.name}
                </option>
              ))}
            </select>
          </div>

          {onOpenCreatePlan ? (
            <button
              type="button"
              onClick={onOpenCreatePlan}
              className="rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1.5 text-xs font-semibold text-blue-900 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/50"
            >
              + New Plan
            </button>
          ) : null}

          {onOpenEditor ? (
            <button
              type="button"
              onClick={onOpenEditor}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              Edit Setup
            </button>
          ) : null}

          {onOpenImportExport ? (
            <button
              type="button"
              onClick={onOpenImportExport}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              Import / Export
            </button>
          ) : null}

          {onOpenAddDisruption ? (
            <button
              type="button"
              onClick={onOpenAddDisruption}
              className="rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
            >
              + Disruption
            </button>
          ) : null}

          {onOpenApiInfo ? (
            <button
              type="button"
              onClick={onOpenApiInfo}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              API
            </button>
          ) : null}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            {theme === 'dark' ? (
              <svg
                aria-hidden="true"
                className="h-4 w-4 text-amber-400"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </svg>
            ) : (
              <svg
                aria-hidden="true"
                className="h-4 w-4 text-slate-700"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
              </svg>
            )}
            <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>

          <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-xs">
            <span className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-[120px]">
              {session.name}
            </span>
            <button
              type="button"
              onClick={onSignOut}
              className="rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
