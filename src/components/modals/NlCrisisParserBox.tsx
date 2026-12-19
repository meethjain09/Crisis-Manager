import { useMemo, useState } from 'react';
import {
  applyUpdateToWorldState,
  createInitialWorldState,
  type Scenario,
  type Update,
} from '../../engine';
import {
  formatProviderLabel,
  requestParsedDisruptions,
  type AiProviderUsed,
} from '../../lib/apiClient';
import { formatInr } from '../../lib/format';

interface NlCrisisParserBoxProps {
  scenario: Scenario;
  onApplyUpdates: (updates: Update[]) => void;
}

export function NlCrisisParserBox({ scenario, onApplyUpdates }: NlCrisisParserBoxProps) {
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Update[]>([]);
  const [provider, setProvider] = useState<AiProviderUsed | null>(null);
  const v1 = scenario.venues.at(0)?.id;
  const v2 = scenario.venues.at(1)?.id;
  const s1 = scenario.slots.at(0)?.id;
  const placeholderText =
    v1 && v2 && s1
      ? `e.g. Close ${v1} and ${v2} at ${s1} and drop budget by 30%`
      : v1 && s1
        ? `e.g. Close ${v1} at ${s1} and drop budget by 20%`
        : 'e.g. Close a venue at the next slot and drop budget by 20%';

  const previewRows = useMemo(() => {
    if (preview.length === 0) return [];
    let world = scenario.updates.reduce(applyUpdateToWorldState, createInitialWorldState(scenario));
    return preview.map((upd) => {
      const prevBudget = world.budget;
      let nextWorld = world;
      try {
        nextWorld = applyUpdateToWorldState(world, upd);
      } catch {
        return { upd, effClock: upd.atSlotId ?? 'pre-fest', prevBudget, nextBudget: prevBudget };
      }
      world = nextWorld;
      return {
        upd,
        effClock: nextWorld.clockSlotId ?? 'pre-fest',
        prevBudget,
        nextBudget: nextWorld.budget,
      };
    });
  }, [preview, scenario]);

  const handleParse = async (): Promise<void> => {
    const trimmed = text.trim();
    if (!trimmed) {
      setError('Enter a disruption description to parse.');
      return;
    }
    setLoading(true);
    setError(null);
    setPreview([]);
    setProvider(null);
    const res = await requestParsedDisruptions(trimmed, scenario);
    setLoading(false);
    setProvider(res.provider);
    if (!res.ok) {
      const suffix = res.ambiguities && res.ambiguities.length > 0
        ? ' Clarify the sentence or use the structured form below.'
        : '';
      setError(`${res.error ?? 'Could not parse disruption text.'}${suffix}`);
      return;
    }
    setPreview(res.updates);
    if (res.updates.length === 0) {
      setError('No matching venues, budget cuts, speakers, or volunteers found in that sentence.');
    }
  };

  return (
    <div className="mt-4 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/30 p-3.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor="nl-crisis-input" className="text-xs font-semibold text-blue-950 dark:text-blue-200">
          Quick Natural-Language Parse (Optional AI / Offline Parser)
        </label>
        {provider ? (
          <span className="rounded-full border border-blue-300 dark:border-blue-800 bg-white dark:bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-blue-900 dark:text-blue-200">
            {formatProviderLabel(provider)}
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        <input
          id="nl-crisis-input"
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={placeholderText}
          className="flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
        />
        <button
          type="button"
          disabled={loading}
          onClick={() => { void handleParse(); }}
          className="rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
        >
          {loading ? 'Parsing...' : 'Parse Text'}
        </button>
      </div>

      {error ? (
        <p role="alert" className="text-xs text-rose-800 dark:text-rose-300">
          {error}
        </p>
      ) : null}

      {previewRows.length > 0 ? (
        <div className="space-y-2 pt-1">
          <ul className="space-y-1">
            {previewRows.map(({ upd, effClock, prevBudget, nextBudget }) => (
              <li
                key={upd.id}
                className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-mono text-slate-800 dark:text-slate-200"
              >
                {upd.type} · Effective at {effClock}
                {upd.type === 'VENUE_CLOSE' ? ` · venues: ${upd.venueIds.join(', ')}` : ''}
                {upd.type === 'SPEAKER_CANCEL' ? ` · ${upd.speakerId ?? upd.eventId ?? ''}` : ''}
                {upd.type === 'VOLUNTEER_UNAVAILABLE' ? ` · staff: ${upd.volunteerIds.join(', ')}` : ''}
                {upd.type === 'SPONSOR_WITHDRAW' || upd.type === 'BUDGET_CHANGE'
                  ? ` · Budget: ${formatInr(prevBudget)} → ${formatInr(nextBudget)}`
                  : ''}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => {
              onApplyUpdates(preview);
              setPreview([]);
              setText('');
            }}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            Apply Parsed Updates ({preview.length})
          </button>
        </div>
      ) : null}
    </div>
  );
}
