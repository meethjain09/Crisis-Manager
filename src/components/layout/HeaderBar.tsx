import { SCENARIO_PRESETS, type PresetId } from '../../data/presets';
import type { Scenario } from '../../engine';
import type { ThemeMode } from '../../lib/theme';

interface HeaderBarProps {
  scenario: Scenario;
  presetId: PresetId | 'custom';
  onSelectPreset: (id: PresetId) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenImportExport?: () => void;
  onOpenAddDisruption?: () => void;
  onOpenApiInfo?: () => void;
  onOpenEditor?: () => void;
}

export function HeaderBar({
  scenario,
  presetId,
  onSelectPreset,
  theme,
  onToggleTheme,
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
              htmlFor="preset-select"
              className="text-xs font-medium text-slate-700 dark:text-slate-300 sr-only sm:not-sr-only"
            >
              Scenario
            </label>
            <select
              id="preset-select"
              value={presetId}
              onChange={(e) => {
                const value = e.target.value;
                if (value === 'default' || value === 'demo' || value === 'cascade') {
                  onSelectPreset(value);
                }
              }}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100 max-w-[260px] sm:max-w-none"
            >
              {presetId === 'custom' ? (
                <option value="custom">Custom: {scenario.name}</option>
              ) : null}
              {SCENARIO_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
          </div>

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
        </div>
      </div>
    </header>
  );
}
