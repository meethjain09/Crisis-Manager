import type { UserSession } from '../../lib/auth/authService';
import type { ThemeMode } from '../../lib/theme';
import type { SavedPlan } from '../../lib/workspace/scenarioStore';
import type { SyncStatus } from '../../lib/workspace/syncManager';

interface HeaderBarProps {
  plans: readonly SavedPlan[];
  activePlanId: string;
  onSelectPlan: (planId: string) => void;
  session: UserSession;
  onSignOut: () => void;
  syncStatus: SyncStatus;
  onRetrySync: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenCreatePlan: () => void;
  onOpenImportExport: () => void;
  onOpenAddDisruption: () => void;
  onOpenApiInfo: () => void;
}

export function HeaderBar({
  plans,
  activePlanId,
  onSelectPlan,
  session,
  onSignOut,
  syncStatus,
  onRetrySync,
  theme,
  onToggleTheme,
  onOpenCreatePlan,
  onOpenImportExport,
  onOpenAddDisruption,
  onOpenApiInfo,
}: HeaderBarProps) {
  return (
    <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <h1 className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap">
            Crisis Manager
          </h1>

          <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" aria-hidden="true" />

          <div className="flex items-center gap-2">
            <label htmlFor="plan-select" className="sr-only">
              My Plans
            </label>
            <select
              id="plan-select"
              value={activePlanId}
              onChange={(e) => onSelectPlan(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100 max-w-[200px] sm:max-w-[250px]"
            >
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.scenario.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onOpenCreatePlan}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              + New Plan
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenAddDisruption}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
          >
            + Disruption
          </button>

          <button
            type="button"
            onClick={onOpenImportExport}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap"
          >
            Import / Export
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 p-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            {theme === 'dark' ? (
              <svg aria-hidden="true" className="h-4 w-4 text-amber-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </svg>
            ) : (
              <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
              </svg>
            )}
          </button>

          {syncStatus === 'demo-local' ? (
            <span className="rounded-full border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
              Demo · Local
            </span>
          ) : syncStatus === 'synced' ? (
            <button
              type="button"
              onClick={onRetrySync}
              title="Synced to cloud — click to refresh"
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 text-[11px] font-medium text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 whitespace-nowrap"
            >
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
              Synced
            </button>
          ) : syncStatus === 'syncing' ? (
            <span className="rounded-full border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1 text-[11px] font-medium text-blue-800 dark:text-blue-300 whitespace-nowrap">
              Syncing…
            </span>
          ) : syncStatus === 'offline-pending' ? (
            <button
              type="button"
              onClick={onRetrySync}
              title="Saved locally — click to retry cloud sync"
              className="rounded-full border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 text-[11px] font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 whitespace-nowrap"
            >
              Offline · Retry
            </button>
          ) : (
            <span className="rounded-full border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
              Local Only
            </span>
          )}

          <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-2.5 py-1 text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-200 truncate max-w-[110px]">
              {session.name}
            </span>
            <button
              type="button"
              onClick={onSignOut}
              className="rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white"
            >
              Sign Out
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenApiInfo}
            className="rounded-lg px-2 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
          >
            API
          </button>
        </div>
      </div>
    </header>
  );
}
