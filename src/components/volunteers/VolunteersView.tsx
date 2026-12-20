import { useMemo, useState } from 'react';
import { isSlotBeforeClock, type Snapshot, type WorldState } from '../../engine';

interface VolunteersViewProps {
  world: WorldState;
  snapshot: Snapshot;
}

export function VolunteersView({ world, snapshot }: VolunteersViewProps) {
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const volunteerStats = useMemo(() => {
    const eventsByVol = new Map<string, string[]>();
    const slotsByVol = new Map<string, Set<string>>();

    function record(eventId: string, staff: string[], slots: string[]) {
      if (!slots.length) return;
      for (const id of staff) {
        const events = eventsByVol.get(id) ?? [];
        if (!events.includes(eventId)) events.push(eventId);
        eventsByVol.set(id, events);
        const used = slotsByVol.get(id) ?? new Set<string>();
        for (const slot of slots) used.add(slot);
        slotsByVol.set(id, used);
      }
    }
    for (const a of snapshot.assignments) {
      for (const attempt of a.attempts ?? []) {
        record(a.eventId, attempt.volunteerIds, attempt.worked.map(work => work.slotId));
      }
      if (a.status !== 'cancelled') record(a.eventId, a.volunteerIds, a.slotIds);
    }

    return Array.from(world.volunteers.values()).map((vol) => ({
      vol,
      assignedEvents: eventsByVol.get(vol.id) ?? [],
      assignedSlots: slotsByVol.get(vol.id)?.size ?? 0,
    }));
  }, [snapshot.assignments, world.volunteers]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
          Unassigned Volunteers Summary
        </h2>
        <div data-motion-value="idle" className="mt-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Idle Full-Festival ({snapshot.unassignedVolunteerIds.length})
          </div>
          {snapshot.unassignedVolunteerIds.length === 0 ? (
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Every volunteer has worked or is assigned to an event.
            </p>
          ) : (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {snapshot.unassignedVolunteerIds.map((volId) => {
                const vol = world.volunteers.get(volId);
                return (
                  <span
                    key={volId}
                    className="font-mono text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-0.5 text-slate-800 dark:text-slate-200"
                  >
                    {volId}
                    {vol ? ` · ${vol.name}` : ''}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-3">
          <select className="cm-control" aria-label="Volunteer slot" value={selectedSlotId} onChange={(event) => setSelectedSlotId(event.target.value)}>
            <option value="">All slots</option>
            {world.slots.map((slot) => <option value={slot.id} key={slot.id}>{slot.id} · Day {slot.day} {slot.start}</option>)}
          </select>
        </div>
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {world.slots.filter((slot) => !selectedSlotId || selectedSlotId === slot.id).map((slot) => {
            const isPast = world.clockSlotId !== null &&
              isSlotBeforeClock(world.slotMap, slot.id, world.clockSlotId);
            const idleIds = isPast ? [] :
              (Reflect.get(snapshot.unassignedBySlot, slot.id) as string[] | undefined) ?? [];
            const onShiftVols = volunteerStats.filter(({ vol }) =>
              vol.availableSlotIds.includes(slot.id),
            );
            const atCapCount = onShiftVols.filter(
              ({ vol, assignedSlots }) =>
                !idleIds.includes(vol.id) &&
                vol.maxSlots !== undefined &&
                assignedSlots >= vol.maxSlots &&
                !snapshot.assignments.some(
                  (a) => a.status !== 'cancelled' && a.slotIds.includes(slot.id) && a.volunteerIds.includes(vol.id),
                ),
            ).length;
            const availableTotal = onShiftVols.length;
            const pct = availableTotal > 0 ? Math.round((idleIds.length / availableTotal) * 100) : 0;

            return (
              <div
                key={slot.id}
                data-motion-value={`slot:${slot.id}`}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-1 font-semibold text-slate-800 dark:text-slate-200">
                  <span className="font-mono">{slot.id}{isPast ? ' · past' : ''}</span>
                  <span>
                    {isPast ? 'Past slot' : `${idleIds.length} free for future slot / ${availableTotal} on-shift${atCapCount > 0 ? ` (${atCapCount} at shift cap)` : ''}`}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label={`Idle volunteers in ${slot.id}`}
                  aria-valuemin={0}
                  aria-valuemax={availableTotal}
                  aria-valuenow={idleIds.length}
                  className="mt-1 h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
                >
                  <div
                    className="h-full bg-blue-600 dark:bg-blue-500"
                    style={{ transform: `scaleX(${pct / 100})` }}
                  />
                </div>
                <div className="mt-1.5 font-mono text-[10px] text-slate-600 dark:text-slate-400 break-words">
                  {idleIds.length === 0 ? 'All available staff assigned' : idleIds.join(', ')}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
            Volunteer Roster &amp; Shift Utilization ({volunteerStats.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-3 py-2 font-semibold whitespace-nowrap">ID</th>
                <th className="px-3 py-2 font-semibold">Name</th>
                <th className="px-3 py-2 font-semibold whitespace-nowrap">Shift Slots</th>
                <th className="px-3 py-2 font-semibold">Assigned Events</th>
                <th className="px-3 py-2 font-semibold whitespace-nowrap text-right">Utilization</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {volunteerStats.map(({ vol, assignedEvents, assignedSlots }) => {
                const cap = vol.maxSlots ?? vol.availableSlotIds.length;
                return (
                  <tr key={vol.id} data-motion-row={vol.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-2 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {vol.id}
                    </td>
                    <td className="px-3 py-2 text-slate-800 dark:text-slate-200">{vol.name}</td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {vol.availableSlotIds.length} slots
                    </td>
                    <td className="px-3 py-2">
                      {assignedEvents.length === 0 ? (
                        <span className="text-slate-500 dark:text-slate-400">Idle</span>
                      ) : (
                        <span className="font-mono text-[11px] text-slate-800 dark:text-slate-200">
                          {assignedEvents.join(', ')}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {assignedSlots} / {cap}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
