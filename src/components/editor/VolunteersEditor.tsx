import { sanitizeText, type Scenario, type Slot, type Update, type Volunteer } from '../../engine';

interface VolunteersEditorProps {
  scenario: Scenario;
  onChange: (next: Scenario) => void;
}

const CELL_INPUT_CLASS =
  'rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs text-slate-900 dark:text-slate-100';

function getUniqueDays(slots: readonly Slot[]): number[] {
  return Array.from(new Set(slots.map((s) => s.day))).sort((a, b) => a - b);
}

function slotsForPreset(slots: readonly Slot[], preset: string): string[] {
  if (preset.startsWith('day:')) {
    const dayNum = Number.parseInt(preset.slice(4), 10);
    const ids = slots.filter((s) => s.day === dayNum).map((s) => s.id);
    return ids.length > 0 ? ids : slots.map((s) => s.id);
  }
  if (preset === 'first_half') {
    return slots.slice(0, Math.max(1, Math.ceil(slots.length / 2))).map((s) => s.id);
  }
  if (preset === 'second_half') {
    return slots.slice(Math.floor(slots.length / 2)).map((s) => s.id);
  }
  return slots.map((s) => s.id);
}

function sameIdSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((id) => setB.has(id));
}

function detectPreset(slots: readonly Slot[], days: readonly number[], available: readonly string[]): string {
  const candidates = ['all', ...days.map((d) => `day:${d}`), 'first_half', 'second_half'];
  for (const preset of candidates) {
    if (sameIdSet(available, slotsForPreset(slots, preset))) return preset;
  }
  return 'custom';
}

function makeNewVolunteers(scenario: Scenario, count: number): Volunteer[] {
  const existing = new Set(scenario.volunteers.map((v) => v.id));
  const allSlotIds = scenario.slots.map((s) => s.id);
  const added: Volunteer[] = [];
  let num = scenario.volunteers.length + 1;
  while (added.length < count) {
    const id = `VOL${String(num).padStart(2, '0')}`;
    num++;
    if (existing.has(id)) continue;
    existing.add(id);
    added.push({ id, name: `Volunteer ${id.slice(3)}`, availableSlotIds: [...allSlotIds] });
  }
  return added;
}

function scrubVolunteerFromUpdates(updates: readonly Update[], removedId: string): Update[] {
  const out: Update[] = [];
  for (const update of updates) {
    if (update.type === 'VOLUNTEER_UNAVAILABLE') {
      const nextIds = update.volunteerIds.filter((id) => id !== removedId);
      if (nextIds.length > 0) out.push({ ...update, volunteerIds: nextIds });
    } else {
      out.push(update);
    }
  }
  return out;
}

export function VolunteersEditor({ scenario, onChange }: VolunteersEditorProps) {
  const uniqueDays = getUniqueDays(scenario.slots);

  const handleAdd = (count: number): void => {
    onChange({ ...scenario, volunteers: [...scenario.volunteers, ...makeNewVolunteers(scenario, count)] });
  };

  const handleUpdate = (volId: string, patch: Partial<Volunteer>): void => {
    onChange({
      ...scenario,
      volunteers: scenario.volunteers.map((v) => (v.id === volId ? { ...v, ...patch } : v)),
    });
  };

  const handleRemove = (removedId: string): void => {
    onChange({
      ...scenario,
      volunteers: scenario.volunteers.filter((v) => v.id !== removedId),
      updates: scrubVolunteerFromUpdates(scenario.updates, removedId),
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
          Volunteers ({scenario.volunteers.length})
        </h3>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => handleAdd(1)}
            className="rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
          >
            + Add Volunteer
          </button>
          <button
            type="button"
            onClick={() => handleAdd(5)}
            className="rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1 text-xs font-semibold text-blue-900 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/50"
          >
            + Add 5 Volunteers
          </button>
        </div>
      </div>

      <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
            <tr>
              <th className="px-2 py-1.5 font-semibold">ID</th>
              <th className="px-2 py-1.5 font-semibold">Name</th>
              <th className="px-2 py-1.5 font-semibold">Shift Preset</th>
              <th className="px-2 py-1.5 font-semibold">Max Slots</th>
              <th className="px-2 py-1.5 font-semibold text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {scenario.volunteers.map((vol) => {
              const preset = detectPreset(scenario.slots, uniqueDays, vol.availableSlotIds);
              return (
                <tr key={vol.id}>
                  <td data-field="ID" className="px-2 py-1.5 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {vol.id}
                  </td>
                  <td data-field="Name" className="px-2 py-1.5">
                    <input
                      type="text"
                      aria-label={`Volunteer ${vol.id} name`}
                      value={vol.name}
                      onChange={(e) => handleUpdate(vol.id, { name: sanitizeText(e.target.value, 120) || vol.id })}
                      className={`${CELL_INPUT_CLASS} w-full min-w-[130px]`}
                    />
                  </td>
                  <td data-field="Shift preset" className="px-2 py-1.5">
                    <select
                      aria-label={`Volunteer ${vol.id} shift preset`}
                      value={preset}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === 'all' || val === 'first_half' || val === 'second_half' || val.startsWith('day:')) {
                          handleUpdate(vol.id, { availableSlotIds: slotsForPreset(scenario.slots, val) });
                        }
                      }}
                      className={CELL_INPUT_CLASS}
                    >
                      {preset === 'custom' ? <option value="custom">Custom ({vol.availableSlotIds.length})</option> : null}
                      <option value="all">All Slots</option>
                      {uniqueDays.map((dayNum) => (
                        <option key={dayNum} value={`day:${dayNum}`}>Day {dayNum} Only</option>
                      ))}
                      <option value="first_half">First Half</option>
                      <option value="second_half">Second Half</option>
                    </select>
                  </td>
                  <td data-field="Maximum slots" className="px-2 py-1.5">
                    <input
                      type="number"
                      min={0}
                      placeholder="∞"
                      aria-label={`Volunteer ${vol.id} max slots`}
                      value={vol.maxSlots ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        if (raw === '') handleUpdate(vol.id, { maxSlots: undefined });
                        else {
                          const parsed = Number.parseInt(raw, 10);
                          if (Number.isFinite(parsed)) handleUpdate(vol.id, { maxSlots: Math.max(0, parsed) });
                        }
                      }}
                      className={`${CELL_INPUT_CLASS} w-16`}
                    />
                  </td>
                  <td className="px-2 py-1.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleRemove(vol.id)}
                      className="rounded border border-rose-300 dark:border-rose-800 px-2 py-0.5 text-[11px] font-medium text-rose-800 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
