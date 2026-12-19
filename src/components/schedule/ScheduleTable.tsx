import { Fragment, useMemo, useState } from 'react';
import type { Assignment, ChangeLogEntry, Snapshot, WorldState } from '../../engine';
import { formatInr, formatSlotShort, getStatusMeta } from '../../lib/format';

type ScheduleFilter = 'all' | 'changed' | 'completed' | 'scheduled' | 'cancelled';

interface ScheduleTableProps {
  world: WorldState;
  snapshot: Snapshot;
  prevSnapshot: Snapshot | null;
  selectedEventId: string | null;
  onSelectEvent: (eventId: string) => void;
  onViewHistory?: (eventId: string) => void;
}

const FILTER_OPTIONS: ReadonlyArray<{ id: ScheduleFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'changed', label: 'Changed' },
  { id: 'completed', label: 'Completed' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'cancelled', label: 'Cancelled' },
];

export function ScheduleTable({
  world,
  snapshot,
  prevSnapshot,
  selectedEventId,
  onSelectEvent,
  onViewHistory,
}: ScheduleTableProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ScheduleFilter>('all');
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);

  const changeByEvent = useMemo(() => {
    const map = new Map<string, ChangeLogEntry>();
    for (const c of snapshot.changeLog) map.set(c.eventId, c);
    return map;
  }, [snapshot.changeLog]);

  const prevByEvent = useMemo(() => {
    const map = new Map<string, Assignment>();
    if (prevSnapshot) {
      for (const a of prevSnapshot.assignments) map.set(a.eventId, a);
    }
    return map;
  }, [prevSnapshot]);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return snapshot.assignments.filter((assignment) => {
      const event = world.events.get(assignment.eventId);
      if (!event) return false;
      if (filter === 'changed' && !changeByEvent.has(assignment.eventId)) return false;
      if (filter === 'scheduled' && assignment.status !== 'scheduled' && assignment.status !== 'in_progress') return false;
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
  }, [snapshot.assignments, world.events, world.venues, filter, changeByEvent, query]);

  const toggleExpand = (eventId: string): void => {
    onSelectEvent(eventId);
    setExpandedEventId((curr) => (curr === eventId ? null : eventId));
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex-1 min-w-[200px] max-w-sm">
          <label htmlFor="event-search" className="sr-only">
            Search events, rooms, or slots
          </label>
          <input
            id="event-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search event, room, or slot..."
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
                    ? 'rounded-full bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 px-3 py-1 text-xs font-semibold'
                    : 'rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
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
          <thead className="bg-slate-50/80 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="px-4 py-3 font-semibold">Event</th>
              <th className="px-4 py-3 font-semibold whitespace-nowrap">Slot</th>
              <th className="px-4 py-3 font-semibold whitespace-nowrap">Room</th>
              <th className="px-4 py-3 font-semibold whitespace-nowrap">Staff</th>
              <th className="px-4 py-3 font-semibold whitespace-nowrap">Status</th>
              <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Cost</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-slate-500 dark:text-slate-400">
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
                const changeEntry = changeByEvent.get(a.eventId);
                const isExpanded = expandedEventId === a.eventId;
                const isSelected = selectedEventId === a.eventId;
                const att = a.effectiveAttendance ?? event.expectedAttendance;
                const prio = a.effectivePriority ?? event.priority;

                return (
                  <Fragment key={a.eventId}>
                    <tr
                      className={
                        isExpanded || isSelected
                          ? 'bg-blue-50/60 dark:bg-blue-950/30'
                          : a.status === 'cancelled'
                            ? 'bg-rose-50/25 dark:bg-rose-950/15'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }
                    >
                      <td className="px-4 py-3.5 min-w-[200px]">
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => toggleExpand(a.eventId)}
                          className="text-left group focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded"
                        >
                          <div className="font-semibold text-slate-900 dark:text-slate-50 group-hover:text-blue-700 dark:group-hover:text-blue-400">
                            {event.name}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="font-mono">{a.eventId}</span> · P{prio} · {att} seats
                          </div>
                        </button>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {a.slotId ? (
                          <div className="space-y-0.5">
                            <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                              {a.slotIds.join(', ')}
                            </div>
                            {slotMoved ? (
                              <span className="inline-block rounded bg-amber-100 dark:bg-amber-950/70 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 dark:text-amber-300">
                                {prev.slotId} → {a.slotId}
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {venue ? (
                          <div className="space-y-0.5">
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {venue.id} · {venue.name}
                            </div>
                            {venueMoved ? (
                              <span className="inline-block rounded bg-amber-100 dark:bg-amber-950/70 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 dark:text-amber-300">
                                {prev.venueId} → {a.venueId}
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap font-mono text-slate-800 dark:text-slate-200 tabular-nums">
                        {a.status === 'cancelled' ? `0 / ${event.minVolunteers}` : `${a.volunteerIds.length} / ${event.minVolunteers}`}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusMeta.badgeClass}`}>
                          {a.locked ? (
                            <svg aria-hidden="true" className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                              <rect x="3" y="11" width="18" height="11" rx="2" />
                              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                            </svg>
                          ) : null}
                          {statusMeta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap font-mono font-semibold text-slate-900 dark:text-slate-50 tabular-nums">
                        {formatInr(a.cost.total)}
                      </td>
                    </tr>
                    {isExpanded ? (
                      <tr className="bg-slate-50/90 dark:bg-slate-800/40">
                        <td colSpan={6} className="px-4 py-4">
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                            <div>
                              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Day &amp; Time</div>
                              <div className="mt-0.5 text-slate-900 dark:text-slate-100">{formatSlotShort(startSlot)}</div>
                            </div>
                            <div>
                              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Capacity Utilization</div>
                              <div className="mt-0.5 text-slate-900 dark:text-slate-100">
                                {venue ? `${att} / ${venue.capacity} seats` : 'Unassigned'}
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Assigned Volunteers</div>
                              <div className="mt-0.5 font-mono text-[11px] text-slate-800 dark:text-slate-200 break-words">
                                {a.volunteerIds.length > 0 ? a.volunteerIds.join(', ') : 'None assigned'}
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Cost Breakdown</div>
                              <div className="mt-0.5 font-mono text-[11px] text-slate-800 dark:text-slate-200">
                                Base {formatInr(a.cost.base)} · Venue {formatInr(a.cost.venue)} · Staff {formatInr(a.cost.staff)} · Sunk {formatInr(a.cost.sunk)}
                              </div>
                            </div>
                          </div>
                          {changeEntry || onViewHistory ? (
                            <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs text-slate-700 dark:text-slate-300">
                                {changeEntry ? (
                                  <>
                                    <span className="font-mono font-semibold text-slate-500 dark:text-slate-400 mr-1.5">{changeEntry.reasonCode}:</span>
                                    {changeEntry.reason}
                                  </>
                                ) : (
                                  'No change recorded on this step.'
                                )}
                              </p>
                              {onViewHistory ? (
                                <button
                                  type="button"
                                  onClick={() => onViewHistory(a.eventId)}
                                  className="rounded-lg border border-blue-300 dark:border-blue-800 bg-white dark:bg-slate-900 px-3 py-1 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 whitespace-nowrap"
                                >
                                  View full history
                                </button>
                              ) : null}
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
