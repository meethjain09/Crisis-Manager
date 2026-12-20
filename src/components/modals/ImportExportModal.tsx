import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  DEFAULT_CSV_IMPORT_DEFAULTS,
  ScenarioInputError,
  type CsvImportDefaults,
  type Scenario,
  type Snapshot,
  type SolveResult,
  type WorldState,
} from '../../engine';
import {
  downloadTextFile, exportChangeLogToCsv, exportScheduleToCsv, exportSolveResultToJson,
} from '../../lib/csv';
import { exportEligibility, replayPreview } from '../../lib/workspace/resultTransfer';
import { useModalFocusTrap } from '../../lib/useModalFocusTrap';
import { ImportTabPanel, type ImportPreview } from './ImportTabPanel';
import { moveHorizontalTabFocus } from '../layout/horizontalTabs';

interface ImportExportModalProps {
  open: boolean;
  scenario: Scenario;
  activePlanName?: string;
  original?: string | null;
  world: WorldState;
  snapshot: Snapshot;
  solveResult: SolveResult;
  onImportScenario: (scenario: Scenario, warnings: string[]) => void;
  onImportAsNewPlan?: (scenario: Scenario, warnings: string[]) => void;
  onClose: () => void;
}

export function ImportExportModal({
  open,
  scenario,
  activePlanName,
  original,
  world,
  snapshot,
  solveResult,
  onImportScenario,
  onImportAsNewPlan,
  onClose,
}: ImportExportModalProps) {
  const [tab, setTab] = useState<'import' | 'export'>('import');
  const [pastedText, setPastedText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [exportedNote, setExportedNote] = useState<string | null>(null);
  const [csvDefaults, setCsvDefaults] = useState<CsvImportDefaults>({ ...DEFAULT_CSV_IMPORT_DEFAULTS });

  const readId = useRef(0);
  const [reading, setReading] = useState(false);
  const dialogRef = useModalFocusTrap(open, onClose);

  const preview = useMemo<ImportPreview | null>(() => {
    if (pastedText.trim().length === 0) return null;
    try {
      return { ...replayPreview(pastedText, csvDefaults), error: null };
    } catch (err) {
      const message = err instanceof ScenarioInputError
        ? `${err.code}: ${err.message}`
        : err instanceof Error
          ? err.message
          : 'Unable to parse scenario input.';
      return { scenario: null, warnings: [], error: message };
    }
  }, [pastedText, csvDefaults]);

  const savedComparison = useMemo(() => {
    if (!original) return null;
    try {
      const stored = replayPreview(original, DEFAULT_CSV_IMPORT_DEFAULTS);
      return 'replay' in stored ? stored.replay : null;
    } catch { return null; }
  }, [original]);

  if (!open) return null;

  const eligibility = exportEligibility(scenario, solveResult, snapshot, world);
  const pending = reading || !!pastedText.trim() || !!errorMsg;
  const processRawInput = (): void => {
    if (!preview?.scenario || preview.replay?.preserve || reading) return;
    setWarnings(preview.warnings);
    onImportScenario(preview.scenario, preview.warnings);
    if (preview.warnings.length === 0) onClose();
    else setPastedText('');
  };

  const handleImportAsNew = (): void => {
    if (reading || !preview?.scenario || !onImportAsNewPlan) return;
    onImportAsNewPlan(preview.scenario, preview.warnings);
    onClose();
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.item(0);
    if (!file) return;
    const id = ++readId.current;
    setReading(true);
    setPastedText('');
    try {
      const text = await file.text();
      if (readId.current !== id) return;
      setPastedText(text);
      setErrorMsg(null);
      setWarnings([]);
    } catch (err) {
      if (readId.current !== id) return;
      setErrorMsg(err instanceof Error ? err.message : 'Failed to read uploaded file.');
    } finally {
      if (readId.current === id) { setReading(false); event.target.value = ''; }
    }
  };

  const runDownload = (filename: string, content: string, mimeType: string): void => {
    downloadTextFile(filename, content, mimeType);
    setExportedNote(`Downloaded ${filename}`);
  };

  const tabClass = (active: boolean) =>
    active
      ? 'rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 px-3.5 py-1.5 text-xs font-semibold'
      : 'rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200';

  const exportBtnClass =
    'w-full text-left rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-4 py-3 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:border-blue-500 disabled:opacity-50 disabled:cursor-not-allowed';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-export-modal-title"
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h2 id="import-export-modal-title" className="text-lg font-bold text-slate-900 dark:text-slate-50">
              Import / Export Scenario
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Load judge JSON/CSV (with alias normalization &amp; XSS checks) or export formula-safe CSV/JSON.
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800">
            Close
          </button>
        </div>

        <div role="tablist" aria-label="Import or export" onKeyDown={moveHorizontalTabFocus} className="mt-4 flex gap-2">
          <button id="files-tab-import" type="button" role="tab" tabIndex={tab === 'import' ? 0 : -1} aria-selected={tab === 'import'} aria-controls="files-panel" onClick={() => setTab('import')} className={tabClass(tab === 'import')}>
            Import Scenario
          </button>
          <button id="files-tab-export" type="button" role="tab" tabIndex={tab === 'export' ? 0 : -1} aria-selected={tab === 'export'} aria-controls="files-panel" onClick={() => setTab('export')} className={tabClass(tab === 'export')}>
            Export Output
          </button>
        </div>

        <div id="files-panel" role="tabpanel" aria-labelledby={`files-tab-${tab}`}>{tab === 'import' ? (
          <ImportTabPanel
            pastedText={pastedText}
            onChangeText={value => { readId.current++; setReading(false); setErrorMsg(null); setPastedText(value); }}
            onFileChange={handleFileChange}
            onLoadPasted={processRawInput}
            onImportAsNew={onImportAsNewPlan ? handleImportAsNew : undefined}
            activePlanName={activePlanName ?? scenario.name}
            preview={preview}
            csvDefaults={csvDefaults}
            onChangeCsvDefaults={setCsvDefaults}
            errorMsg={errorMsg}
            warnings={warnings}
          />
        ) : (
          <div className="mt-4 space-y-2.5">
            <p role="status" className="text-sm">
              {pending ? 'Finish or clear the pending import before downloading results.' :
                !eligibility.current ? 'Results unavailable for this draft. Save the raw input below.' :
                `Step ${snapshot.step} · Revision ${snapshot.scenarioRevision} · Rules ${snapshot.rulesVersion}`}
            </p>
            {!pending && eligibility.diagnostic && (
              <button type="button" className={exportBtnClass} onClick={() => runDownload(
                'crisis-manager-diagnostic.json',
                JSON.stringify({ report: 'Diagnostic', selectedStep: snapshot.step, scenario, result: solveResult }, null, 2),
                'application/json;charset=utf-8'
              )}>Download diagnostic report (JSON) · Some steps failed validation</button>
            )}
            <button type="button" disabled={pending || !eligibility.full} onClick={() => runDownload('crisis-manager-result.json', exportSolveResultToJson(solveResult, scenario, snapshot.step), 'application/json;charset=utf-8')} className={exportBtnClass}>
              Download Full SolveResult (JSON)
            </button>
            <button type="button" disabled={pending || !eligibility.step} onClick={() => runDownload(`crisis-manager-step-${snapshot.step}-schedule.csv`, exportScheduleToCsv(world, snapshot), 'text/csv;charset=utf-8')} className={exportBtnClass}>
              Download Step {snapshot.step} Schedule (CSV)
            </button>
            <button type="button" disabled={pending || !eligibility.step} onClick={() => runDownload(`crisis-manager-step-${snapshot.step}-changelog.csv`, exportChangeLogToCsv(snapshot), 'text/csv;charset=utf-8')} className={exportBtnClass}>
              Download Step {snapshot.step} Change Log (CSV)
            </button>
            <button type="button" onClick={() => runDownload('crisis-manager-scenario.json', `${JSON.stringify(scenario, null, 2)}\n`, 'application/json;charset=utf-8')} className={exportBtnClass}>
              {eligibility.current ? 'Download Active Scenario Input (JSON)' : 'Download Raw Draft (JSON)'}
            </button>
            {savedComparison && (
              <p className="text-xs">
                Original spend ₹{savedComparison.before.toLocaleString('en-IN')} → replay ₹{savedComparison.after.toLocaleString('en-IN')}.
                {savedComparison.changedSteps.length > 0 && ' Changed steps ' + savedComparison.changedSteps.join(', ')}
              </p>
            )}
            {original && (
              <button type="button" className={exportBtnClass} onClick={() => runDownload(
                'crisis-manager-original.json', original, 'application/json;charset=utf-8'
              )}>Download original plan from earlier rules (JSON)</button>
            )}
            {exportedNote ? (
              <p className="text-xs text-emerald-800 dark:text-emerald-300 font-medium pt-1">{exportedNote}</p>
            ) : null}
          </div>
        )}</div>
      </div>
    </div>
  );
}
