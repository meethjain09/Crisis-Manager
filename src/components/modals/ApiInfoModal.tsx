import { useEffect, useState } from 'react';

interface ApiInfoModalProps {
  open: boolean;
  onClose: () => void;
}

interface HealthResponse {
  ok: boolean;
  status?: string;
  engine?: string;
  aiConfigured?: { gemini: boolean; nvidiaNim: boolean };
  requestId?: string;
}

export function ApiInfoModal({ open, onClose }: ApiInfoModalProps) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [pingLoading, setPingLoading] = useState(false);
  const [pingSummary, setPingSummary] = useState<string | null>(null);
  const [pingError, setPingError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : '<YOUR_DEPLOYED_URL>';
  const inlineBody = '{"name":"Mini Fest","budget":100000,"slots":[{"id":"S1","index":0,"day":1,"start":"09:00","end":"11:00"}],"venues":[{"id":"V1","name":"Main Hall","capacity":220,"costPerSlot":8000,"closedSlotIds":[]}],"events":[{"id":"E1","name":"AI Workshop","category":"workshop","priority":9,"expectedAttendance":200,"durationSlots":1,"minVolunteers":1,"baseCost":15000}],"volunteers":[{"id":"VOL1","name":"Asha","availableSlotIds":["S1"]}],"operatingCosts":{"volunteerCostPerSlot":250,"fixedOverhead":5000},"updates":[]}';
  const curlSnippet = `curl -X POST "${origin}/api/solve" -H "Content-Type: application/json" -d '${inlineBody}'`;

  const handleCopy = async (): Promise<void> => {
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(curlSnippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch (err) {
      setCopyError(err instanceof Error ? err.message : 'Clipboard permission denied.');
    }
  };

  const handlePing = async (): Promise<void> => {
    setPingLoading(true);
    setPingSummary(null);
    setPingError(null);
    try {
      const response = await fetch('/api/health');
      const requestId = response.headers.get('x-request-id') ?? 'none';
      const data = (await response.json()) as HealthResponse;
      const aiText = data.aiConfigured
        ? `gemini=${String(data.aiConfigured.gemini)}, nvidiaNim=${String(data.aiConfigured.nvidiaNim)}`
        : 'unavailable';
      setPingSummary(
        `HTTP ${response.status} · engine=${data.engine ?? 'unknown'} · aiConfigured(${aiText}) · X-Request-Id=${data.requestId ?? requestId}`,
      );
    } catch (err) {
      setPingError(err instanceof Error ? err.message : 'Unable to reach /api/health.');
    } finally {
      setPingLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="api-info-modal-title"
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h2 id="api-info-modal-title" className="text-lg font-bold text-slate-900 dark:text-slate-50">
              API Endpoints
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Same hardened serverless endpoints mounted locally in Vite and on Vercel.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1 text-xs font-medium text-slate-800 dark:text-slate-200"
          >
            Close
          </button>
        </div>

        <div className="mt-4 space-y-2 text-xs">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-2.5 font-mono text-slate-900 dark:text-slate-100">
            GET {origin}/api/health
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-2.5 font-mono text-slate-900 dark:text-slate-100">
            GET {origin}/api/solve
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-2.5 font-mono text-slate-900 dark:text-slate-100">
            POST {origin}/api/solve
          </div>
        </div>

        <div className="mt-4">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">curl Example</span>
            <button
              type="button"
              onClick={() => {
                void handleCopy();
              }}
              className="rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {copied ? 'Copied!' : 'Copy curl'}
            </button>
          </div>
          <pre className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-100 p-3 text-[11px] overflow-x-auto">
            {curlSnippet}
          </pre>
          {copyError ? (
            <p role="alert" className="mt-1 text-xs text-rose-700 dark:text-rose-400">
              {copyError}
            </p>
          ) : null}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={pingLoading}
            onClick={() => {
              void handlePing();
            }}
            className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {pingLoading ? 'Pinging...' : 'Ping /api/health'}
          </button>
        </div>

        {pingSummary ? (
          <div className="mt-3 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-2.5 font-mono text-[11px] text-emerald-950 dark:text-emerald-200 break-all">
            {pingSummary}
          </div>
        ) : null}
        {pingError ? (
          <div role="alert" className="mt-3 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-2.5 text-xs text-rose-900 dark:text-rose-200">
            {pingError}
          </div>
        ) : null}
      </div>
    </div>
  );
}
