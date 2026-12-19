import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AuditSidebar } from './changelog/AuditSidebar';
import { KpiStrip } from './kpi/KpiStrip';
import { ValidationModal } from './kpi/ValidationModal';
import { HeaderBar } from './layout/HeaderBar';
import { ScheduleTable } from './schedule/ScheduleTable';
import { VenueSlotGrid } from './schedule/VenueSlotGrid';
import { UpdateStepper } from './timeline/UpdateStepper';
import { VolunteersView } from './volunteers/VolunteersView';
import { createMinimalCustomScenario, SCENARIO_PRESETS } from '../data/presets';
import { generateSecureId, safeParseScenarioStrict, type Scenario, type Update } from '../engine';
import type { UserSession } from '../lib/auth/authService';
import type { ThemeMode } from '../lib/theme';
import { clearPlanDraft, loadPlanDrafts, savePlanDraft, type PlanDraft } from '../lib/workspace/planDraftStore';
import { deletePlan, duplicatePlan, loadUserPlans, saveUserPlans, type SavedPlan } from '../lib/workspace/scenarioStore';
import { useCloudSync } from '../lib/workspace/useCloudSync';
import { useWorkspaceSolve } from '../lib/workspace/useWorkspaceSolve';

const ImportExportModal = lazy(() => import('./modals/ImportExportModal').then((m) => ({ default: m.ImportExportModal })));
const AddDisruptionModal = lazy(() => import('./modals/AddDisruptionModal').then((m) => ({ default: m.AddDisruptionModal })));
const ApiInfoModal = lazy(() => import('./modals/ApiInfoModal').then((m) => ({ default: m.ApiInfoModal })));
const CreatePlanModal = lazy(() => import('./modals/CreatePlanModal').then((m) => ({ default: m.CreatePlanModal })));
const ScenarioEditorView = lazy(() => import('./editor/ScenarioEditorView').then((m) => ({ default: m.ScenarioEditorView })));

type WorkspaceTab = 'table' | 'grid' | 'changes' | 'volunteers' | 'editor';
interface WorkspaceViewProps { session: UserSession; theme: ThemeMode; onToggleTheme: () => void; onSignOut: () => void; }

export function WorkspaceView({ session, theme, onToggleTheme, onSignOut }: WorkspaceViewProps) {
  const [plans, setPlans] = useState<SavedPlan[]>(() => loadUserPlans(session.userId));
  const [drafts, setDrafts] = useState<Map<string, PlanDraft>>(() => loadPlanDrafts(session.userId));
  const [activePlanId, setActivePlanId] = useState<string>(() => plans.at(0)?.id ?? '');
  const [activeStep, setActiveStep] = useState<number>(0);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('table');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [historyRequestNonce, setHistoryRequestNonce] = useState<number>(0);
  const [validationOpen, setValidationOpen] = useState<boolean>(false);
  const [importExportOpen, setImportExportOpen] = useState<boolean>(false);
  const [addDisruptionOpen, setAddDisruptionOpen] = useState<boolean>(false);
  const [createPlanOpen, setCreatePlanOpen] = useState<boolean>(false);
  const [apiInfoOpen, setApiInfoOpen] = useState<boolean>(false);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const mountedRef = useRef(false);

  useEffect(() => {
    if (!mountedRef.current) { mountedRef.current = true; return; }
    saveUserPlans(session.userId, plans);
  }, [session.userId, plans]);

  const handleApplyMergedPlans = useCallback((merged: SavedPlan[]) => {
    setPlans(merged);
    setActivePlanId((curr) => (merged.some((p) => p.id === curr) ? curr : (merged.at(0)?.id ?? '')));
  }, []);

  const { syncStatus, triggerSync, markLocalMutation, markPlanDeleted } = useCloudSync({
    session, plans, onApplyMergedPlans: handleApplyMergedPlans,
  });

  const activePlan = plans.find((p) => p.id === activePlanId) ?? plans.at(0);
  const resolvedPlanId = activePlan?.id ?? '';
  const activeDraft = drafts.get(resolvedPlanId) ?? null;
  const fallbackScenario = activePlan ? activePlan.scenario : createMinimalCustomScenario();
  const scenario = activeDraft ? activeDraft.scenario : fallbackScenario;
  const { solveResult, maxStep, clampedStep, activeSnapshot, prevSnapshot, activeWorld } = useWorkspaceSolve({
    scenario, fallbackScenario, activeDraft, activeStep,
  });
  const attendeeCount = scenario.totalAttendees ?? Array.from(activeWorld.events.values()).reduce((sum, ev) => sum + ev.expectedAttendance, 0);
  const anyModalOpen = validationOpen || importExportOpen || addDisruptionOpen || createPlanOpen || apiInfoOpen;

  const dropDraft = useCallback((planId: string) => {
    clearPlanDraft(session.userId, planId);
    setDrafts((prev) => {
      if (!prev.has(planId)) return prev;
      const next = new Map(prev);
      next.delete(planId);
      return next;
    });
  }, [session.userId]);

  const updateActiveScenario = useCallback((updater: (prev: Scenario) => Scenario) => {
    const now = new Date().toISOString();
    setPlans((prevPlans) => prevPlans.map((p) => (p.id === resolvedPlanId ? { ...p, scenario: updater(p.scenario), updatedAt: now } : p)));
    markLocalMutation();
  }, [resolvedPlanId, markLocalMutation]);

  const handleSelectPlan = useCallback((planId: string) => {
    setActivePlanId(planId); setActiveStep(0); setSelectedEventId(null); setValidationOpen(false); setImportWarnings([]);
  }, []);

  const handleCreatePlan = useCallback((plan: SavedPlan, includeStarterEvents: boolean) => {
    setPlans((prev) => [...prev, plan]); setActivePlanId(plan.id); setActiveStep(0); setSelectedEventId(null);
    setImportWarnings([]); setActiveTab(includeStarterEvents ? 'table' : 'editor'); markLocalMutation();
  }, [markLocalMutation]);

  const handleDuplicatePlan = useCallback(() => {
    const result = duplicatePlan(plans, resolvedPlanId);
    if (!result) return;
    setPlans(result.plans); setActivePlanId(result.created.id); setActiveStep(0); setSelectedEventId(null); markLocalMutation();
  }, [plans, resolvedPlanId, markLocalMutation]);

  const handleDeletePlan = useCallback(() => {
    if (plans.length <= 1) return;
    const nextPlans = deletePlan(plans, resolvedPlanId);
    dropDraft(resolvedPlanId);
    setPlans(nextPlans); setActivePlanId(nextPlans.at(0)?.id ?? ''); setActiveStep(0); setSelectedEventId(null);
    markPlanDeleted(resolvedPlanId);
  }, [plans, resolvedPlanId, dropDraft, markPlanDeleted]);

  const handleImportScenario = useCallback((imported: Scenario, warnings: string[]) => {
    dropDraft(resolvedPlanId);
    updateActiveScenario(() => imported);
    setActiveStep(0); setSelectedEventId(null); setImportWarnings(warnings);
  }, [resolvedPlanId, dropDraft, updateActiveScenario]);

  const handleImportAsNewPlan = useCallback((imported: Scenario, warnings: string[]) => {
    const created: SavedPlan = { id: generateSecureId('PLAN'), scenario: imported, updatedAt: new Date().toISOString() };
    setPlans((prev) => [...prev, created]); setActivePlanId(created.id);
    setActiveStep(0); setSelectedEventId(null); setImportWarnings(warnings); markLocalMutation();
  }, [markLocalMutation]);

  const handleAddUpdate = useCallback((update: Update) => {
    updateActiveScenario((prev) => {
      const nextUpdates = [...prev.updates, update];
      setActiveStep(nextUpdates.length);
      return { ...prev, updates: nextUpdates };
    });
  }, [updateActiveScenario]);

  const handleAddUpdates = useCallback((updates: Update[]) => {
    if (updates.length === 0) return;
    updateActiveScenario((prev) => {
      const nextUpdates = [...prev.updates, ...updates];
      setActiveStep(nextUpdates.length);
      return { ...prev, updates: nextUpdates };
    });
  }, [updateActiveScenario]);

  const handleRemoveUpdate = useCallback((updateId: string) => {
    updateActiveScenario((prev) => {
      const nextUpdates = prev.updates.filter((u) => u.id !== updateId);
      setActiveStep((curr) => Math.min(curr, nextUpdates.length));
      return { ...prev, updates: nextUpdates };
    });
  }, [updateActiveScenario]);

  const handleResetUpdates = useCallback(() => {
    updateActiveScenario((prev) => ({ ...prev, updates: [] })); setActiveStep(0);
  }, [updateActiveScenario]);

  const handleChangeScenario = useCallback((next: Scenario) => {
    const parsed = safeParseScenarioStrict(next);
    if (parsed.success) {
      if (drafts.has(resolvedPlanId)) dropDraft(resolvedPlanId);
      updateActiveScenario(() => parsed.data);
      setActiveStep((curr) => Math.min(curr, parsed.data.updates.length));
      return;
    }
    const issues = parsed.error.issues.map((iss) => `${iss.path.join('.') || 'scenario'}: ${iss.message}`);
    const draft: PlanDraft = { planId: resolvedPlanId, scenario: next, issues, updatedAt: new Date().toISOString() };
    savePlanDraft(session.userId, draft);
    setDrafts((prev) => new Map(prev).set(resolvedPlanId, draft));
  }, [drafts, resolvedPlanId, dropDraft, session.userId, updateActiveScenario]);

  const handleLoadBlankStarter = useCallback(() => {
    dropDraft(resolvedPlanId); updateActiveScenario(() => createMinimalCustomScenario());
    setActiveStep(0); setSelectedEventId(null); setImportWarnings([]);
  }, [resolvedPlanId, dropDraft, updateActiveScenario]);

  const handleResetPreset = useCallback(() => {
    dropDraft(resolvedPlanId);
    const match = SCENARIO_PRESETS.find((p) => `preset-${p.id}` === resolvedPlanId);
    updateActiveScenario(() => (match ? structuredClone(match.scenario) : createMinimalCustomScenario()));
    setActiveStep(0); setSelectedEventId(null); setImportWarnings([]);
  }, [resolvedPlanId, dropDraft, updateActiveScenario]);

  const handleViewHistory = useCallback((eventId: string) => {
    setSelectedEventId(eventId); setHistoryRequestNonce((n) => n + 1); setActiveTab('changes');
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
    { id: 'table', label: 'Schedule' },
    { id: 'grid', label: 'Venue Grid' },
    { id: 'changes', label: `Changes (${activeSnapshot.changeLog.length})` },
    { id: 'volunteers', label: `Volunteers (${activeWorld.volunteers.size})` },
    { id: 'editor', label: 'Edit Setup' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-blue-600 focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white">
        Skip to main content
      </a>

      <HeaderBar
        plans={plans} activePlanId={resolvedPlanId} onSelectPlan={handleSelectPlan} session={session} onSignOut={onSignOut}
        syncStatus={syncStatus} onRetrySync={triggerSync} theme={theme} onToggleTheme={onToggleTheme}
        onOpenCreatePlan={() => setCreatePlanOpen(true)} onOpenImportExport={() => setImportExportOpen(true)}
        onOpenAddDisruption={() => setAddDisruptionOpen(true)} onOpenApiInfo={() => setApiInfoOpen(true)}
      />

      <UpdateStepper snapshots={solveResult.snapshots} activeStep={clampedStep} onSelectStep={(step) => setActiveStep(Math.max(0, Math.min(maxStep, step)))} />

      {importWarnings.length > 0 ? (
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-4">
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 px-4 py-2.5 text-xs text-amber-950 dark:text-amber-200 flex items-center justify-between gap-3">
            <span>Imported custom scenario with {importWarnings.length} alias normalization warning(s).</span>
            <button type="button" onClick={() => setImportWarnings([])} className="rounded border border-amber-400 dark:border-amber-700 px-2 py-0.5 font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/50">Dismiss</button>
          </div>
        </div>
      ) : null}

      <KpiStrip snapshot={activeSnapshot} onJumpToVolunteers={() => setActiveTab('volunteers')} onOpenValidation={() => setValidationOpen(true)} />

      <main id="main-content" tabIndex={-1} className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Workspace views">
            {tabs.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id} id={`tab-${tab.id}`} type="button" role="tab" aria-selected={selected} aria-controls={`panel-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={selected ? 'rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 px-3.5 py-1.5 text-xs font-semibold shadow-xs' : 'rounded-lg px-3.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {attendeeCount.toLocaleString('en-IN')} Attendees · {activeWorld.volunteers.size} Volunteers · {activeWorld.venues.size} Venues · {activeWorld.events.size} Events
          </p>
        </div>

        <div id={`panel-${activeTab}`} role="tabpanel" aria-labelledby={`tab-${activeTab}`}>
          {activeTab === 'table' ? (
            <ScheduleTable world={activeWorld} snapshot={activeSnapshot} prevSnapshot={prevSnapshot} selectedEventId={selectedEventId} onSelectEvent={setSelectedEventId} onViewHistory={handleViewHistory} />
          ) : activeTab === 'grid' ? (
            <VenueSlotGrid world={activeWorld} snapshot={activeSnapshot} selectedEventId={selectedEventId} onSelectEvent={setSelectedEventId} />
          ) : activeTab === 'changes' ? (
            <AuditSidebar
              snapshots={solveResult.snapshots} activeSnapshot={activeSnapshot}
              selectedEventId={selectedEventId} historyRequestNonce={historyRequestNonce}
              onSelectEvent={setSelectedEventId} onClearFilter={() => setSelectedEventId(null)}
            />
          ) : activeTab === 'volunteers' ? (
            <VolunteersView world={activeWorld} snapshot={activeSnapshot} />
          ) : (
            <Suspense fallback={null}>
              <ScenarioEditorView
                scenario={scenario} onChangeScenario={handleChangeScenario} onResetPreset={handleResetPreset}
                onLoadBlankStarter={handleLoadBlankStarter} onDuplicatePlan={handleDuplicatePlan} onDeletePlan={handleDeletePlan}
                canDeletePlan={plans.length > 1} draftIssues={activeDraft?.issues ?? []} onDiscardDraft={() => dropDraft(resolvedPlanId)}
              />
            </Suspense>
          )}
        </div>
      </main>

      <div aria-live="polite" className="sr-only">
        Showing step {clampedStep} of {maxStep}: {activeSnapshot.updateSummary}. Status {activeSnapshot.validation.valid ? 'valid' : 'invalid'} ({activeSnapshot.validation.violations.length} violations).
      </div>

      <ValidationModal open={validationOpen} snapshot={activeSnapshot} onClose={() => setValidationOpen(false)} />
      {createPlanOpen ? <Suspense fallback={null}><CreatePlanModal open={createPlanOpen} onCreatePlan={handleCreatePlan} onClose={() => setCreatePlanOpen(false)} /></Suspense> : null}
      {importExportOpen ? <Suspense fallback={null}><ImportExportModal open={importExportOpen} scenario={scenario} activePlanName={fallbackScenario.name} world={activeWorld} snapshot={activeSnapshot} solveResult={solveResult} onImportScenario={handleImportScenario} onImportAsNewPlan={handleImportAsNewPlan} onClose={() => setImportExportOpen(false)} /></Suspense> : null}
      {addDisruptionOpen ? <Suspense fallback={null}><AddDisruptionModal key={`${resolvedPlanId}-${scenario.name}`} open={addDisruptionOpen} scenario={scenario} onAddUpdate={handleAddUpdate} onAddUpdates={handleAddUpdates} onRemoveUpdate={handleRemoveUpdate} onResetUpdates={handleResetUpdates} onClose={() => setAddDisruptionOpen(false)} /></Suspense> : null}
      {apiInfoOpen ? <Suspense fallback={null}><ApiInfoModal open={apiInfoOpen} onClose={() => setApiInfoOpen(false)} /></Suspense> : null}
    </div>
  );
}
