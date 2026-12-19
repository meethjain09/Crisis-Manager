import { useEffect, useState, type ChangeEvent } from 'react';
import {
  assertSafeUploadPayload,
  normalizeScenarioInput,
  ScenarioInputError,
  type Scenario,
  type Snapshot,
  type SolveResult,
  type WorldState,
} from '../../engine';
import {
  downloadTextFile,
  exportChangeLogToCsv,
  exportScheduleToCsv,
  exportSolveResultToJson,
} from '../../lib/csv';

interface ImportExportModalProps {
  open: boolean;
  scenario: Scenario;
  world: WorldState;
  snapshot: Snapshot;
  solveResult: SolveResult;
  onImportScenario: (scenario: Scenario, warnings: string[]) => void;
  onClose: () => void;
}

export function ImportExportModal({
  open,
  scenario,
  world,
  snapshot,
  solveResult,
  onImportScenario,
  onClose,
}: ImportExportModalProps) {
  const [tab, setTab] = useState<'import' | 'export'>('import');
  const [pastedText, setPastedText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [exportedNote, setExportedNote] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const processRawJson = (rawText: string): void => {
    setErrorMsg(null);
    setWarnings([]);
    try {
      assertSafeUploadPayload(rawText);
      const normalized = normalizeScenarioInput(rawText);
      setWarnings(normalized.warnings);
      onImportScenario(normalized.scenario, normalized.warnings);
      if (normalized.warnings.length === 0) {
        onClose();
      }
    } catch (err) {
      if (err instanceof ScenarioInputError) {
        setErrorMsg(`${err.code}: ${err.message}`);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to parse scenario JSON.');
      }
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.item(0);
    if (!file) return;
    try {
      const text = await file.text();
      setPastedText(text);
      processRawJson(text);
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
            <h2
              id="import-export-modal-title"
              className="text-lg font-bold text-slate-900 dark:text-slate-50"
            >
              Import / Export Scenario
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Load judge JSON (with alias normalization &amp; XSS checks) or export formula-safe CSV/JSON.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Close
          </button>
        </div>

        <div role="tablist" aria-label="Import or export" className="mt-4 flex gap-2">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'import'}
            onClick={() => setTab('import')}
            className={
              tab === 'import'
                ? 'rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 px-3.5 py-1.5 text-xs font-semibold'
                : 'rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200'
            }
          >
            Import Scenario
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'export'}
            onClick={() => setTab('export')}
            className={
              tab === 'export'
                ? 'rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 px-3.5 py-1.5 text-xs font-semibold'
                : 'rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200'
            }
          >
            Export Output
          </button>
        </div>

        {tab === 'import' ? (
          <div className="mt-4 space-y-4">
            <div>
              <label
                htmlFor="scenario-file-input"
                className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1"
              >
                Upload Scenario File (.json / .txt, max 1 MB)
              </label>
              <input
                id="scenario-file-input"
                type="file"
                accept=".json,application/json,text/plain"
                onChange={(e) => {
                  void handleFileChange(e);
                }}
                className="block w-full text-xs text-slate-700 dark:text-slate-300 file:mr-3 file:rounded-lg file:border file:border-slate-300 dark:file:border-slate-700 file:bg-slate-100 dark:file:bg-slate-800 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-900 dark:file:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="scenario-json-input"
                className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1"
              >
                Or Paste Scenario JSON
              </label>
              <textarea
                id="scenario-json-input"
                rows={7}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder='{"name":"My Fest","budget":"5 lakh","slots":[...],"venues":[...],"events":[...]}'
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 font-mono text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => processRawJson(pastedText)}
                className="mt-2 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Load Pasted JSON
              </button>
            </div>

            {errorMsg ? (
              <div
                role="alert"
                className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 p-3 text-xs text-rose-900 dark:text-rose-200"
              >
                {errorMsg}
              </div>
            ) : null}

            {warnings.length > 0 ? (
              <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 p-3 text-xs text-amber-950 dark:text-amber-200 space-y-1">
                <div className="font-semibold">
                  Loaded with {warnings.length} normalization warning(s):
                </div>
                <ul className="list-disc pl-4 space-y-0.5 max-h-32 overflow-y-auto">
                  {warnings.map((w, idx) => (
                    <li key={`${idx}-${w.slice(0, 12)}`}>{w}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="mt-4 space-y-2.5">
            <button
              type="button"
              onClick={() =>
                runDownload(
                  'crisis-manager-result.json',
                  exportSolveResultToJson(solveResult),
                  'application/json;charset=utf-8',
                )
              }
              className="w-full text-left rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-4 py-3 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:border-blue-500"
            >
              Download Full SolveResult (JSON)
            </button>
            <button
              type="button"
              onClick={() =>
                runDownload(
                  `crisis-manager-step-${snapshot.step}-schedule.csv`,
                  exportScheduleToCsv(world, snapshot),
                  'text/csv;charset=utf-8',
                )
              }
              className="w-full text-left rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-4 py-3 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:border-blue-500"
            >
              Download Step {snapshot.step} Schedule (CSV)
            </button>
            <button
              type="button"
              onClick={() =>
                runDownload(
                  `crisis-manager-step-${snapshot.step}-changelog.csv`,
                  exportChangeLogToCsv(snapshot),
                  'text/csv;charset=utf-8',
                )
              }
              className="w-full text-left rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-4 py-3 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:border-blue-500"
            >
              Download Step {snapshot.step} Change Log (CSV)
            </button>
            <button
              type="button"
              onClick={() =>
                runDownload(
                  'crisis-manager-scenario.json',
                  `${JSON.stringify(scenario, null, 2)}\n`,
                  'application/json;charset=utf-8',
                )
              }
              className="w-full text-left rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-4 py-3 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:border-blue-500"
            >
              Download Active Scenario Input (JSON)
            </button>
            {exportedNote ? (
              <p className="text-xs text-emerald-800 dark:text-emerald-300 font-medium pt-1">
                {exportedNote}
              </p>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
