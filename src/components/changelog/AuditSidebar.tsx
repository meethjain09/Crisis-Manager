import { useMemo, useState } from 'react';
import type { ChangeLogEntry, Placement, Snapshot } from '../../engine';
import { requestCrisisBriefing, type AiProviderUsed } from '../../lib/apiClient';
import { formatInr, getActionBadgeClass } from '../../lib/format';

interface AuditSidebarProps {
  snapshots: readonly Snapshot[];
  activeSnapshot: Snapshot;
  selectedEventId: string | null;
  onSelectEvent: (eventId: string) => void;
}

function formatPlacement(placement: Placement | null): string {
  if (!placement) return 'Cancelled';
  return `${placement.slotId ?? '—'} / ${placement.venueId ?? '—'}`;
}

export function AuditSidebar({
  snapshots,
  activeSnapshot,
  selectedEventId,
  onSelectEvent,
}: AuditSidebarProps) {
  const [scope, setScope] = useState<'step' | 'all'>('step');
  const [briefing, setBriefing] = useState<{ step: number; provider: AiProviderUsed; text: string } | null>(null);
  const [briefingLoading, setBriefingLoading] = useState(false);

  const handleBriefing = async (): Promise<void> => {
    setBriefingLoading(true);
    const res = await requestCrisisBriefing(activeSnapshot);
    setBriefing({ step: activeSnapshot.step, provider: res.provider, text: res.summary });
    setBriefingLoading(false);
  };

  const allLogs = useMemo(
    () =>
      snapshots
        .slice(0, activeSnapshot.step + 1)
        .flatMap((snap) => snap.changeLog.map((entry) => ({ step: snap.step, entry }))),
    [snapshots, activeSnapshot.step],
  );

  const visibleEntries: ReadonlyArray<{ step: number; entry: ChangeLogEntry }> = useMemo(() => {
    if (scope === 'step') {
      return activeSnapshot.changeLog.map((entry) => ({ step: activeSnapshot.step, entry }));
    }
    return allLogs;
  }, [scope, activeSnapshot, allLogs]);

  return (
    <aside
      aria-label="Audit and change log"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col max-h-[760px]"
    >
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">Audit Rail</h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-pressed={scope === 'step'}
              onClick={() => setScope('step')}
              className={
                scope === 'step'
                  ? 'rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 px-2 py-1 text-[11px] font-semibold'
                  : 'rounded-md border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200'
              }
            >
              This Step ({activeSnapshot.changeLog.length})
            </button>
            <button
              type="button"
              aria-pressed={scope === 'all'}
              onClick={() => setScope('all')}
              className={
                scope === 'all'
                  ? 'rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 px-2 py-1 text-[11px] font-semibold'
                  : 'rounded-md border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200'
              }
            >
              All Steps ({allLogs.length})
            </button>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-2.5 text-xs space-y-1">
          <div className="flex items-start justify-between gap-2">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {activeSnapshot.updateSummary}
            </div>
            <button
              type="button"
              disabled={briefingLoading}
              onClick={() => {
                void handleBriefing();
              }}
              className="shrink-0 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              {briefingLoading ? '...' : 'Briefing'}
            </button>
          </div>
          <div className="text-[11px] text-slate-700 dark:text-slate-300">
            Budget: {formatInr(activeSnapshot.impact.budgetBefore)} →{' '}
            <span className="font-semibold">{formatInr(activeSnapshot.impact.budgetAfter)}</span>
          </div>
          <div className="text-[11px] text-slate-600 dark:text-slate-400">
            Overhead: {formatInr(activeSnapshot.fixedOverhead)} · Locked Spend:{' '}
            {formatInr(activeSnapshot.lockedSpend)}
          </div>
          {briefing && briefing.step === activeSnapshot.step ? (
            <div className="mt-1.5 rounded-md border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/40 p-2 text-[11px] text-slate-900 dark:text-slate-100">
              <div className="mb-0.5 text-[10px] font-semibold text-blue-900 dark:text-blue-300">
                {briefing.provider === 'gemini'
                  ? 'Gemini'
                  : briefing.provider === 'nvidia-nim'
                    ? 'NVIDIA NIM'
                    : 'Deterministic'}
              </div>
              <p className="leading-snug">{briefing.text}</p>
            </div>
          ) : null}
        </div>
      </div>

      <div className="p-3 overflow-y-auto space-y-2 flex-1">
        {visibleEntries.length === 0 ? (
          <p className="text-xs text-slate-600 dark:text-slate-400 py-4 text-center">
            No schedule changes were required on this step.
          </p>
        ) : (
          visibleEntries.map(({ step, entry }, idx) => {
            const highlighted = selectedEventId === entry.eventId;
            return (
              <div
                key={`${step}-${entry.eventId}-${idx}`}
                className={`rounded-lg border p-2.5 text-xs transition-colors ${
                  highlighted
                    ? 'border-blue-500 ring-2 ring-blue-500/40 bg-blue-50/50 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSelectEvent(entry.eventId)}
                    className="font-mono font-bold text-[11px] text-blue-700 dark:text-blue-400 hover:underline"
                  >
                    {entry.eventId}
                  </button>
                  <div className="flex items-center gap-1.5">
                    {scope === 'all' ? (
                      <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        S{step}
                      </span>
                    ) : null}
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${getActionBadgeClass(entry.action)}`}
                    >
                      {entry.action.split('_').join(' ')}
                    </span>
                  </div>
                </div>

                <div className="mt-1 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                  {formatPlacement(entry.from)} → {formatPlacement(entry.to)}
                </div>
                <div className="mt-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  {entry.reasonCode}
                </div>
                <p className="mt-1 text-[11px] text-slate-800 dark:text-slate-200 leading-snug">
                  {entry.reason}
                </p>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
