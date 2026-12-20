import { sanitizeText, type Scenario, type Update, type Venue } from '../../engine';

interface VenuesEditorProps {
  scenario: Scenario;
  onChange: (next: Scenario) => void;
}

const CELL_INPUT_CLASS =
  'rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs text-slate-900 dark:text-slate-100';

function clampInt(raw: string, min: number, fallback: number): number {
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? Math.max(min, parsed) : fallback;
}

function nextVenueId(venues: readonly Venue[]): string {
  const existing = new Set(venues.map((v) => v.id));
  let num = venues.length + 1;
  while (existing.has(`V${num}`)) num++;
  return `V${num}`;
}

function scrubVenueFromUpdates(updates: readonly Update[], removedId: string): Update[] {
  const out: Update[] = [];
  for (const update of updates) {
    if (update.type === 'VENUE_CLOSE') {
      const nextIds = update.venueIds.filter((id) => id !== removedId);
      if (nextIds.length > 0) out.push({ ...update, venueIds: nextIds });
    } else if (update.type === 'COST_CHANGE' && update.venueId === removedId) {
      continue;
    } else {
      out.push(update);
    }
  }
  return out;
}

export function VenuesEditor({ scenario, onChange }: VenuesEditorProps) {
  const handleAddVenue = (): void => {
    const id = nextVenueId(scenario.venues);
    const newVenue: Venue = {
      id,
      name: `Venue ${id}`,
      capacity: 200,
      costPerSlot: 4000,
      closedSlotIds: [],
    };
    onChange({ ...scenario, venues: [...scenario.venues, newVenue] });
  };

  const handleUpdateVenue = (venueId: string, patch: Partial<Venue>): void => {
    onChange({
      ...scenario,
      venues: scenario.venues.map((v) => (v.id === venueId ? { ...v, ...patch } : v)),
    });
  };

  const handleRemoveVenue = (removedId: string): void => {
    if (scenario.venues.length <= 1) return;
    onChange({
      ...scenario,
      venues: scenario.venues.filter((v) => v.id !== removedId),
      events: scenario.events.map((ev) =>
        ev.scheduledVenueId === removedId ? { ...ev, scheduledVenueId: undefined } : ev,
      ),
      updates: scrubVenueFromUpdates(scenario.updates, removedId),
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
          Venues ({scenario.venues.length})
        </h3>
        <button
          type="button"
          onClick={handleAddVenue}
          className="rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
        >
          + Add Venue
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="px-2 py-1.5 font-semibold">ID</th>
              <th className="px-2 py-1.5 font-semibold">Name</th>
              <th className="px-2 py-1.5 font-semibold">Capacity</th>
              <th className="px-2 py-1.5 font-semibold">Cost / Slot (INR)</th>
              <th className="px-2 py-1.5 font-semibold text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {scenario.venues.map((venue) => (
              <tr key={venue.id}>
                <td data-field="ID" className="px-2 py-1.5 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {venue.id}
                </td>
                <td data-field="Name" className="px-2 py-1.5">
                  <input
                    type="text"
                    aria-label={`Venue ${venue.id} name`}
                    value={venue.name}
                    onChange={(e) =>
                      handleUpdateVenue(venue.id, { name: sanitizeText(e.target.value, 120) || venue.id })
                    }
                    className={`${CELL_INPUT_CLASS} w-full min-w-[140px]`}
                  />
                </td>
                <td data-field="Capacity" className="px-2 py-1.5">
                  <input
                    type="number"
                    min={1}
                    aria-label={`Venue ${venue.id} capacity`}
                    value={venue.capacity}
                    onChange={(e) =>
                      handleUpdateVenue(venue.id, { capacity: clampInt(e.target.value, 1, venue.capacity) })
                    }
                    className={`${CELL_INPUT_CLASS} w-20`}
                  />
                </td>
                <td data-field="Cost per slot (INR)" className="px-2 py-1.5">
                  <input
                    type="number"
                    min={0}
                    aria-label={`Venue ${venue.id} cost per slot`}
                    value={venue.costPerSlot}
                    onChange={(e) =>
                      handleUpdateVenue(venue.id, { costPerSlot: clampInt(e.target.value, 0, venue.costPerSlot) })
                    }
                    className={`${CELL_INPUT_CLASS} w-24`}
                  />
                </td>
                <td className="px-2 py-1.5 text-right whitespace-nowrap">
                  <button
                    type="button"
                    disabled={scenario.venues.length <= 1}
                    onClick={() => handleRemoveVenue(venue.id)}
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
