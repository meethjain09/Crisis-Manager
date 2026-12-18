import { useMemo } from 'react';
import { isSlotBeforeClock, type Assignment, type Snapshot, type WorldState } from '../../engine';
import { formatInr } from '../../lib/format';

interface VenueSlotGridProps {
  world: WorldState;
  snapshot: Snapshot;
  selectedEventId: string | null;
  onSelectEvent: (eventId: string) => void;
}

export function VenueSlotGrid({
  world,
  snapshot,
  selectedEventId,
  onSelectEvent,
}: VenueSlotGridProps) {
  const cellMap = useMemo(() => {
    const map = new Map<string, Assignment>();
    for (const a of snapshot.assignments) {
      if (a.status === 'cancelled' || a.venueId === null) continue;
      for (const sId of a.slotIds) {
        map.set(`${a.venueId}::${sId}`, a);
      }
    }
    return map;
  }, [snapshot.assignments]);

  const venues = useMemo(() => Array.from(world.venues.values()), [world.venues]);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
          Venue × Slot Matrix
        </h2>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-200 dark:bg-emerald-900 border border-emerald-500" aria-hidden="true" />
            Locked
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-amber-100 dark:bg-amber-950 border border-amber-500" aria-hidden="true" />
            Moved
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-rose-100 dark:bg-rose-950 border border-rose-400" aria-hidden="true" />
            Closed
          </span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse min-w-[780px]">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70">
              <th className="sticky left-0 z-10 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-left font-semibold text-slate-700 dark:text-slate-200 border-r border-slate-200 dark:border-slate-700 min-w-[170px]">
                Venue
              </th>
              {world.slots.map((slot) => {
                const isPast =
                  world.clockSlotId !== null &&
                  isSlotBeforeClock(world.slotMap, slot.id, world.clockSlotId);
                return (
                  <th
                    key={slot.id}
                    className={`px-2 py-2 text-left font-semibold border-r border-slate-200 dark:border-slate-800 min-w-[125px] ${
                      isPast
                        ? 'bg-slate-200/70 dark:bg-slate-900 text-slate-600 dark:text-slate-400'
                        : 'text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <div className="font-mono text-[11px]">{slot.id}</div>
                    <div className="text-[10px] font-normal">
                      D{slot.day} {slot.start}–{slot.end}
                    </div>
                    {isPast ? (
                      <div className="text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                        Past / Locked
                      </div>
                    ) : null}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {venues.map((venue) => (
              <tr key={venue.id}>
                <th className="sticky left-0 z-10 bg-white dark:bg-slate-900 px-3 py-2 text-left align-top border-r border-slate-200 dark:border-slate-700">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {venue.id} · {venue.name}
                  </div>
                  <div className="text-[11px] font-normal text-slate-600 dark:text-slate-400">
                    {venue.capacity} seats · {formatInr(venue.costPerSlot)}/slot
                  </div>
                </th>
                {world.slots.map((slot) => {
                  const closed = venue.closedSlotIds.includes(slot.id);
                  const assignment = cellMap.get(`${venue.id}::${slot.id}`);
                  const event = assignment ? world.events.get(assignment.eventId) : undefined;
                  const isSelected = assignment !== undefined && selectedEventId === assignment.eventId;

                  if (closed && !assignment) {
                    return (
                      <td
                        key={slot.id}
                        className="px-2 py-2 align-middle text-center border-r border-slate-200 dark:border-slate-800 bg-rose-50 dark:bg-rose-950/40"
                      >
                        <span className="text-[10px] font-bold tracking-wide text-rose-800 dark:text-rose-300">
                          CLOSED
                        </span>
                      </td>
                    );
                  }

                  if (assignment && event) {
                    const cardTone = assignment.locked
                      ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-950 dark:text-emerald-100'
                      : assignment.disposition === 'moved' || assignment.disposition === 'reinstated'
                        ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-100'
                        : 'border-blue-400 dark:border-blue-700 bg-blue-50/70 dark:bg-blue-950/40 text-slate-900 dark:text-slate-100';

                    return (
                      <td
                        key={slot.id}
                        className="p-1.5 align-top border-r border-slate-200 dark:border-slate-800"
                      >
                        <button
                          type="button"
                          onClick={() => onSelectEvent(assignment.eventId)}
                          className={`w-full text-left rounded-lg border-l-4 border px-2 py-1.5 transition-shadow ${cardTone} ${
                            isSelected ? 'ring-2 ring-blue-500' : 'hover:shadow-sm'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono text-[10px] font-bold">{event.id}</span>
                            <span className="text-[10px] font-semibold">P{event.priority}</span>
                          </div>
                          <div className="text-[11px] font-medium leading-tight truncate mt-0.5">
                            {event.name}
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[10px] opacity-90">
                            <span>
                              {event.expectedAttendance}/{venue.capacity}
                            </span>
                            {assignment.locked ? (
                              <span className="font-semibold">Locked</span>
                            ) : closed ? (
                              <span className="font-semibold text-rose-700 dark:text-rose-300">Closed</span>
                            ) : null}
                          </div>
                        </button>
                      </td>
                    );
                  }

                  return (
                    <td
                      key={slot.id}
                      className="px-2 py-2 align-middle text-center border-r border-slate-200 dark:border-slate-800 text-[10px] text-slate-500 dark:text-slate-500"
                    >
                      Open
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
