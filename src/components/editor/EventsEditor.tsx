import { sanitizeText, type EventCategory, type FestEvent, type Scenario, type Update } from '../../engine';

interface EventsEditorProps {
  scenario: Scenario;
  onChange: (next: Scenario) => void;
}

const CATEGORIES: readonly EventCategory[] = ['keynote', 'workshop', 'competition', 'cultural', 'talk', 'other'];
const CELL_INPUT_CLASS =
  'rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-1 text-xs text-slate-900 dark:text-slate-100';

function clampInt(raw: string, min: number, max: number | null, fallback: number): number {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  const low = Math.max(min, parsed);
  return max !== null ? Math.min(max, low) : low;
}

function nextEventId(events: readonly FestEvent[]): string {
  const existing = new Set(events.map((ev) => ev.id));
  let num = events.length + 1;
  while (existing.has(`E${num}`)) num++;
  return `E${num}`;
}

function scrubEventFromUpdates(updates: readonly Update[], removedId: string): Update[] {
  return updates.filter((u) => {
    if (u.type === 'EVENT_CANCEL' || u.type === 'ATTENDANCE_CHANGE') return u.eventId !== removedId;
    if (u.type === 'COST_CHANGE' && u.eventId === removedId) return false;
    if (u.type === 'SPEAKER_CANCEL' && u.eventId === removedId && !u.speakerId) return false;
    return true;
  });
}

function isEventCategory(value: string): value is EventCategory {
  return CATEGORIES.includes(value as EventCategory);
}

export function EventsEditor({ scenario, onChange }: EventsEditorProps) {
  const slotsByDay = new Map<number, number>();
  for (const s of scenario.slots) slotsByDay.set(s.day, (slotsByDay.get(s.day) ?? 0) + 1);
  const maxDuration = Math.max(1, ...Array.from(slotsByDay.values()));

  const handleAddEvent = (): void => {
    const id = nextEventId(scenario.events);
    const newEvent: FestEvent = {
      id,
      name: `Event ${id}`,
      category: 'workshop',
      priority: 6,
      expectedAttendance: 100,
      durationSlots: 1,
      minVolunteers: 2,
      baseCost: 5000,
      scheduledSlotId: scenario.slots.at(0)?.id,
      scheduledVenueId: scenario.venues.at(0)?.id,
    };
    onChange({ ...scenario, events: [...scenario.events, newEvent] });
  };

  const handleUpdateEvent = (eventId: string, patch: Partial<FestEvent>): void => {
    onChange({
      ...scenario,
      events: scenario.events.map((ev) => (ev.id === eventId ? { ...ev, ...patch } : ev)),
    });
  };

  const handleRemoveEvent = (removedId: string): void => {
    if (scenario.events.length <= 1) return;
    onChange({
      ...scenario,
      events: scenario.events.filter((ev) => ev.id !== removedId),
      updates: scrubEventFromUpdates(scenario.updates, removedId),
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
          Events ({scenario.events.length})
        </h3>
        <button
          type="button"
          onClick={handleAddEvent}
          className="rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
        >
          + Add Event
        </button>
      </div>

      <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
            <tr>
              <th className="px-1.5 py-1.5 font-semibold">ID</th>
              <th className="px-1.5 py-1.5 font-semibold">Name</th>
              <th className="px-1.5 py-1.5 font-semibold">Category</th>
              <th className="px-1.5 py-1.5 font-semibold">Prio</th>
              <th className="px-1.5 py-1.5 font-semibold">Attend</th>
              <th className="px-1.5 py-1.5 font-semibold">Dur</th>
              <th className="px-1.5 py-1.5 font-semibold">Min Staff</th>
              <th className="px-1.5 py-1.5 font-semibold">Base Cost</th>
              <th className="px-1.5 py-1.5 font-semibold">Slot</th>
              <th className="px-1.5 py-1.5 font-semibold">Venue</th>
              <th className="px-1.5 py-1.5 font-semibold text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {scenario.events.map((ev) => (
              <tr key={ev.id}>
                <td data-field="ID" className="px-1.5 py-1.5 whitespace-nowrap">
                  <span className="inline-block rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                    {ev.id}
                  </span>
                </td>
                <td data-field="Name" className="px-1.5 py-1.5">
                  <input
                    type="text"
                    aria-label={`Event ${ev.id} name`}
                    value={ev.name}
                    onChange={(e) => handleUpdateEvent(ev.id, { name: sanitizeText(e.target.value, 140) || ev.id })}
                    className={`${CELL_INPUT_CLASS} w-32`}
                  />
                </td>
                <td data-field="Category" className="px-1.5 py-1.5">
                  <select
                    aria-label={`Event ${ev.id} category`}
                    value={ev.category}
                    onChange={(e) => {
                      if (isEventCategory(e.target.value)) handleUpdateEvent(ev.id, { category: e.target.value });
                    }}
                    className={CELL_INPUT_CLASS}
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </td>
                <td data-field="Priority" className="px-1.5 py-1.5">
                  <input
                    type="number"
                    min={1}
                    max={10}
                    aria-label={`Event ${ev.id} priority`}
                    value={ev.priority}
                    onChange={(e) => handleUpdateEvent(ev.id, { priority: clampInt(e.target.value, 1, 10, ev.priority) })}
                    className={`${CELL_INPUT_CLASS} w-12`}
                  />
                </td>
                <td data-field="Expected attendance" className="px-1.5 py-1.5">
                  <input
                    type="number"
                    min={0}
                    aria-label={`Event ${ev.id} expected attendance`}
                    value={ev.expectedAttendance}
                    onChange={(e) => handleUpdateEvent(ev.id, { expectedAttendance: clampInt(e.target.value, 0, null, ev.expectedAttendance) })}
                    className={`${CELL_INPUT_CLASS} w-16`}
                  />
                </td>
                <td data-field="Duration (slots)" className="px-1.5 py-1.5">
                  <input
                    type="number"
                    min={1}
                    max={maxDuration}
                    aria-label={`Event ${ev.id} duration slots`}
                    value={ev.durationSlots}
                    onChange={(e) => handleUpdateEvent(ev.id, { durationSlots: clampInt(e.target.value, 1, maxDuration, ev.durationSlots) })}
                    className={`${CELL_INPUT_CLASS} w-12`}
                  />
                </td>
                <td data-field="Minimum staff" className="px-1.5 py-1.5">
                  <input
                    type="number"
                    min={0}
                    aria-label={`Event ${ev.id} min volunteers`}
                    value={ev.minVolunteers}
                    onChange={(e) => handleUpdateEvent(ev.id, { minVolunteers: clampInt(e.target.value, 0, null, ev.minVolunteers) })}
                    className={`${CELL_INPUT_CLASS} w-12`}
                  />
                </td>
                <td data-field="Base cost (INR)" className="px-1.5 py-1.5">
                  <input
                    type="number"
                    min={0}
                    aria-label={`Event ${ev.id} base cost`}
                    value={ev.baseCost}
                    onChange={(e) => handleUpdateEvent(ev.id, { baseCost: clampInt(e.target.value, 0, null, ev.baseCost) })}
                    className={`${CELL_INPUT_CLASS} w-20`}
                  />
                </td>
                <td data-field="Preferred slot" className="px-1.5 py-1.5">
                  <select
                    aria-label={`Event ${ev.id} preferred slot`}
                    value={ev.scheduledSlotId ?? ''}
                    onChange={(e) => handleUpdateEvent(ev.id, { scheduledSlotId: e.target.value || undefined })}
                    className={CELL_INPUT_CLASS}
                  >
                    <option value="">Auto</option>
                    {scenario.slots.map((s) => (
                      <option key={s.id} value={s.id}>{s.id}</option>
                    ))}
                  </select>
                </td>
                <td data-field="Preferred venue" className="px-1.5 py-1.5">
                  <select
                    aria-label={`Event ${ev.id} preferred venue`}
                    value={ev.scheduledVenueId ?? ''}
                    onChange={(e) => handleUpdateEvent(ev.id, { scheduledVenueId: e.target.value || undefined })}
                    className={CELL_INPUT_CLASS}
                  >
                    <option value="">Auto</option>
                    {scenario.venues.map((v) => (
                      <option key={v.id} value={v.id}>{v.id}</option>
                    ))}
                  </select>
                </td>
                <td className="px-1.5 py-1.5 text-right whitespace-nowrap">
                  <button
                    type="button"
                    disabled={scenario.events.length <= 1}
                    onClick={() => handleRemoveEvent(ev.id)}
                    className="rounded border border-rose-300 dark:border-rose-800 px-2 py-0.5 text-[11px] font-medium text-rose-800 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-40"
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
