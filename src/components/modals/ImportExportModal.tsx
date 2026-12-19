import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  DEFAULT_CSV_IMPORT_DEFAULTS,
  normalizeScenarioInput,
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
import { ImportTabPanel, type ImportPreview } from './ImportTabPanel';

interface ImportExportModalProps {
  open: boolean;
  scenario: Scenario;
  activePlanName?: string;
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

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const preview = useMemo<ImportPreview | null>(() => {
    if (pastedText.trim().length === 0) return null;
    try {
      const normalized = normalizeScenarioInput(pastedText, csvDefaults);
      return { scenario: normalized.scenario, warnings: normalized.warnings, error: null };
    } catch (err) {
      const message = err instanceof ScenarioInputError
        ? `${err.code}: ${err.message}`
        : err instanceof Error
          ? err.message
          : 'Unable to parse scenario input.';
      return { scenario: null, warnings: [], error: message };
    }
  }, [pastedText, csvDefaults]);

  if (!open) return null;

  const processRawInput = (rawText: string): void => {
    setErrorMsg(null);
    setWarnings([]);
    try {
      const normalized = normalizeScenarioInput(rawText, csvDefaults);
      setWarnings(normalized.warnings);
      onImportScenario(normalized.scenario, normalized.warnings);
      if (normalized.warnings.length === 0) onClose();
    } catch (err) {
      if (err instanceof ScenarioInputError) setErrorMsg(`${err.code}: ${err.message}`);
      else setErrorMsg(err instanceof Error ? err.message : 'Unable to parse scenario input.');
    }
  };

  const handleImportAsNew = (): void => {
    if (!preview?.scenario || !onImportAsNewPlan) return;
    onImportAsNewPlan(preview.scenario, preview.warnings);
    onClose();
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.item(0);
    if (!file) return;
    try {
      const text = await file.text();
      setPastedText(text);
      setErrorMsg(null);
      setWarnings([]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to read uploaded file.');
    } finally {
      event.target.value = '';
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
    'w-full text-left rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-4 py-3 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:border-blue-500';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div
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

        <div role="tablist" aria-label="Import or export" className="mt-4 flex gap-2">
          <button type="button" role="tab" aria-selected={tab === 'import'} onClick={() => setTab('import')} className={tabClass(tab === 'import')}>
            Import Scenario
          </button>
          <button type="button" role="tab" aria-selected={tab === 'export'} onClick={() => setTab('export')} className={tabClass(tab === 'export')}>
            Export Output
          </button>
        </div>

        {tab === 'import' ? (
          <ImportTabPanel
            pastedText={pastedText}
            onChangeText={setPastedText}
            onFileChange={handleFileChange}
            onLoadPasted={() => processRawInput(pastedText)}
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
            <button type="button" onClick={() => runDownload('crisis-manager-result.json', exportSolveResultToJson(solveResult), 'application/json;charset=utf-8')} className={exportBtnClass}>
              Download Full SolveResult (JSON)
            </button>
            <button type="button" onClick={() => runDownload(`crisis-manager-step-${snapshot.step}-schedule.csv`, exportScheduleToCsv(world, snapshot), 'text/csv;charset=utf-8')} className={exportBtnClass}>
              Download Step {snapshot.step} Schedule (CSV)
            </button>
            <button type="button" onClick={() => runDownload(`crisis-manager-step-${snapshot.step}-changelog.csv`, exportChangeLogToCsv(snapshot), 'text/csv;charset=utf-8')} className={exportBtnClass}>
              Download Step {snapshot.step} Change Log (CSV)
            </button>
            <button type="button" onClick={() => runDownload('crisis-manager-scenario.json', `${JSON.stringify(scenario, null, 2)}\n`, 'application/json;charset=utf-8')} className={exportBtnClass}>
              Download Active Scenario Input (JSON)
            </button>
            {exportedNote ? (
              <p className="text-xs text-emerald-800 dark:text-emerald-300 font-medium pt-1">{exportedNote}</p>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
