import { useMemo, useState } from 'react';
import type { Assignment, Snapshot, WorldState } from '../../engine';
import { formatInr, formatSlotShort, getDispositionLabel, getStatusMeta } from '../../lib/format';

type ScheduleFilter = 'all' | 'changed' | 'active' | 'completed' | 'cancelled';

interface ScheduleTableProps {
  world: WorldState;
  snapshot: Snapshot;
  prevSnapshot: Snapshot | null;
  selectedEventId: string | null;
  onSelectEvent: (eventId: string) => void;
}

const FILTER_OPTIONS: ReadonlyArray<{ id: ScheduleFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'changed', label: 'Changed This Step' },
  { id: 'active', label: 'Active' },
  { id: 'completed', label: 'Completed' },
  { id: 'cancelled', label: 'Cancelled' },
];

export function ScheduleTable({
  world,
  snapshot,
  prevSnapshot,
  selectedEventId,
  onSelectEvent,
}: ScheduleTableProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ScheduleFilter>('all');

  const changedIds = useMemo(
    () => new Set(snapshot.changeLog.map((c) => c.eventId)),
    [snapshot.changeLog],
  );
  const prevByEvent = useMemo(() => {
    const map = new Map<string, Assignment>();
    if (prevSnapshot) {
      for (const a of prevSnapshot.assignments) {
        map.set(a.eventId, a);
      }
    }
    return map;
  }, [prevSnapshot]);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return snapshot.assignments.filter((assignment) => {
      const event = world.events.get(assignment.eventId);
      if (!event) return false;
      if (filter === 'changed' && !changedIds.has(assignment.eventId)) return false;
      if (filter === 'active' && assignment.status === 'cancelled') return false;
      if (filter === 'completed' && assignment.status !== 'completed') return false;
      if (filter === 'cancelled' && assignment.status !== 'cancelled') return false;
      if (!needle) return true;
      const venue = assignment.venueId ? world.venues.get(assignment.venueId) : undefined;
      return (
        event.id.toLowerCase().includes(needle) ||
        event.name.toLowerCase().includes(needle) ||
        event.category.toLowerCase().includes(needle) ||
        (venue?.id.toLowerCase().includes(needle) ?? false) ||
        (venue?.name.toLowerCase().includes(needle) ?? false) ||
        (assignment.slotId?.toLowerCase().includes(needle) ?? false)
      );
    });
  }, [snapshot.assignments, world.events, world.venues, filter, changedIds, query]);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 min-w-[200px] max-w-sm">
          <label htmlFor="event-search" className="sr-only">
            Search events, rooms, or slots
          </label>
          <input
            id="event-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search event, room, category, or slot..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_OPTIONS.map((opt) => {
            const pressed = filter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={pressed}
                onClick={() => setFilter(opt.id)}
                className={
                  pressed
                    ? 'rounded-full bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 px-2.5 py-1 text-xs font-semibold'
                    : 'rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                }
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Event ID</th>
              <th className="px-3 py-2.5 font-semibold">Event &amp; Priority</th>
              <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Slot(s)</th>
              <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Room</th>
              <th className="px-3 py-2.5 font-semibold">Staffing</th>
              <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Status</th>
              <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Cost</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-600 dark:text-slate-400">
                  No events match the current filter.
                </td>
              </tr>
            ) : (
              rows.map((a) => {
                const event = world.events.get(a.eventId);
                if (!event) return null;
                const venue = a.venueId ? world.venues.get(a.venueId) : undefined;
                const startSlot = a.slotId ? world.slotMap.get(a.slotId) : undefined;
                const prev = prevByEvent.get(a.eventId);
                const slotMoved = prev !== undefined && prev.slotId !== a.slotId && prev.slotId !== null && a.slotId !== null;
                const venueMoved = prev !== undefined && prev.venueId !== a.venueId && prev.venueId !== null && a.venueId !== null;
                const statusMeta = getStatusMeta(a.status, a.locked);
                const dispLabel = getDispositionLabel(a.disposition);
                const isSelected = selectedEventId === a.eventId;

                return (
                  <tr
                    key={a.eventId}
                    className={
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/40'
                        : a.status === 'cancelled'
                          ? 'bg-rose-50/30 dark:bg-rose-950/20'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }
                  >
                    <td className="px-3 py-2.5 align-top whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectEvent(a.eventId)}
                        className="font-mono font-semibold text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-slate-900 dark:text-slate-100 hover:border-blue-500 hover:text-blue-700 dark:hover:text-blue-300"
                        aria-label={`Highlight ${a.eventId} in audit log`}
                      >
                        {a.eventId}
                      </button>
                    </td>
                    <td className="px-3 py-2.5 align-top min-w-[180px]">
                      <div className="font-semibold text-slate-900 dark:text-slate-50">{event.name}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                        <span className="capitalize">{event.category}</span>
                        <span>·</span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">P{event.priority}</span>
                        <span>·</span>
                        <span>{event.expectedAttendance} seats</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 align-top whitespace-nowrap">
                      {a.slotId ? (
                        <div>
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {a.slotIds.join(', ')}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-400">
                            {formatSlotShort(startSlot)}
                          </div>
                          {slotMoved ? (
                            <div className="mt-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                              {prev.slotId} → {a.slotId}
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 align-top whitespace-nowrap">
                      {venue ? (
                        <div>
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {venue.id} · {venue.name}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-400">
                            {event.expectedAttendance} / {venue.capacity} seats
                          </div>
                          {venueMoved ? (
                            <div className="mt-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                              {prev.venueId} → {a.venueId}
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 align-top min-w-[130px]">
                      {a.status === 'cancelled' ? (
                        <span className="text-slate-500 dark:text-slate-400">0 / {event.minVolunteers}</span>
                      ) : (
                        <div>
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {a.volunteerIds.length} / {event.minVolunteers}
                          </div>
                          <div className="mt-0.5 flex flex-wrap gap-1">
                            {a.volunteerIds.map((vid) => (
                              <span
                                key={vid}
                                className="font-mono text-[10px] rounded bg-slate-100 dark:bg-slate-800 px-1 py-0.5 text-slate-700 dark:text-slate-300"
                              >
                                {vid}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 align-top whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1">
                        <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusMeta.badgeClass}`}>
                          {a.locked ? (
                            <svg aria-hidden="true" className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                              <rect x="3" y="11" width="18" height="11" rx="2" />
                              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                            </svg>
                          ) : null}
                          {statusMeta.label}
                        </span>
                        {dispLabel ? (
                          <span className="text-[10px] font-semibold text-slate-700 dark:text-slate-300">
                            {dispLabel}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 align-top text-right whitespace-nowrap">
                      <div className="font-mono font-semibold text-slate-900 dark:text-slate-50">
                        {formatInr(a.cost.total)}
                      </div>
                      {a.status === 'cancelled' ? (
                        <div className="text-[10px] text-slate-600 dark:text-slate-400">
                          {a.cost.sunk > 0 ? `Sunk ${formatInr(a.cost.sunk)}` : '₹0'}
                        </div>
                      ) : (
                        <div className="text-[10px] text-slate-600 dark:text-slate-400">
                          {formatInr(a.cost.base)} + {formatInr(a.cost.venue)} + {formatInr(a.cost.staff)}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
