import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ChargesAndRestarts } from './ChargesAndRestarts';
import { AuditSidebar } from './changelog/AuditSidebar';
import { KpiStrip } from './kpi/KpiStrip';
import { ValidationModal } from './kpi/ValidationModal';
import { HeaderBar } from './layout/HeaderBar';
import { CursorGlow } from './layout/WorkspaceMotion';
import { useReplayMotion } from './layout/useReplayMotion';
import { Icon } from './layout/Icon';
import { WorkspaceRail, type WorkspaceTab } from './layout/WorkspaceRail';
import { OverviewView } from './overview/OverviewView';
import { ScheduleTable } from './schedule/ScheduleTable';
import { VenueSlotGrid } from './schedule/VenueSlotGrid';
import { UpdateStepper } from './timeline/UpdateStepper';
import { VolunteersView } from './volunteers/VolunteersView';
import { createMinimalCustomScenario, SCENARIO_PRESETS } from '../data/presets';
import { generateSecureId, safeParseScenarioStrict, type Scenario, type Update } from '../engine';
import type { UserSession } from '../lib/auth/authService';
import type { ThemeMode } from '../lib/theme';
import { clearPlanDraft, loadPlanDrafts, savePlanDraft, type PlanDraft } from '../lib/workspace/planDraftStore';
import { deletePlan, duplicatePlan, loadUserPlans, originalPlan, saveUserPlans, type SavedPlan } from '../lib/workspace/scenarioStore';
import { useCloudSync } from '../lib/workspace/useCloudSync';
import { useWorkspaceSolve } from '../lib/workspace/useWorkspaceSolve';

const ImportExportModal = lazy(() => import('./modals/ImportExportModal').then((m) => ({ default: m.ImportExportModal })));
const AddDisruptionModal = lazy(() => import('./modals/AddDisruptionModal').then((m) => ({ default: m.AddDisruptionModal })));
const ApiInfoModal = lazy(() => import('./modals/ApiInfoModal').then((m) => ({ default: m.ApiInfoModal })));
const CreatePlanModal = lazy(() => import('./modals/CreatePlanModal').then((m) => ({ default: m.CreatePlanModal })));
const ScenarioEditorView = lazy(() => import('./editor/ScenarioEditorView').then((m) => ({ default: m.ScenarioEditorView })));

interface WorkspaceViewProps { session: UserSession; theme: ThemeMode; demoEntrance?: boolean; onToggleTheme: () => void; onSignOut: () => void; }

export function WorkspaceView({ session, theme, demoEntrance = false, onToggleTheme, onSignOut }: WorkspaceViewProps) {
  const [plans, setPlans] = useState<SavedPlan[]>(() => loadUserPlans(session.userId));
  const [drafts, setDrafts] = useState<Map<string, PlanDraft>>(() => loadPlanDrafts(session.userId));
  const [activePlanId, setActivePlanId] = useState<string>(() => plans.at(0)?.id ?? '');
  const [activeStep, setActiveStep] = useState<number>(0);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [scheduleSlotId, setScheduleSlotId] = useState<string | null>(null);
  const [planViewVersion, setPlanViewVersion] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [entrance, setEntrance] = useState<WorkspaceTab | 'demo' | null>(demoEntrance ? 'demo' : null);
  const mainRef = useRef<HTMLElement>(null);
  const [historyRequestNonce, setHistoryRequestNonce] = useState<number>(0);
  const [modal, setModal] = useState<'validation' | 'files' | 'disruption' | 'plan' | 'api' | null>(null);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const mountedRef = useRef(false);
  const resetSelection = useCallback(() => {
    setActiveStep(0);
    setSelectedEventId(null);
    setScheduleSlotId(null);
    setHistoryRequestNonce(0);
    setPlanViewVersion((version) => version + 1);
  }, []);

  useEffect(() => {
    if (!mountedRef.current) { mountedRef.current = true; return; }
    saveUserPlans(session.userId, plans);
  }, [session.userId, plans]);

  useEffect(() => {
    if (!entrance) return;
    const timer = window.setTimeout(() => setEntrance(null), 950);
    return () => window.clearTimeout(timer);
  }, [entrance]);

  const handleApplyMergedPlans = useCallback((merged: SavedPlan[]) => {
    setPlans(merged);
    if (!merged.some((p) => p.id === activePlanId)) {
      setActivePlanId(merged.at(0)?.id ?? '');
      resetSelection();
      setImportWarnings([]);
    }
  }, [activePlanId, resetSelection]);

  const { syncStatus, triggerSync, markLocalMutation, markPlanDeleted } = useCloudSync({
    session, plans, onApplyMergedPlans: handleApplyMergedPlans,
  });

  const activePlan = plans.find((p) => p.id === activePlanId) ?? plans.at(0);
  const resolvedPlanId = activePlan?.id ?? '';
  const activeDraft = drafts.get(resolvedPlanId) ?? null;
  const fallbackScenario = activePlan ? activePlan.scenario : createMinimalCustomScenario();
  const scenario = activeDraft ? activeDraft.scenario : fallbackScenario;
  const { blocked, solveResult, maxStep, clampedStep, activeSnapshot, prevSnapshot, activeWorld } = useWorkspaceSolve({
    scenario, fallbackScenario, activeDraft, activeStep,
  });
  const planViewKey = `${resolvedPlanId}-${planViewVersion}`;
  const viewKey = `${planViewKey}-${solveResult.scenarioRevision}-${clampedStep}`;
  useReplayMotion(mainRef, blocked ? 'editor' : activeTab, viewKey, clampedStep);
  const attendeeCount = scenario.totalAttendees;
  const currentEventId = selectedEventId && activeWorld.events.has(selectedEventId) ? selectedEventId : null;
  const interruptions = activeSnapshot.assignments.some((assignment) => assignment.interrupted);

  useEffect(() => {
    const desktop = window.matchMedia?.('(min-width: 960px)');
    const closeOnDesktop = () => { if (desktop?.matches) setMenuOpen(false); };
    desktop?.addEventListener('change', closeOnDesktop);
    return () => desktop?.removeEventListener('change', closeOnDesktop);
  }, []);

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
    setActivePlanId(planId); resetSelection(); setModal(null); setImportWarnings([]);
  }, [resetSelection]);

  const handleCreatePlan = useCallback((plan: SavedPlan, includeStarterEvents: boolean) => {
    setPlans((prev) => [...prev, plan]); setActivePlanId(plan.id); resetSelection();
    setImportWarnings([]); setActiveTab(includeStarterEvents ? 'overview' : 'editor'); markLocalMutation();
  }, [markLocalMutation, resetSelection]);

  const handleDuplicatePlan = useCallback(() => {
    const result = duplicatePlan(plans, resolvedPlanId);
    if (!result) return;
    setPlans(result.plans); setActivePlanId(result.created.id); resetSelection(); setImportWarnings([]); markLocalMutation();
  }, [plans, resolvedPlanId, markLocalMutation, resetSelection]);

  const handleDeletePlan = useCallback(() => {
    if (plans.length <= 1) return;
    const nextPlans = deletePlan(plans, resolvedPlanId);
    dropDraft(resolvedPlanId);
    setPlans(nextPlans); setActivePlanId(nextPlans.at(0)?.id ?? ''); resetSelection(); setImportWarnings([]);
    markPlanDeleted(resolvedPlanId);
  }, [plans, resolvedPlanId, dropDraft, markPlanDeleted, resetSelection]);

  const handleImportScenario = useCallback((imported: Scenario, warnings: string[]) => {
    dropDraft(resolvedPlanId);
    updateActiveScenario(() => imported);
    resetSelection(); setImportWarnings(warnings);
  }, [resolvedPlanId, dropDraft, updateActiveScenario, resetSelection]);

  const handleImportAsNewPlan = useCallback((imported: Scenario, warnings: string[]) => {
    const created: SavedPlan = { id: generateSecureId('PLAN'), scenario: imported, updatedAt: new Date().toISOString() };
    setPlans((prev) => [...prev, created]); setActivePlanId(created.id);
    resetSelection(); setActiveTab('overview'); setImportWarnings(warnings); markLocalMutation();
  }, [markLocalMutation, resetSelection]);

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
    resetSelection(); setImportWarnings([]);
  }, [resolvedPlanId, dropDraft, updateActiveScenario, resetSelection]);

  const handleResetPreset = useCallback(() => {
    dropDraft(resolvedPlanId);
    const match = SCENARIO_PRESETS.find((p) => `preset-${p.id}` === resolvedPlanId);
    updateActiveScenario(() => (match ? structuredClone(match.scenario) : createMinimalCustomScenario()));
    resetSelection(); setImportWarnings([]);
  }, [resolvedPlanId, dropDraft, updateActiveScenario, resetSelection]);

  const handleViewHistory = useCallback((eventId: string) => {
    setSelectedEventId(eventId); setHistoryRequestNonce((n) => n + 1); setActiveTab('changes');
    requestAnimationFrame(() => mainRef.current?.focus());
  }, []);

  const tabs: ReadonlyArray<{ id: WorkspaceTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'table', label: 'Schedule' },
    { id: 'grid', label: 'Venue Grid' },
    { id: 'changes', label: blocked ? 'Changes' : `Changes (${activeSnapshot.changeLog.length})` },
    { id: 'volunteers', label: 'Volunteers' },
    { id: 'editor', label: 'Edit Setup' },
  ];

  const openDisruption = () => blocked ? setActiveTab('editor') : setModal('disruption');
  const navigate = (tab: WorkspaceTab, pointer = true) => {
    setEntrance(pointer && tab !== activeTab ? tab : null);
    if (tab === 'table') setScheduleSlotId(null);
    if (tab === 'changes') setHistoryRequestNonce(0);
    setActiveTab(tab);
    if (menuOpen) {
      setMenuOpen(false);
      requestAnimationFrame(() => mainRef.current?.focus());
    }
  };
  const openSchedule = (slotId: string | null) => {
    setScheduleSlotId(slotId);
    setActiveTab('table');
    requestAnimationFrame(() => mainRef.current?.focus());
  };
  const afterMenu = (action: () => void) => {
    setMenuOpen(false);
    action();
  };
  const scale = `${attendeeCount === undefined ? '' : `${attendeeCount.toLocaleString('en-IN')} Attendees · `}${scenario.volunteers.length} Volunteers · ${blocked ? scenario.venues.length : activeWorld.venues.size} Venues · ${blocked ? scenario.events.length : activeWorld.events.size} Events`;
  const dialogLoading = <div className="cm-surface cm-panel cm-dialog-loading" role="status">Opening dialog…</div>;

  return (
    <div className="cm-app cm-workspace" data-view={activeTab}>
      <CursorGlow />
      <div className="cm-shell" data-entrance={entrance ?? undefined} data-modal-background>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-blue-600 focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white">
        Skip to main content
      </a>

      <WorkspaceRail tabs={tabs} activeTab={activeTab} onTab={navigate} open={menuOpen} onClose={() => setMenuOpen(false)}
        onNewPlan={() => afterMenu(() => setModal('plan'))}
        onDisruption={!blocked && clampedStep < maxStep ? () => afterMenu(openDisruption) : undefined}
        onApi={() => afterMenu(() => setModal('api'))} onSignOut={onSignOut} name={session.name} />
      <div className="cm-work" data-modal-background>
      <HeaderBar
        plans={plans} activePlanId={resolvedPlanId} onSelectPlan={handleSelectPlan} scale={scale}
        syncStatus={syncStatus} onRetrySync={triggerSync} theme={theme} onToggleTheme={onToggleTheme}
        onOpenImportExport={() => setModal('files')}
        menu={<button type="button" className="cm-control cm-menu-button" aria-label="Open navigation" aria-expanded={menuOpen}
          aria-controls="workspace-rail" onClick={() => setMenuOpen(true)}><Icon name="menu" /></button>}
      />

      {blocked ? (
        <div role="alert" className="cm-surface cm-panel cm-warning text-sm">
          <button type="button" className="mr-3 font-semibold underline" onClick={() => setModal('validation')}>
            Schedule Health · INVALID
          </button>
          Results unavailable. {activeSnapshot.validation.violations.at(0)?.message} Fix the draft in Edit Setup or download the raw input.
        </div>
      ) : <UpdateStepper snapshots={solveResult.snapshots} activeStep={clampedStep} update={clampedStep > 0 ? scenario.updates.at(clampedStep - 1) : undefined} onSelectStep={(step) => {
        setEntrance(null);
        setScheduleSlotId(null);
        setActiveStep(Math.max(0, Math.min(maxStep, step)));
      }} onOpenValidation={() => setModal('validation')} onOpenDisruption={openDisruption} />}

      {importWarnings.length > 0 ? (
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-4">
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 px-4 py-2.5 text-xs text-amber-950 dark:text-amber-200 flex items-center justify-between gap-3">
            <span>Imported custom scenario with {importWarnings.length} alias normalization warning(s).</span>
            <button type="button" onClick={() => setImportWarnings([])} className="rounded border border-amber-400 dark:border-amber-700 px-2 py-0.5 font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/50">Dismiss</button>
          </div>
        </div>
      ) : null}

      <main id="main-content" ref={mainRef} tabIndex={-1} className="cm-main">
        {!blocked && (activeTab !== 'overview' || interruptions) && <ChargesAndRestarts key={resolvedPlanId} snapshot={activeSnapshot} world={activeWorld}
          latest={clampedStep === maxStep} onApprove={handleAddUpdate} />}

        <div key={activeTab} id={`panel-${activeTab}`} role="tabpanel" aria-labelledby={`tab-${activeTab}`}>
          {blocked && activeTab !== 'editor' ? (
            <button className="font-semibold text-sm underline" onClick={() => setActiveTab('editor')}>Review draft in Edit Setup</button>
          ) : activeTab === 'overview' ? (
            <>
              <KpiStrip snapshot={activeSnapshot} rosterSize={activeWorld.volunteers.size} onJumpToVolunteers={() => navigate('volunteers')}
                onOpenValidation={() => setModal('validation')} showHealth={false} />
              <OverviewView key={viewKey} world={activeWorld} snapshot={activeSnapshot} previous={prevSnapshot}
                snapshots={solveResult.snapshots} selectedEventId={currentEventId} onSelectEvent={setSelectedEventId}
                onSchedule={openSchedule} onChanges={() => navigate('changes')} onHistory={handleViewHistory} />
              {!interruptions && <ChargesAndRestarts key={resolvedPlanId} snapshot={activeSnapshot} world={activeWorld}
                latest={clampedStep === maxStep} onApprove={handleAddUpdate} compact />}
            </>
          ) : activeTab === 'table' ? (
            <ScheduleTable key={planViewKey} world={activeWorld} snapshot={activeSnapshot} prevSnapshot={prevSnapshot} selectedEventId={currentEventId}
              slotId={scheduleSlotId} onClearSlot={() => setScheduleSlotId(null)} onSelectEvent={setSelectedEventId} onViewHistory={handleViewHistory} />
          ) : activeTab === 'grid' ? (
            <VenueSlotGrid key={planViewKey} world={activeWorld} snapshot={activeSnapshot} selectedEventId={currentEventId} onSelectEvent={setSelectedEventId} />
          ) : activeTab === 'changes' ? (
            <AuditSidebar key={viewKey}
              snapshots={solveResult.snapshots} activeSnapshot={activeSnapshot}
              selectedEventId={currentEventId} historyRequestNonce={historyRequestNonce}
              onSelectEvent={setSelectedEventId} onClearFilter={() => setSelectedEventId(null)}
            />
          ) : activeTab === 'volunteers' ? (
            <VolunteersView key={planViewKey} world={activeWorld} snapshot={activeSnapshot} />
          ) : (
            <Suspense fallback={<p role="status" className="cm-surface cm-panel">Opening setup…</p>}>
              <ScenarioEditorView key={planViewKey}
                scenario={scenario} onChangeScenario={handleChangeScenario} onResetPreset={handleResetPreset}
                onLoadBlankStarter={handleLoadBlankStarter} onDuplicatePlan={handleDuplicatePlan} onDeletePlan={handleDeletePlan}
                canDeletePlan={plans.length > 1} draftIssues={activeDraft?.issues ?? []} onDiscardDraft={() => dropDraft(resolvedPlanId)}
              />
            </Suspense>
          )}
        </div>
      </main>

      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {!blocked && `Showing step ${clampedStep} of ${maxStep}. ${activeSnapshot.updateSummary}. Schedule ${activeSnapshot.validation.valid ? 'valid' : 'invalid'}.`}
      </div>
      </div>
      </div>

      <ValidationModal open={modal === 'validation'} snapshot={activeSnapshot} onClose={() => setModal(null)} />
      {modal === 'plan' ? <Suspense fallback={dialogLoading}><CreatePlanModal open onCreatePlan={handleCreatePlan} onClose={() => setModal(null)} /></Suspense> : null}
      {modal === 'files' ? <Suspense fallback={dialogLoading}><ImportExportModal key={viewKey} original={originalPlan(session.userId, resolvedPlanId)} open scenario={scenario} activePlanName={fallbackScenario.name} world={activeWorld} snapshot={activeSnapshot} solveResult={solveResult} onImportScenario={handleImportScenario} onImportAsNewPlan={handleImportAsNewPlan} onClose={() => setModal(null)} /></Suspense> : null}
      {modal === 'disruption' ? <Suspense fallback={dialogLoading}><AddDisruptionModal key={resolvedPlanId} open scenario={scenario} appendAfterStep={maxStep} onAddUpdate={handleAddUpdate} onAddUpdates={handleAddUpdates} onRemoveUpdate={handleRemoveUpdate} onResetUpdates={handleResetUpdates} onClose={() => setModal(null)} /></Suspense> : null}
      {modal === 'api' ? <Suspense fallback={dialogLoading}><ApiInfoModal open onClose={() => setModal(null)} /></Suspense> : null}
    </div>
  );
}
