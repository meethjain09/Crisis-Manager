import { useEffect, useMemo, useState } from 'react';
import type { ChangeLogEntry, Placement, Snapshot } from '../../engine';
import { formatProviderLabel, requestCrisisBriefing, type AiProviderUsed } from '../../lib/apiClient';
import { formatInr, getActionBadgeClass } from '../../lib/format';

interface AuditSidebarProps {
  snapshots: readonly Snapshot[];
  activeSnapshot: Snapshot;
  selectedEventId: string | null;
  historyRequestNonce?: number;
  onSelectEvent: (eventId: string) => void;
  onClearFilter?: () => void;
}

function formatPlacement(placement: Placement | null): string {
  if (!placement) return 'Cancelled';
  const slots = placement.slotIds;
  const staff = placement.volunteerIds;
  return `${slots?.length ? slots.join(', ') : placement.slotId ?? '—'} / ${placement.venueId ?? '—'} · Staff ${staff.length ? staff.join(', ') : 'none'}`;
}

function formatStatus(status: string | null | undefined): string {
  return status ? status.split('_').join(' ') : '—';
}

function formatTransition(step: number, entry: ChangeLogEntry): string {
  if (entry.from === null && entry.to !== null) {
    return `${step === 0 ? 'Initial placement' : 'New event'} → ${formatPlacement(entry.to)}`;
  }
  if (entry.from === null && entry.to === null) {
    return 'Initial check → Cancelled';
  }
  return `${formatPlacement(entry.from)} → ${formatPlacement(entry.to)}`;
}

export function AuditSidebar({
  snapshots,
  activeSnapshot,
  selectedEventId,
  historyRequestNonce = 0,
  onSelectEvent,
  onClearFilter,
}: AuditSidebarProps) {
  const [scope, setScope] = useState<'step' | 'all'>('step');
  const [filterSelectedOnly, setFilterSelectedOnly] = useState(false);
  const [briefing, setBriefing] = useState<{ step: number; provider: AiProviderUsed; text: string } | null>(null);
  const [briefingLoading, setBriefingLoading] = useState(false);

  useEffect(() => {
    if (historyRequestNonce > 0 && selectedEventId !== null) {
      setScope('all');
      setFilterSelectedOnly(true);
    }
  }, [historyRequestNonce, selectedEventId]);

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
    const base = scope === 'step'
      ? activeSnapshot.changeLog.map((entry) => ({ step: activeSnapshot.step, entry }))
      : allLogs;
    if (filterSelectedOnly && selectedEventId !== null) {
      return base.filter(({ entry }) => entry.eventId === selectedEventId);
    }
    return base;
  }, [scope, activeSnapshot, allLogs, filterSelectedOnly, selectedEventId]);

  return (
    <section
      aria-label="Audit and change log"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs"
    >
      <div data-motion-value="audit-summary" className="p-5 border-b border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              Change Log
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              {activeSnapshot.updateSummary}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={scope === 'step'}
              onClick={() => setScope('step')}
              className={
                scope === 'step'
                  ? 'rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 px-3 py-1.5 text-xs font-semibold'
                  : 'rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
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
                  ? 'rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 px-3 py-1.5 text-xs font-semibold'
                  : 'rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }
            >
              All Steps ({allLogs.length})
            </button>
            <button
              type="button"
              disabled={briefingLoading}
              onClick={() => {
                void handleBriefing();
              }}
              className="rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-3 py-1.5 text-xs font-semibold text-blue-900 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/50 disabled:opacity-50"
            >
              {briefingLoading ? 'Summarizing...' : 'Briefing'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
          <span>
            Budget: {formatInr(activeSnapshot.impact.budgetBefore)} →{' '}
            <strong className="text-slate-900 dark:text-slate-100">
              {formatInr(activeSnapshot.impact.budgetAfter)}
            </strong>
          </span>
          <span>Overhead: {formatInr(activeSnapshot.fixedOverhead)}</span>
          <span>Overhead change: {(activeSnapshot.impact.overheadDelta ?? 0) >= 0 ? '+' : '−'}{formatInr(Math.abs(activeSnapshot.impact.overheadDelta ?? 0))}</span>
          <span>Locked Spend: {formatInr(activeSnapshot.lockedSpend)}</span>
          <span>Scenario {activeSnapshot.scenarioRevision ?? '—'} · Rules {activeSnapshot.rulesVersion ?? '—'}</span>
        </div>

        {briefing && briefing.step === activeSnapshot.step ? (
          <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/40 p-3.5 text-xs text-slate-900 dark:text-slate-100 space-y-1">
            <div className="text-[11px] font-semibold text-blue-900 dark:text-blue-300">
              {formatProviderLabel(briefing.provider)}
            </div>
            <p className="leading-relaxed">{briefing.text}</p>
          </div>
        ) : null}
      </div>

      <div className="p-5 space-y-3">
        {filterSelectedOnly && selectedEventId !== null ? (
          <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/40 px-3 py-2 text-xs text-blue-950 dark:text-blue-200 flex flex-wrap items-center justify-between gap-2">
            <span>
              Showing full history for <strong className="font-mono">{selectedEventId}</strong> ({visibleEntries.length} step entr{visibleEntries.length === 1 ? 'y' : 'ies'})
            </span>
            <button
              type="button"
              onClick={() => {
                setFilterSelectedOnly(false);
                if (onClearFilter) onClearFilter();
              }}
              className="rounded border border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-900 px-2.5 py-0.5 font-semibold hover:bg-blue-100 dark:hover:bg-blue-900/50"
            >
              Show all events
            </button>
          </div>
        ) : null}
        {visibleEntries.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-400 py-8 text-center">
            {filterSelectedOnly && selectedEventId ? 'No matching event changes.' :
              activeSnapshot.impact.noEffect ? 'No event or financial changes at this step.' :
                'Only the finances changed. Event assignments stayed the same.'}
          </p>
        ) : (
          visibleEntries.map(({ step, entry }, idx) => {
            const highlighted = selectedEventId === entry.eventId;
            return (
              <div
                key={`${step}-${entry.eventId}-${idx}`}
                data-audit-entry=""
                className={`rounded-xl border p-4 text-xs transition-colors space-y-1.5 ${
                  highlighted
                    ? 'border-blue-500 ring-2 ring-blue-500/30 bg-blue-50/50 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectEvent(entry.eventId)}
                      className="font-mono font-bold text-xs text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      {entry.eventId}
                    </button>
                    <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
                      {formatTransition(step, entry)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {scope === 'all' ? (
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Step {step}
                      </span>
                    ) : null}
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {entry.reasonCode}
                    </span>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase ${getActionBadgeClass(entry.action)}`}
                    >
                      {entry.action.split('_').join(' ')}
                    </span>
                  </div>
                </div>
                <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
                  {entry.reason}
                </p>
                {entry.cause ? <p className="text-[11px] text-slate-600 dark:text-slate-400">Cause: {entry.cause}</p> : null}
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                  <span>Status: {formatStatus(entry.statusBefore)} → {formatStatus(entry.statusAfter)}</span>
                  {entry.costBefore !== undefined || entry.costAfter !== undefined ? <span>Cost: {formatInr(entry.costBefore ?? 0)} → {formatInr(entry.costAfter ?? 0)} ({(entry.costDelta ?? 0) >= 0 ? '+' : '−'}{formatInr(Math.abs(entry.costDelta ?? 0))})</span> : null}
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
