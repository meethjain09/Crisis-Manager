import { DEFAULT_SLOT_END, DEFAULT_SLOT_START, sanitizeText, type Scenario, type Slot, type Update } from '../../engine';

interface GlobalsAndSlotsEditorProps {
  scenario: Scenario;
  onChange: (next: Scenario) => void;
}

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100';
const CELL_INPUT_CLASS =
  'rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs text-slate-900 dark:text-slate-100';

function clampInt(raw: string, min: number, fallback: number): number {
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? Math.max(min, parsed) : fallback;
}

function scrubSlotFromUpdate(update: Update, removedId: string): Update {
  const atSlotId = update.atSlotId === removedId ? null : update.atSlotId;
  if (update.type === 'VENUE_CLOSE' || update.type === 'VOLUNTEER_UNAVAILABLE' || update.type === 'SPEAKER_CANCEL') {
    const nextSlotIds = update.slotIds?.filter((id) => id !== removedId);
    return {
      ...update,
      atSlotId,
      slotIds: nextSlotIds && nextSlotIds.length > 0 ? nextSlotIds : undefined,
    };
  }
  return { ...update, atSlotId };
}

function nextSlotId(slots: readonly Slot[]): string {
  const existing = new Set(slots.map((s) => s.id));
  let num = slots.length + 1;
  while (existing.has(`S${num}`)) num++;
  return `S${num}`;
}

export function GlobalsAndSlotsEditor({ scenario, onChange }: GlobalsAndSlotsEditorProps) {
  const updateField = (patch: Partial<Scenario>): void => {
    onChange({ ...scenario, ...patch });
  };

  const handleSlotChange = (slotId: string, patch: Partial<Slot>): void => {
    onChange({
      ...scenario,
      slots: scenario.slots.map((s) => (s.id === slotId ? { ...s, ...patch } : s)),
    });
  };

  const handleAddSlot = (): void => {
    const last = scenario.slots.at(-1);
    const day = last?.day ?? 1;
    const id = nextSlotId(scenario.slots);
    const newSlot: Slot = {
      id,
      index: scenario.slots.length,
      day,
      start: DEFAULT_SLOT_START,
      end: DEFAULT_SLOT_END,
      label: `Day ${day} ${id}`,
    };
    onChange({ ...scenario, slots: [...scenario.slots, newSlot] });
  };

  const handleRemoveSlot = (removedId: string): void => {
    if (scenario.slots.length <= 1) return;
    const slots = scenario.slots
      .filter((s) => s.id !== removedId)
      .map((s, idx) => ({ ...s, index: idx }));
    const venues = scenario.venues.map((v) => ({
      ...v,
      closedSlotIds: v.closedSlotIds.filter((id) => id !== removedId),
    }));
    const volunteers = scenario.volunteers.map((vol) => ({
      ...vol,
      availableSlotIds: vol.availableSlotIds.filter((id) => id !== removedId),
    }));
    const events = scenario.events.map((ev) => ({
      ...ev,
      scheduledSlotId: ev.scheduledSlotId === removedId ? undefined : ev.scheduledSlotId,
      allowedSlotIds: ev.allowedSlotIds?.filter((id) => id !== removedId),
    }));
    const updates = scenario.updates.map((u) => scrubSlotFromUpdate(u, removedId));
    onChange({ ...scenario, slots, venues, volunteers, events, updates });
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2">
          <label htmlFor="edit-scenario-name" className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
            Festival Name
          </label>
          <input
            id="edit-scenario-name"
            type="text"
            value={scenario.name}
            onChange={(e) => updateField({ name: sanitizeText(e.target.value, 160) || 'Festival' })}
            className={INPUT_CLASS}
          />
        </div>

        <div>
          <label htmlFor="edit-total-attendees" className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
            Total Attendees
          </label>
          <input
            id="edit-total-attendees"
            type="number"
            min={0}
            value={scenario.totalAttendees ?? 0}
            onChange={(e) => updateField({ totalAttendees: clampInt(e.target.value, 0, scenario.totalAttendees ?? 0) })}
            className={INPUT_CLASS}
          />
        </div>

        <div>
          <label htmlFor="edit-budget" className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
            Available Budget (INR)
          </label>
          <input
            id="edit-budget"
            type="number"
            min={0}
            value={scenario.budget}
            onChange={(e) => updateField({ budget: clampInt(e.target.value, 0, scenario.budget) })}
            className={INPUT_CLASS}
          />
        </div>

        <div>
          <label htmlFor="edit-vol-cost" className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
            Volunteer Cost / Slot (INR)
          </label>
          <input
            id="edit-vol-cost"
            type="number"
            min={0}
            value={scenario.operatingCosts.volunteerCostPerSlot}
            onChange={(e) =>
              updateField({
                operatingCosts: {
                  ...scenario.operatingCosts,
                  volunteerCostPerSlot: clampInt(e.target.value, 0, scenario.operatingCosts.volunteerCostPerSlot),
                },
              })
            }
            className={INPUT_CLASS}
          />
        </div>

        <div>
          <label htmlFor="edit-fixed-overhead" className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
            Fixed Overhead (INR)
          </label>
          <input
            id="edit-fixed-overhead"
            type="number"
            min={0}
            value={scenario.operatingCosts.fixedOverhead}
            onChange={(e) =>
              updateField({
                operatingCosts: {
                  ...scenario.operatingCosts,
                  fixedOverhead: clampInt(e.target.value, 0, scenario.operatingCosts.fixedOverhead),
                },
              })
            }
            className={INPUT_CLASS}
          />
        </div>
      </div>

      <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
        <div className="flex items-center justify-between gap-2 mb-2">
          <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
            Time Slots ({scenario.slots.length})
          </h3>
          <button
            type="button"
            onClick={handleAddSlot}
            className="rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
          >
            + Add Slot
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-2 py-1.5 font-semibold">ID</th>
                <th className="px-2 py-1.5 font-semibold">Day</th>
                <th className="px-2 py-1.5 font-semibold">Start</th>
                <th className="px-2 py-1.5 font-semibold">End</th>
                <th className="px-2 py-1.5 font-semibold">Label</th>
                <th className="px-2 py-1.5 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {scenario.slots.map((slot) => (
                <tr key={slot.id}>
                  <td data-field="ID" className="px-2 py-1.5 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">{slot.id}</td>
                  <td data-field="Day" className="px-2 py-1.5">
                    <input
                      type="number"
                      min={1}
                      aria-label={`Slot ${slot.id} day`}
                      value={slot.day}
                      onChange={(e) => handleSlotChange(slot.id, { day: clampInt(e.target.value, 1, slot.day) })}
                      className={`${CELL_INPUT_CLASS} w-14`}
                    />
                  </td>
                  <td data-field="Start" className="px-2 py-1.5">
                    <input
                      type="text"
                      aria-label={`Slot ${slot.id} start time`}
                      value={slot.start}
                      onChange={(e) => handleSlotChange(slot.id, { start: sanitizeText(e.target.value, 10) })}
                      className={`${CELL_INPUT_CLASS} w-16 font-mono`}
                    />
                  </td>
                  <td data-field="End" className="px-2 py-1.5">
                    <input
                      type="text"
                      aria-label={`Slot ${slot.id} end time`}
                      value={slot.end}
                      onChange={(e) => handleSlotChange(slot.id, { end: sanitizeText(e.target.value, 10) })}
                      className={`${CELL_INPUT_CLASS} w-16 font-mono`}
                    />
                  </td>
                  <td data-field="Label" className="px-2 py-1.5">
                    <input
                      type="text"
                      aria-label={`Slot ${slot.id} label`}
                      value={slot.label ?? ''}
                      onChange={(e) => handleSlotChange(slot.id, { label: sanitizeText(e.target.value, 80) })}
                      className={`${CELL_INPUT_CLASS} w-full min-w-[110px]`}
                    />
                  </td>
                  <td className="px-2 py-1.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      disabled={scenario.slots.length <= 1}
                      onClick={() => handleRemoveSlot(slot.id)}
                      className="rounded border border-rose-300 dark:border-rose-800 px-2 py-0.5 text-[11px] font-medium text-rose-800 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-40"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
