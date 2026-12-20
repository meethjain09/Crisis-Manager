import type { Assignment, ChangeLogEntry, Snapshot, WorldState } from '../../engine';

export function scheduleCounts(snapshot: Snapshot) {
  const counts = { completed: 0, in_progress: 0, scheduled: 0, cancelled: 0 };
  for (const assignment of snapshot.assignments) counts[assignment.status] += 1;
  return { ...counts, total: snapshot.assignments.length, retained: snapshot.assignments.length - counts.cancelled };
}

export function plannedSeats(world: WorldState, snapshot: Snapshot) {
  const bookings = new Map<string, Assignment[]>();
  const totals = new Map<string, number>();
  for (const assignment of snapshot.assignments) {
    if (assignment.status === 'cancelled') continue;
    const seats = assignment.effectiveAttendance ?? world.events.get(assignment.eventId)?.expectedAttendance ?? 0;
    for (const id of assignment.slotIds) {
      const group = bookings.get(id);
      if (group) group.push(assignment);
      else bookings.set(id, [assignment]);
      totals.set(id, (totals.get(id) ?? 0) + seats);
    }
  }
  return { bookings, totals };
}

export function previousPlacement(snapshots: readonly Snapshot[], step: number, eventId: string) {
  for (let i = step - 1; i >= 0; i -= 1) {
    const placement = snapshots.at(i)?.assignments.find((assignment) => assignment.eventId === eventId && assignment.slotId !== null);
    if (placement) return placement;
  }
  return undefined;
}

function changeRank(change: ChangeLogEntry) {
  if (change.action.startsWith('moved_')) return 4;
  if (change.action === 'reinstated' || change.action === 'cancelled') return 3;
  if (change.action === 'locked' || change.reasonCode === 'INITIAL_PLAN') return 0;
  return 2;
}

export function focusBooking(world: WorldState, snapshot: Snapshot) {
  const assignments = new Map(snapshot.assignments.map((a) => [a.eventId, a]));
  const changes = snapshot.changeLog.filter((c) => changeRank(c) > 0);
  changes.sort((a, b) =>
    changeRank(b) - changeRank(a) ||
    (world.events.get(b.eventId)?.priority ?? 0) - (world.events.get(a.eventId)?.priority ?? 0) ||
    a.eventId.localeCompare(b.eventId));
  const changed = changes.find((c) => assignments.has(c.eventId));
  if (changed) return assignments.get(changed.eventId);
  const closureFallback = snapshot.impact.noEffect && snapshot.assignments.find((a) => {
    const event = world.events.get(a.eventId);
    if (!event?.scheduledVenueId || !event.scheduledSlotId || !a.venueId || a.venueId === event.scheduledVenueId) return false;
    return world.venues.get(event.scheduledVenueId)?.closedSlotIds.includes(event.scheduledSlotId) &&
      !world.initialClosures.get(event.scheduledVenueId)?.includes(event.scheduledSlotId);
  });
  return closureFallback || snapshot.assignments.find((a) => a.status === 'scheduled' || a.status === 'in_progress');
}
