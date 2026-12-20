import type { Assignment, ChangeLogEntry, Snapshot, WorldState } from '../../engine';
import { formatInr, formatSignedInr, formatSlotShort, getDispositionLabel, getStatusMeta } from '../../lib/format';
import { Icon } from '../layout/Icon';
import { previousPlacement } from './overviewData';

interface BookingEvidenceProps {
  booking: Assignment | undefined;
  world: WorldState;
  snapshot: Snapshot;
  previous: Snapshot | null;
  snapshots: readonly Snapshot[];
  showUpdate: boolean;
  onFollowUpdate: () => void;
  onHistory: (eventId: string) => void;
}

function relevantChange(snapshots: readonly Snapshot[], step: number, eventId: string): { step: number; entry: ChangeLogEntry } | undefined {
  for (let i = step; i >= 0; i -= 1) {
    const entry = snapshots.at(i)?.changeLog.find((item) => item.eventId === eventId && item.action !== 'locked');
    if (entry) return { step: i, entry };
  }
  return undefined;
}

export function BookingEvidence({ booking, world, snapshot, previous, snapshots, showUpdate, onFollowUpdate, onHistory }: BookingEvidenceProps) {
  const event = booking ? world.events.get(booking.eventId) : undefined;
  if (!booking || !event) return <section className="cm-surface cm-panel cm-evidence" aria-label="Booking evidence">
    <h2>Booking evidence</h2><p className="cm-muted">No booking to show for this selection.</p>
    {showUpdate && <button className="cm-link" type="button" onClick={onFollowUpdate}>Show this update</button>}
  </section>;

  const prior = previous?.assignments.find((item) => item.eventId === event.id);
  const reason = relevantChange(snapshots, snapshot.step, event.id);
  const room = booking.venueId ? world.venues.get(booking.venueId) : undefined;
  const cancelled = booking.status === 'cancelled';
  const earlierBooking = cancelled ? previousPlacement(snapshots, snapshot.step, event.id) : prior;
  const originalRoomId = earlierBooking?.venueId ?? reason?.entry.from?.venueId ?? event.scheduledVenueId;
  const originalRoom = originalRoomId ? world.venues.get(originalRoomId) : undefined;
  const compareRooms = originalRoom && (cancelled || originalRoom.id !== room?.id);
  const previousSlots = earlierBooking?.slotIds.length ? earlierBooking.slotIds : reason?.entry.from?.slotIds ?? [];
  const originalClosed = originalRoom && (previousSlots.length ? previousSlots : [event.scheduledSlotId ?? '']).some((id) => originalRoom.closedSlotIds.includes(id));
  const attendance = booking.effectiveAttendance ?? event.expectedAttendance;
  const slots = booking.slotIds.length ? booking.slotIds : previousSlots;
  const firstSlot = slots.at(0);
  const slot = firstSlot ? world.slotMap.get(firstSlot) : undefined;
  const lastSlotId = slots.at(-1);
  const endSlot = lastSlotId ? world.slotMap.get(lastSlotId) : undefined;
  const comparedCost = prior?.cost.total;
  const delta = comparedCost === undefined ? undefined : booking.cost.total - comparedCost;
  const venues = [...world.venues.values()].sort((a, b) => a.capacity - b.capacity || a.id.localeCompare(b.id));
  const isHistorical = reason && reason.step !== snapshot.step;
  const hasCurrentChange = snapshot.changeLog.some((entry) => entry.eventId === event.id && entry.action !== 'locked');

  return (
    <section className="cm-surface cm-panel cm-evidence" aria-label="Booking evidence">
      <div className="cm-panel-heading">
        <span className="cm-eyebrow">{event.id} · Booking evidence</span>
        <span className={`cm-status ${cancelled ? 'cm-negative' : ''}`}>
          {getDispositionLabel(booking.disposition) ?? getStatusMeta(booking.status, booking.locked).label}
        </span>
      </div>
      <h2>{event.name}</h2>
      {showUpdate && !hasCurrentChange && snapshot.step > 0 && <p className="cm-muted text-xs">This booking had no placement or charge change in this update.</p>}
      {isHistorical && reason.step === 0 && room && <p className="cm-muted text-xs">Already scheduled in {room.name} at baseline.</p>}
      {cancelled && <p className="cm-muted text-sm">{reason?.entry.reason ?? 'No current placement.'}</p>}
      <div className="cm-rooms">
        {compareRooms && <div className="cm-room">
          <span>{cancelled || earlierBooking?.venueId === originalRoom.id ? 'Previous' : 'Requested'}</span>
          <strong>{originalRoom.id} {originalClosed && <small className="cm-negative">Closed</small>}</strong>
          <span>{originalRoom.name}</span>
        </div>}
        {compareRooms && room && <Icon name="next" />}
        {room && <div className="cm-room cm-room-selected">
          <span>{compareRooms ? 'Current room' : 'Assigned room'}</span>
          <strong>{room.id}</strong><span>{room.name}</span>
        </div>}
      </div>
      {slot && <p className="cm-muted text-sm">{cancelled && 'Previous · '}{slots.length > 1
        ? `Day ${slot.day} ${slot.start}–${endSlot?.end ?? slot.end} · Slots ${slots.join(', ')}`
        : formatSlotShort(slot)}</p>}
      {room && <div className="cm-capacity">
        <svg width="46" height="46" viewBox="0 0 46 46" aria-hidden="true">
          <circle cx="23" cy="23" r="18" fill="none" stroke="var(--cm-line)" strokeWidth="5" />
          <circle cx="23" cy="23" r="18" fill="none" stroke={attendance > room.capacity ? 'var(--cm-danger)' : 'var(--cm-teal)'} strokeWidth="5"
            pathLength="100" strokeDasharray={`${Math.min(100, 100 * attendance / room.capacity)} 100`} transform="rotate(-90 23 23)" />
        </svg>
        <div><strong>{attendance} / {room.capacity}</strong><span>seats used</span></div>
        <div><strong>{booking.volunteerIds.length} / {event.minVolunteers}</strong><span>staff / minimum</span></div>
      </div>}
      <div className="cm-booking-cost">
        <span>{cancelled ? 'Retained charge' : 'Event cost'}</span>
        <div>{delta !== undefined && delta !== 0 && comparedCost !== undefined && <span>{formatInr(comparedCost)} → </span>}
          <strong>{formatInr(booking.cost.total)}</strong>
          {delta !== undefined && delta !== 0 && <span className={delta > 0 ? 'cm-warning' : 'cm-positive'}> {formatSignedInr(delta)}</span>}
        </div>
      </div>
      <div className="cm-evidence-actions">
        <details>
          <summary className="cm-link">{cancelled ? 'Cancellation details' : 'Why this room?'}</summary>
          {reason && <p>{reason.step === 0 ? 'Baseline' : `Step ${reason.step}`} · {reason.entry.reason}</p>}
          <p>Crew {booking.volunteerIds.length ? booking.volunteerIds.join(', ') : 'None assigned'}</p>
          <p>Event {formatInr(booking.cost.base)} · Room {formatInr(booking.cost.venue)} · Staff {formatInr(booking.cost.staff)} · Sunk {formatInr(booking.cost.sunk)}</p>
          {booking.incurred !== undefined && <p>Incurred {formatInr(booking.incurred)}</p>}
          {venues.length > 0 && <details>
            <summary className="cm-link">Room capacity comparison</summary>
            <p>{attendance} seats needed. Capacity check only.</p>
            <ul className="cm-room-capacities">
              {venues.map((venue) => {
                const scale = Math.max(1, attendance, venues.at(-1)?.capacity ?? 0);
                const spare = venue.capacity - attendance;
                return <li key={venue.id}>
                  <span>{venue.id} · {venue.name}</span><span>{venue.capacity} seats · {spare < 0 ? `${-spare} seats short` : `${spare} seats spare`}</span>
                  <div className="cm-capacity-bar" aria-hidden="true" style={{ '--capacity': `${100 * venue.capacity / scale}%`, '--demand': `${100 * attendance / scale}%` } as React.CSSProperties} />
                </li>;
              })}
            </ul>
          </details>}
        </details>
        <button className="cm-link" type="button" onClick={() => onHistory(event.id)}>History <Icon name="next" /></button>
      </div>
      {showUpdate && <button className="cm-link" type="button" onClick={onFollowUpdate}>Show this update</button>}
    </section>
  );
}
