import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { AuditSidebar } from './components/changelog/AuditSidebar';
import { KpiStrip } from './components/kpi/KpiStrip';
import { ValidationModal } from './components/kpi/ValidationModal';
import { HeaderBar } from './components/layout/HeaderBar';
import { ScheduleTable } from './components/schedule/ScheduleTable';
import { VenueSlotGrid } from './components/schedule/VenueSlotGrid';
import { UpdateStepper } from './components/timeline/UpdateStepper';
import { VolunteersView } from './components/volunteers/VolunteersView';
import { createMinimalCustomScenario, SCENARIO_PRESETS, type PresetId } from './data/presets';
import {
  applyUpdateToWorldState,
  createInitialWorldState,
  solveScenario,
  type Scenario,
  type Update,
} from './engine';
import { applyTheme, getInitialTheme, type ThemeMode } from './lib/theme';

const ImportExportModal = lazy(() => import('./components/modals/ImportExportModal').then((m) => ({ default: m.ImportExportModal })));
const AddDisruptionModal = lazy(() => import('./components/modals/AddDisruptionModal').then((m) => ({ default: m.AddDisruptionModal })));
const ApiInfoModal = lazy(() => import('./components/modals/ApiInfoModal').then((m) => ({ default: m.ApiInfoModal })));
const ScenarioEditorView = lazy(() => import('./components/editor/ScenarioEditorView').then((m) => ({ default: m.ScenarioEditorView })));

type WorkspaceTab = 'table' | 'grid' | 'volunteers' | 'editor';

function getDefaultScenario(): Scenario {
  const first = SCENARIO_PRESETS.at(0);
  if (!first) {
    throw new Error('Default scenario preset missing');
  }
  return first.scenario;
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => getInitialTheme());
  const [presetId, setPresetId] = useState<PresetId | 'custom'>('default');
  const [basePresetId, setBasePresetId] = useState<PresetId>('default');
  const [scenario, setScenario] = useState<Scenario>(() => getDefaultScenario());
  const [activeStep, setActiveStep] = useState<number>(0);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('table');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [validationOpen, setValidationOpen] = useState<boolean>(false);
  const [importExportOpen, setImportExportOpen] = useState<boolean>(false);
  const [addDisruptionOpen, setAddDisruptionOpen] = useState<boolean>(false);
  const [apiInfoOpen, setApiInfoOpen] = useState<boolean>(false);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);

  useEffect(() => {
    document.documentElement.lang = 'en';
    applyTheme(theme);
  }, [theme]);

  const solveResult = useMemo(() => solveScenario(scenario), [scenario]);
  const maxStep = Math.max(0, solveResult.snapshots.length - 1);
  const clampedStep = Math.min(activeStep, maxStep);
  const activeSnapshot = solveResult.snapshots.at(clampedStep) ?? solveResult.final;
  const prevSnapshot = clampedStep > 0 ? (solveResult.snapshots.at(clampedStep - 1) ?? null) : null;
  const anyModalOpen = validationOpen || importExportOpen || addDisruptionOpen || apiInfoOpen;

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
    setBasePresetId(id);
    setScenario(preset.scenario);
    setActiveStep(0);
    setSelectedEventId(null);
    setValidationOpen(false);
    setImportWarnings([]);
  }, []);

  const handleImportScenario = useCallback((imported: Scenario, warnings: string[]) => {
    setPresetId('custom');
    setScenario(imported);
    setActiveStep(0);
    setSelectedEventId(null);
    setImportWarnings(warnings);
  }, []);

  const handleAddUpdate = useCallback((update: Update) => {
    setScenario((prev) => {
      const nextUpdates = [...prev.updates, update];
      setActiveStep(nextUpdates.length);
      return { ...prev, updates: nextUpdates };
    });
  }, []);

  const handleAddUpdates = useCallback((updates: Update[]) => {
    if (updates.length === 0) return;
    setScenario((prev) => {
      const nextUpdates = [...prev.updates, ...updates];
      setActiveStep(nextUpdates.length);
      return { ...prev, updates: nextUpdates };
    });
  }, []);

  const handleRemoveUpdate = useCallback((updateId: string) => {
    setScenario((prev) => {
      const nextUpdates = prev.updates.filter((u) => u.id !== updateId);
      setActiveStep((curr) => Math.min(curr, nextUpdates.length));
      return { ...prev, updates: nextUpdates };
    });
  }, []);

  const handleResetUpdates = useCallback(() => {
    setScenario((prev) => ({ ...prev, updates: [] }));
    setActiveStep(0);
  }, []);

  const handleChangeScenario = useCallback((next: Scenario) => {
    setPresetId('custom');
    setScenario(next);
    setActiveStep((curr) => Math.min(curr, next.updates.length));
  }, []);

  const handleLoadBlankStarter = useCallback(() => {
    setPresetId('custom');
    setScenario(createMinimalCustomScenario());
    setActiveStep(0);
    setSelectedEventId(null);
    setImportWarnings([]);
  }, []);

  const handleResetPreset = useCallback(() => {
    handleSelectPreset(basePresetId);
  }, [basePresetId, handleSelectPreset]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (anyModalOpen) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (event.key === 'ArrowLeft') setActiveStep((prev) => Math.max(0, prev - 1));
      else if (event.key === 'ArrowRight') setActiveStep((prev) => Math.min(maxStep, prev + 1));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [maxStep, anyModalOpen]);

  const tabs: ReadonlyArray<{ id: WorkspaceTab; label: string }> = [
    { id: 'table', label: 'Schedule Table' },
    { id: 'grid', label: 'Venue × Slot Grid' },
    { id: 'volunteers', label: 'Volunteers' },
    { id: 'editor', label: 'Edit Scenario' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-blue-600 focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white">
        Skip to main content
      </a>

      <HeaderBar
        scenario={scenario}
        presetId={presetId}
        onSelectPreset={handleSelectPreset}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onOpenImportExport={() => setImportExportOpen(true)}
        onOpenAddDisruption={() => setAddDisruptionOpen(true)}
        onOpenApiInfo={() => setApiInfoOpen(true)}
        onOpenEditor={() => setActiveTab('editor')}
      />

      <UpdateStepper snapshots={solveResult.snapshots} activeStep={clampedStep} onSelectStep={(step) => setActiveStep(Math.max(0, Math.min(maxStep, step)))} />

      {importWarnings.length > 0 ? (
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 pt-3">
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 px-3.5 py-2 text-xs text-amber-950 dark:text-amber-200 flex items-center justify-between gap-3">
            <span>Imported custom scenario with {importWarnings.length} alias normalization warning(s).</span>
            <button type="button" onClick={() => setImportWarnings([])} className="rounded border border-amber-400 dark:border-amber-700 px-2 py-0.5 font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/50">
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      <KpiStrip snapshot={activeSnapshot} onJumpToVolunteers={() => setActiveTab('volunteers')} onOpenValidation={() => setValidationOpen(true)} />

      <main id="main-content" tabIndex={-1} className="mx-auto max-w-[1440px] px-4 sm:px-6 py-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8 space-y-3 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Workspace views">
            {tabs.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`panel-${tab.id}`}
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

          <div id={`panel-${activeTab}`} role="tabpanel" aria-labelledby={`tab-${activeTab}`}>
            {activeTab === 'table' ? (
              <ScheduleTable world={activeWorld} snapshot={activeSnapshot} prevSnapshot={prevSnapshot} selectedEventId={selectedEventId} onSelectEvent={setSelectedEventId} />
            ) : activeTab === 'grid' ? (
              <VenueSlotGrid world={activeWorld} snapshot={activeSnapshot} selectedEventId={selectedEventId} onSelectEvent={setSelectedEventId} />
            ) : activeTab === 'volunteers' ? (
              <VolunteersView world={activeWorld} snapshot={activeSnapshot} />
            ) : (
              <Suspense fallback={null}>
                <ScenarioEditorView scenario={scenario} onChangeScenario={handleChangeScenario} onResetPreset={handleResetPreset} onLoadBlankStarter={handleLoadBlankStarter} />
              </Suspense>
            )}
          </div>
        </div>

        <div className="lg:col-span-4 min-w-0">
          <AuditSidebar snapshots={solveResult.snapshots} activeSnapshot={activeSnapshot} selectedEventId={selectedEventId} onSelectEvent={setSelectedEventId} />
        </div>
      </main>

      <div aria-live="polite" className="sr-only">
        Showing step {clampedStep} of {maxStep}: {activeSnapshot.updateSummary}. Status {activeSnapshot.validation.valid ? 'valid' : 'invalid'} ({activeSnapshot.validation.violations.length} violations).
      </div>

      <ValidationModal open={validationOpen} snapshot={activeSnapshot} onClose={() => setValidationOpen(false)} />
      {importExportOpen ? (
        <Suspense fallback={null}>
          <ImportExportModal open={importExportOpen} scenario={scenario} world={activeWorld} snapshot={activeSnapshot} solveResult={solveResult} onImportScenario={handleImportScenario} onClose={() => setImportExportOpen(false)} />
        </Suspense>
      ) : null}
      {addDisruptionOpen ? (
        <Suspense fallback={null}>
          <AddDisruptionModal key={`${presetId}-${scenario.name}`} open={addDisruptionOpen} scenario={scenario} onAddUpdate={handleAddUpdate} onAddUpdates={handleAddUpdates} onRemoveUpdate={handleRemoveUpdate} onResetUpdates={handleResetUpdates} onClose={() => setAddDisruptionOpen(false)} />
        </Suspense>
      ) : null}
      {apiInfoOpen ? (
        <Suspense fallback={null}>
          <ApiInfoModal open={apiInfoOpen} onClose={() => setApiInfoOpen(false)} />
        </Suspense>
      ) : null}
    </div>
  );
}
