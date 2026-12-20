import { useMemo, useState } from 'react';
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
  const [dayChoice, setDayChoice] = useState<number | null>(null);
  const [slotChoice, setSlotChoice] = useState<string | null>(null);
  const clock = world.clockSlotId ? world.slotMap.get(world.clockSlotId) : undefined;
  const days = [...new Set(world.slots.map((slot) => slot.day))];
  const day = dayChoice !== null && days.includes(dayChoice) ? dayChoice : (clock?.day ?? days.at(0));
  const slots = world.slots.filter((slot) => slot.day === day);
  const selectedSlot = slots.find((slot) => slot.id === slotChoice) ?? slots.find((slot) => slot.id === clock?.id) ?? slots.at(0);
  const cellMap = useMemo(() => {
    const map = new Map<string, Assignment[]>();
    for (const a of snapshot.assignments) {
      if (a.status === 'cancelled' || a.venueId === null) continue;
      for (const sId of a.slotIds) {
        const key = `${a.venueId}::${sId}`;
        const list = map.get(key) ?? [];
        list.push(a);
        map.set(key, list);
      }
    }
    return map;
  }, [snapshot.assignments]);

  const venues = useMemo(() => Array.from(world.venues.values()), [world.venues]);

  return (
    <div className="cm-surface cm-venue-grid">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
          Venue grid
        </h2>
        <div className="flex flex-wrap gap-2 min-w-0">
          <select aria-label="Venue day" className="cm-control" value={day} onChange={(event) => {
            setDayChoice(Number(event.target.value)); setSlotChoice(null);
          }}>
            {days.map((item) => <option key={item} value={item}>Day {item}</option>)}
          </select>
          <select aria-label="Venue slot" className="cm-control cm-venue-slot" value={selectedSlot?.id ?? ''} onChange={(event) => setSlotChoice(event.target.value)}>
            {slots.map((slot) => <option value={slot.id} key={slot.id}>{slot.id} · {slot.start}–{slot.end}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-200 dark:bg-emerald-900 border border-emerald-500" aria-hidden="true" />
            Completed
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-sky-200 dark:bg-sky-900 border border-sky-500" aria-hidden="true" />
            Running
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
        <table aria-label="Venue bookings" className="w-full text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70">
              <th className="sticky left-0 z-10 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-left font-semibold text-slate-700 dark:text-slate-200 border-r border-slate-200 dark:border-slate-700 min-w-[170px]">
                Venue
              </th>
              {slots.map((slot) => {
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
              <tr key={venue.id} data-motion-row={venue.id}>
                <th className="sticky left-0 z-10 bg-white dark:bg-slate-900 px-3 py-2 text-left align-top border-r border-slate-200 dark:border-slate-700">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {venue.id} · {venue.name}
                  </div>
                  <div className="text-[11px] font-normal text-slate-600 dark:text-slate-400">
                    {venue.capacity} seats · {formatInr(venue.costPerSlot)}/slot
                  </div>
                </th>
                {slots.map((slot) => {
                  const closed = venue.closedSlotIds.includes(slot.id);
                  const items = cellMap.get(`${venue.id}::${slot.id}`) ?? [];
                  const active = slot.id === selectedSlot?.id;
                  const past = isSlotBeforeClock(world.slotMap, slot.id, world.clockSlotId);

                  if (closed && items.length === 0) {
                    return (
                      <td
                        key={slot.id}
                        data-active-slot={active}
                        className="px-2 py-2 align-middle text-center border-r border-slate-200 dark:border-slate-800 bg-rose-50 dark:bg-rose-950/40"
                      >
                        <span className="text-[10px] font-bold tracking-wide text-rose-800 dark:text-rose-300">
                          CLOSED
                        </span>
                      </td>
                    );
                  }

                  if (items.length > 0) {
                    return (
                      <td key={slot.id} data-active-slot={active} className="p-1.5 align-top border-r border-slate-200 dark:border-slate-800 space-y-1">
                        {items.map((assignment) => {
                          const event = world.events.get(assignment.eventId);
                          if (!event) return null;
                          const isSelected = selectedEventId === assignment.eventId;
                          const cardTone = assignment.status === 'completed'
                            ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-950 dark:text-emerald-100'
                            : assignment.status === 'in_progress'
                              ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/50 text-sky-950 dark:text-sky-100'
                              : assignment.disposition === 'moved' || assignment.disposition === 'reinstated'
                                ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-100'
                                : 'border-blue-400 dark:border-blue-700 bg-blue-50/70 dark:bg-blue-950/40 text-slate-900 dark:text-slate-100';
                          const statusLabel = assignment.status === 'completed' ? 'Completed' : assignment.status === 'in_progress' ? 'Running' : closed ? 'Closed'
                            : assignment.disposition === 'moved' ? 'Moved' : assignment.disposition === 'reinstated' ? 'Reinstated' : 'Scheduled';
                          const att = assignment.effectiveAttendance ?? event.expectedAttendance;
                          const prio = assignment.effectivePriority ?? event.priority;
                          return (
                            <button
                              key={assignment.eventId}
                              type="button"
                              onClick={() => onSelectEvent(assignment.eventId)}
                              className={`w-full text-left rounded-lg border-l-4 border px-2 py-1.5 ${cardTone} ${isSelected ? 'ring-2 ring-blue-500' : ''}`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="font-mono text-[10px] font-bold">{event.id}</span>
                                <span className="text-[10px] font-semibold">P{prio}</span>
                              </div>
                              <div className="text-[11px] font-medium leading-tight mt-0.5">{event.name}</div>
                              <div className="mt-1 flex items-center justify-between text-[10px] opacity-90">
                                <span>{att}/{venue.capacity}</span>
                                <span className={`font-semibold ${closed && assignment.status !== 'completed' && assignment.status !== 'in_progress' ? 'text-rose-700 dark:text-rose-300' : ''}`}>
                                  {statusLabel}
                                </span>
                              </div>
                              <div className="mt-1 tabular-nums">{formatInr(assignment.cost.total)}</div>
                              {assignment.volunteerIds.length > 0 ? (
                                <div className="mt-1 font-mono text-[9px] opacity-80">{assignment.volunteerIds.join(', ')}</div>
                              ) : null}
                            </button>
                          );
                        })}
                      </td>
                    );
                  }

                  const overlaps = (world.slotOverlaps.get(slot.id) ?? []).some((overlap) => (cellMap.get(`${venue.id}::${overlap}`)?.length ?? 0) > 0);
                  return (
                    <td
                      key={slot.id}
                      data-active-slot={active}
                      className="px-2 py-2 align-middle text-center border-r border-slate-200 dark:border-slate-800 text-[10px] text-slate-500 dark:text-slate-500"
                    >
                      {past ? 'Past slot' : overlaps ? 'Overlapping booking' : 'No booking'}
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
