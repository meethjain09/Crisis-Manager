import { useEffect, useState, type FormEvent } from 'react';
import type { Scenario, Update } from '../../engine';
import { useModalFocusTrap } from '../../lib/useModalFocusTrap';
import {
  buildDisruptionUpdate,
  getLatestUpdateClockSlot,
  type DisruptionFormType,
} from './buildDisruptionUpdate';
import { NlCrisisParserBox } from './NlCrisisParserBox';

interface AddDisruptionModalProps {
  open: boolean;
  scenario: Scenario;
  appendAfterStep?: number;
  onAddUpdate: (update: Update) => void;
  onAddUpdates?: (updates: Update[]) => void;
  onRemoveUpdate: (updateId: string) => void;
  onResetUpdates: () => void;
  onClose: () => void;
}

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100';

export function AddDisruptionModal({
  open,
  scenario,
  appendAfterStep = scenario.updates.length,
  onAddUpdate,
  onAddUpdates,
  onRemoveUpdate,
  onResetUpdates,
  onClose,
}: AddDisruptionModalProps) {
  const firstEvent = scenario.events.at(0);
  const firstSpeakerEvent = scenario.events.find((e) => e.speakerId !== undefined) ?? firstEvent;
  const firstVenue = scenario.venues.at(0);
  const firstVol = scenario.volunteers.at(0);

  const latestClockSlot = getLatestUpdateClockSlot(scenario);
  const [type, setType] = useState<DisruptionFormType>('SPONSOR_WITHDRAW');
  const [atSlotId, setAtSlotId] = useState<string>(
    latestClockSlot?.id ?? scenario.slots.at(0)?.id ?? '',
  );
  const [selectedVenues, setSelectedVenues] = useState<string[]>(firstVenue ? [firstVenue.id] : []);
  const [sponsorMode, setSponsorMode] = useState<'percent' | 'amount'>('percent');
  const [sponsorValue, setSponsorValue] = useState<string>('15');
  const [sponsorName, setSponsorName] = useState<string>('');
  const [budgetMode, setBudgetMode] = useState<'newBudget' | 'delta'>('delta');
  const [budgetValue, setBudgetValue] = useState<string>('50000');
  const [speakerEventId, setSpeakerEventId] = useState<string>(firstSpeakerEvent?.id ?? '');
  const [selectedVols, setSelectedVols] = useState<string[]>(firstVol ? [firstVol.id] : []);
  const [targetEventId, setTargetEventId] = useState<string>(firstEvent?.id ?? '');
  const [newAttendance, setNewAttendance] = useState<string>(String(firstEvent?.expectedAttendance ?? 100));
  const [description, setDescription] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const dialogRef = useModalFocusTrap(open, onClose);

  useEffect(() => {
    if (!open || !latestClockSlot) return;
    const currentIdx = atSlotId === '' ? -1 : (scenario.slots.find((s) => s.id === atSlotId)?.index ?? -1);
    if (currentIdx < latestClockSlot.index) setAtSlotId(latestClockSlot.id);
  }, [open, latestClockSlot, atSlotId, scenario.slots]);

  if (!open) return null;

  const toggleItem = (list: string[], id: string, limit?: number): string[] => {
    if (list.includes(id)) return list.filter((x) => x !== id);
    if (limit !== undefined && list.length >= limit) return list;
    return [...list, id];
  };

  const handleSubmit = (event: FormEvent): void => {
    event.preventDefault();
    setErrorMsg(null);
    const result = buildDisruptionUpdate(scenario, {
      type,
      atSlotId,
      selectedVenues,
      sponsorMode,
      sponsorValue,
      sponsorName,
      budgetMode,
      budgetValue,
      speakerEventId,
      selectedVols,
      targetEventId,
      newAttendance,
      description,
    });
    if (result.error || !result.update) {
      setErrorMsg(result.error ?? 'Invalid disruption input.');
      return;
    }
    onAddUpdate(result.update);
    setDescription('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-disruption-modal-title"
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
          <h2 id="add-disruption-modal-title" className="text-lg font-bold text-slate-900 dark:text-slate-50">
            Inject Live Disruption
          </h2>
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1 text-xs font-medium text-slate-800 dark:text-slate-200">
            Close
          </button>
        </div>

        <p className="cm-muted mt-3 text-sm">Adds after step {appendAfterStep} · Earliest clock {latestClockSlot?.id ?? 'Pre-fest'}</p>
        <NlCrisisParserBox
          scenario={scenario}
          onApplyUpdates={(updates) => {
            if (onAddUpdates) onAddUpdates(updates);
            else {
              for (const u of updates) onAddUpdate(u);
            }
            onClose();
          }}
        />

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="disruption-type" className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">Disruption Type</label>
              <select id="disruption-type" value={type} onChange={(e) => setType(e.target.value as DisruptionFormType)} className={INPUT_CLASS}>
                <option value="VENUE_CLOSE">VENUE_CLOSE</option>
                <option value="SPONSOR_WITHDRAW">SPONSOR_WITHDRAW</option>
                <option value="BUDGET_CHANGE">BUDGET_CHANGE</option>
                <option value="SPEAKER_CANCEL">SPEAKER_CANCEL</option>
                <option value="VOLUNTEER_UNAVAILABLE">VOLUNTEER_UNAVAILABLE</option>
                <option value="ATTENDANCE_CHANGE">ATTENDANCE_CHANGE</option>
                <option value="EVENT_CANCEL">EVENT_CANCEL</option>
              </select>
            </div>
            <div>
              <label htmlFor="disruption-slot" className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">Effective Clock Slot</label>
              <select id="disruption-slot" value={atSlotId} onChange={(e) => setAtSlotId(e.target.value)} className={INPUT_CLASS}>
                <option value="" disabled={latestClockSlot !== undefined}>
                  Pre-Festival (null){latestClockSlot !== undefined ? ' (before current clock)' : ''}
                </option>
                {scenario.slots.map((slot) => {
                  const isPast = latestClockSlot !== undefined && slot.index < latestClockSlot.index;
                  return (
                    <option key={slot.id} value={slot.id} disabled={isPast}>
                      {slot.id} · Day {slot.day} {slot.start}–{slot.end}{isPast ? ' (before current clock)' : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {type === 'VENUE_CLOSE' ? (
            <fieldset className="space-y-1">
              <legend className="text-xs font-semibold text-slate-800 dark:text-slate-200">Select Venue(s) to Close</legend>
              <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 p-2">
                {scenario.venues.map((venue) => (
                  <label key={venue.id} htmlFor={`close-${venue.id}`} className="flex items-center gap-2 text-xs text-slate-800 dark:text-slate-200">
                    <input id={`close-${venue.id}`} type="checkbox" checked={selectedVenues.includes(venue.id)} onChange={() => setSelectedVenues((prev) => toggleItem(prev, venue.id))} />
                    <span>{venue.id} ({venue.capacity})</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}

          {type === 'SPONSOR_WITHDRAW' ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label htmlFor="sponsor-mode" className="block text-xs font-semibold mb-1">Mode</label>
                <select id="sponsor-mode" value={sponsorMode} onChange={(e) => setSponsorMode(e.target.value === 'amount' ? 'amount' : 'percent')} className={INPUT_CLASS}>
                  <option value="percent">Percent %</option>
                  <option value="amount">Fixed INR</option>
                </select>
              </div>
              <div>
                <label htmlFor="sponsor-value" className="block text-xs font-semibold mb-1">{sponsorMode === 'percent' ? 'Percent (1–100)' : 'Amount (INR)'}</label>
                <input id="sponsor-value" type="number" min="1" max={sponsorMode === 'percent' ? '100' : undefined} value={sponsorValue} onChange={(e) => setSponsorValue(e.target.value)} className={INPUT_CLASS} />
              </div>
              <div>
                <label htmlFor="sponsor-name" className="block text-xs font-semibold mb-1">Sponsor Name (optional)</label>
                <input id="sponsor-name" type="text" value={sponsorName} onChange={(e) => setSponsorName(e.target.value)} className={INPUT_CLASS} />
              </div>
            </div>
          ) : null}

          {type === 'BUDGET_CHANGE' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label htmlFor="budget-mode" className="block text-xs font-semibold mb-1">Mode</label>
                <select id="budget-mode" value={budgetMode} onChange={(e) => setBudgetMode(e.target.value === 'newBudget' ? 'newBudget' : 'delta')} className={INPUT_CLASS}>
                  <option value="delta">Signed Delta INR</option>
                  <option value="newBudget">New Budget INR</option>
                </select>
              </div>
              <div>
                <label htmlFor="budget-value" className="block text-xs font-semibold mb-1">Value (INR)</label>
                <input id="budget-value" type="number" value={budgetValue} onChange={(e) => setBudgetValue(e.target.value)} className={INPUT_CLASS} />
              </div>
            </div>
          ) : null}

          {type === 'SPEAKER_CANCEL' ? (
            <div>
              <label htmlFor="speaker-event" className="block text-xs font-semibold mb-1">Event / Speaker</label>
              <select id="speaker-event" value={speakerEventId} onChange={(e) => setSpeakerEventId(e.target.value)} className={INPUT_CLASS}>
                {scenario.events.map((ev) => (
                  <option key={ev.id} value={ev.id}>{ev.id} · {ev.name}{ev.speakerId ? ` (${ev.speakerId})` : ''}</option>
                ))}
              </select>
            </div>
          ) : null}

          {type === 'VOLUNTEER_UNAVAILABLE' ? (
            <fieldset className="space-y-1">
              <legend className="text-xs font-semibold">Select Volunteer(s)</legend>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1 max-h-32 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 p-2">
                {scenario.volunteers.map((vol) => (
                  <label key={vol.id} htmlFor={`vol-${vol.id}`} className="flex items-center gap-1.5 text-xs">
                    <input id={`vol-${vol.id}`} type="checkbox" checked={selectedVols.includes(vol.id)} onChange={() => setSelectedVols((prev) => toggleItem(prev, vol.id))} />
                    <span className="font-mono">{vol.id}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}

          {type === 'ATTENDANCE_CHANGE' || type === 'EVENT_CANCEL' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label htmlFor="target-event" className="block text-xs font-semibold mb-1">Event</label>
                <select id="target-event" value={targetEventId} onChange={(e) => setTargetEventId(e.target.value)} className={INPUT_CLASS}>
                  {scenario.events.map((ev) => <option key={ev.id} value={ev.id}>{ev.id} · {ev.name}</option>)}
                </select>
              </div>
              {type === 'ATTENDANCE_CHANGE' ? (
                <div>
                  <label htmlFor="new-attendance" className="block text-xs font-semibold mb-1">New Attendance</label>
                  <input id="new-attendance" type="number" min="0" value={newAttendance} onChange={(e) => setNewAttendance(e.target.value)} className={INPUT_CLASS} />
                </div>
              ) : null}
            </div>
          ) : null}

          <div>
            <label htmlFor="disruption-description" className="block text-xs font-semibold mb-1">Description (optional)</label>
            <input id="disruption-description" type="text" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short plain-English note" className={INPUT_CLASS} />
          </div>

          {errorMsg ? <div role="alert" className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 p-2.5 text-xs text-rose-900 dark:text-rose-200">{errorMsg}</div> : null}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200">Cancel</button>
            <button type="submit" className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700">Apply Disruption</button>
          </div>
        </form>

        <div className="mt-5 border-t border-slate-200 dark:border-slate-800 pt-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">Active Updates ({scenario.updates.length})</h3>
            <button type="button" disabled={scenario.updates.length === 0} onClick={() => {
              if (window.confirm(`Clear every disruption from "${scenario.name}"?`)) onResetUpdates();
            }} className="text-xs font-medium text-rose-700 dark:text-rose-400 disabled:opacity-40 hover:underline">Clear updates</button>
          </div>
          {scenario.updates.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">No updates queued — showing Step 0 baseline.</p>
          ) : (
            <ul className="mt-2 space-y-1.5 max-h-40 overflow-y-auto">
              {scenario.updates.map((upd) => (
                <li key={upd.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-xs">
                  <span className="truncate text-slate-800 dark:text-slate-200">
                    <span className="font-mono font-semibold">{upd.id}</span> · {upd.type} ({upd.atSlotId ?? 'pre-fest'})
                  </span>
                  <button type="button" onClick={() => onRemoveUpdate(upd.id)} className="rounded border border-rose-300 dark:border-rose-800 px-2 py-0.5 text-[11px] font-medium text-rose-800 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50">Remove</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
