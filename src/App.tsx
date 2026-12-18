import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuditSidebar } from './components/changelog/AuditSidebar';
import { KpiStrip } from './components/kpi/KpiStrip';
import { ValidationModal } from './components/kpi/ValidationModal';
import { HeaderBar } from './components/layout/HeaderBar';
import { ScheduleTable } from './components/schedule/ScheduleTable';
import { VenueSlotGrid } from './components/schedule/VenueSlotGrid';
import { UpdateStepper } from './components/timeline/UpdateStepper';
import { VolunteersView } from './components/volunteers/VolunteersView';
import { SCENARIO_PRESETS, type PresetId } from './data/presets';
import {
  applyUpdateToWorldState,
  createInitialWorldState,
  solveScenario,
  type Scenario,
} from './engine';
import { applyTheme, getInitialTheme, type ThemeMode } from './lib/theme';

type WorkspaceTab = 'table' | 'grid' | 'volunteers';

function getDefaultScenario(): Scenario {
  const first = SCENARIO_PRESETS.at(0);
  if (!first) {
    throw new Error('Default scenario preset missing');
  }
  return first.scenario;
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => getInitialTheme());
  const [presetId, setPresetId] = useState<PresetId>('default');
  const [scenario, setScenario] = useState<Scenario>(() => getDefaultScenario());
  const [activeStep, setActiveStep] = useState<number>(0);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('table');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [validationOpen, setValidationOpen] = useState<boolean>(false);

  useEffect(() => {
    document.documentElement.lang = 'en';
    applyTheme(theme);
  }, [theme]);

  const solveResult = useMemo(() => solveScenario(scenario), [scenario]);
  const maxStep = Math.max(0, solveResult.snapshots.length - 1);
  const clampedStep = Math.min(activeStep, maxStep);
  const activeSnapshot = solveResult.snapshots.at(clampedStep) ?? solveResult.final;
  const prevSnapshot = clampedStep > 0 ? (solveResult.snapshots.at(clampedStep - 1) ?? null) : null;

  const activeWorld = useMemo(() => {
    let world = createInitialWorldState(scenario);
    for (const update of scenario.updates.slice(0, clampedStep)) {
      world = applyUpdateToWorldState(world, update);
    }
    return world;
  }, [scenario, clampedStep]);

  const handleSelectPreset = useCallback((id: PresetId) => {
    const preset = SCENARIO_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    setPresetId(id);
    setScenario(preset.scenario);
    setActiveStep(0);
    setSelectedEventId(null);
    setValidationOpen(false);
  }, []);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (validationOpen) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (event.key === 'ArrowLeft') {
        setActiveStep((prev) => Math.max(0, prev - 1));
      } else if (event.key === 'ArrowRight') {
        setActiveStep((prev) => Math.min(maxStep, prev + 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [maxStep, validationOpen]);

  const tabs: ReadonlyArray<{ id: WorkspaceTab; label: string }> = [
    { id: 'table', label: 'Schedule Table' },
    { id: 'grid', label: 'Venue × Slot Grid' },
    { id: 'volunteers', label: 'Volunteers' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-blue-600 focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>

      <HeaderBar
        scenario={scenario}
        presetId={presetId}
        onSelectPreset={handleSelectPreset}
        theme={theme}
        onToggleTheme={handleToggleTheme}
      />

      <UpdateStepper
        snapshots={solveResult.snapshots}
        activeStep={clampedStep}
        onSelectStep={(step) => setActiveStep(Math.max(0, Math.min(maxStep, step)))}
      />

      <KpiStrip
        snapshot={activeSnapshot}
        onJumpToVolunteers={() => setActiveTab('volunteers')}
        onOpenValidation={() => setValidationOpen(true)}
      />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto max-w-[1440px] px-4 sm:px-6 py-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start"
      >
        <div className="lg:col-span-8 space-y-3 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Workspace views">
            {tabs.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={
                    selected
                      ? 'rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 px-3.5 py-1.5 text-xs font-semibold shadow-xs'
                      : 'rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {activeTab === 'table' ? (
            <ScheduleTable
              world={activeWorld}
              snapshot={activeSnapshot}
              prevSnapshot={prevSnapshot}
              selectedEventId={selectedEventId}
              onSelectEvent={setSelectedEventId}
            />
          ) : activeTab === 'grid' ? (
            <VenueSlotGrid
              world={activeWorld}
              snapshot={activeSnapshot}
              selectedEventId={selectedEventId}
              onSelectEvent={setSelectedEventId}
            />
          ) : (
            <VolunteersView world={activeWorld} snapshot={activeSnapshot} />
          )}
        </div>

        <div className="lg:col-span-4 min-w-0">
          <AuditSidebar
            snapshots={solveResult.snapshots}
            activeSnapshot={activeSnapshot}
            selectedEventId={selectedEventId}
            onSelectEvent={setSelectedEventId}
          />
        </div>
      </main>

      <div aria-live="polite" className="sr-only">
        Showing step {clampedStep} of {maxStep}: {activeSnapshot.updateSummary}. Status{' '}
        {activeSnapshot.validation.valid ? 'valid' : 'invalid'}, score {activeSnapshot.score.total} out
        of 100.
      </div>

      <ValidationModal
        open={validationOpen}
        snapshot={activeSnapshot}
        onClose={() => setValidationOpen(false)}
      />
    </div>
  );
}
