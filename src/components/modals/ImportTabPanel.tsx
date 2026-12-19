import type { ChangeEvent } from 'react';
import { generateSampleScenarioCsvTemplate, type CsvImportDefaults } from '../../engine';
import { downloadTextFile } from '../../lib/csv';

interface ImportTabPanelProps {
  pastedText: string;
  onChangeText: (value: string) => void;
  onFileChange: (event: ChangeEvent<HTMLInputElement>) => Promise<void>;
  onLoadPasted: () => void;
  csvDefaults: CsvImportDefaults;
  onChangeCsvDefaults: (next: CsvImportDefaults) => void;
  errorMsg: string | null;
  warnings: readonly string[];
}

const DEFAULT_INPUT_CLASS =
  'w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs text-slate-900 dark:text-slate-100';

function parseMinInt(raw: string, min: number, fallback: number): number {
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? Math.max(min, parsed) : fallback;
}

export function ImportTabPanel({
  pastedText,
  onChangeText,
  onFileChange,
  onLoadPasted,
  csvDefaults,
  onChangeCsvDefaults,
  errorMsg,
  warnings,
}: ImportTabPanelProps) {
  const handleDownloadTemplate = (): void => {
    downloadTextFile(
      'crisis-manager-template.csv',
      `${generateSampleScenarioCsvTemplate()}\n`,
      'text/csv;charset=utf-8',
    );
  };

  return (
    <div className="mt-4 space-y-4">
      <div>
        <label
          htmlFor="scenario-file-input"
          className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1"
        >
          Upload Scenario File (.json or .csv, max 1 MB)
        </label>
        <input
          id="scenario-file-input"
          type="file"
          accept=".json,.csv,.txt,application/json,text/csv,text/plain"
          onChange={(e) => {
            void onFileChange(e);
          }}
          className="block w-full text-xs text-slate-700 dark:text-slate-300 file:mr-3 file:rounded-lg file:border file:border-slate-300 dark:file:border-slate-700 file:bg-slate-100 dark:file:bg-slate-800 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-900 dark:file:text-slate-100"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleDownloadTemplate}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700"
        >
          Download CSV Input Template
        </button>
        <button
          type="button"
          onClick={() => onChangeText(generateSampleScenarioCsvTemplate())}
          className="rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-3 py-1.5 text-xs font-semibold text-blue-900 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/50"
        >
          Load Sample CSV Into Editor
        </button>
      </div>

      <details className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-2.5 text-xs">
        <summary className="cursor-pointer font-semibold text-slate-800 dark:text-slate-200">
          CSV Fallback Defaults (used if CSV omits budget/costs)
        </summary>
        <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="csv-default-budget" className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-0.5">
              Budget (INR)
            </label>
            <input
              id="csv-default-budget"
              type="number"
              min={0}
              value={csvDefaults.budget}
              onChange={(e) => onChangeCsvDefaults({ ...csvDefaults, budget: parseMinInt(e.target.value, 0, csvDefaults.budget) })}
              className={DEFAULT_INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor="csv-default-vol-cost" className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-0.5">
              Volunteer Cost/Slot
            </label>
            <input
              id="csv-default-vol-cost"
              type="number"
              min={0}
              value={csvDefaults.volunteerCostPerSlot}
              onChange={(e) => onChangeCsvDefaults({ ...csvDefaults, volunteerCostPerSlot: parseMinInt(e.target.value, 0, csvDefaults.volunteerCostPerSlot) })}
              className={DEFAULT_INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor="csv-default-overhead" className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-0.5">
              Fixed Overhead
            </label>
            <input
              id="csv-default-overhead"
              type="number"
              min={0}
              value={csvDefaults.fixedOverhead}
              onChange={(e) => onChangeCsvDefaults({ ...csvDefaults, fixedOverhead: parseMinInt(e.target.value, 0, csvDefaults.fixedOverhead) })}
              className={DEFAULT_INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor="csv-default-capacity" className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-0.5">
              Default Room Capacity
            </label>
            <input
              id="csv-default-capacity"
              type="number"
              min={1}
              value={csvDefaults.defaultVenueCapacity}
              onChange={(e) => onChangeCsvDefaults({ ...csvDefaults, defaultVenueCapacity: parseMinInt(e.target.value, 1, csvDefaults.defaultVenueCapacity) })}
              className={DEFAULT_INPUT_CLASS}
            />
          </div>
        </div>
      </details>

      <div>
        <label
          htmlFor="scenario-json-input"
          className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1"
        >
          Or Paste Scenario JSON or CSV
        </label>
        <textarea
          id="scenario-json-input"
          rows={7}
          value={pastedText}
          onChange={(e) => onChangeText(e.target.value)}
          placeholder='{"name":"My Fest","budget":"5 lakh",...} OR record_type,id,name,...'
          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 font-mono text-xs text-slate-900 dark:text-slate-100"
        />
        <button
          type="button"
          onClick={onLoadPasted}
          className="mt-2 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
        >
          Load Pasted JSON / CSV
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
  );
}
