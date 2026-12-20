import { useMemo, useState } from 'react';
import { isSlotBeforeClock, type Snapshot, type WorldState } from '../../engine';
import { formatInr, formatSignedInr, getStatusMeta } from '../../lib/format';
import { BookingEvidence } from './BookingEvidence';
import { focusBooking, plannedSeats, previousPlacement } from './overviewData';
import { SlotPlot } from './SlotPlot';

interface OverviewProps {
  world: WorldState;
  snapshot: Snapshot;
  previous: Snapshot | null;
  snapshots: readonly Snapshot[];
  selectedEventId: string | null;
  onSelectEvent: (eventId: string | null) => void;
  onSchedule: (slotId: string | null) => void;
  onChanges: () => void;
  onHistory: (eventId: string) => void;
}

export function OverviewView({ world, snapshot, previous, snapshots, selectedEventId, onSelectEvent, onSchedule, onChanges, onHistory }: OverviewProps) {
  const [slotOverride, setSlotOverride] = useState<string | null>(null);
  const { bookings, totals } = useMemo(() => plannedSeats(world, snapshot), [world, snapshot]);
  const automatic = useMemo(() => focusBooking(world, snapshot), [world, snapshot]);
  const explicit = snapshot.assignments.find((a) => a.eventId === selectedEventId);
  const override = slotOverride ? world.slotMap.get(slotOverride) : undefined;
  const focus = explicit ?? (override ? bookings.get(override.id)?.at(0) : automatic);
  const linkedSlot = focus?.slotId ?? (focus ? previousPlacement(snapshots, snapshot.step, focus.eventId)?.slotId : undefined);
  const slot = (linkedSlot ? world.slotMap.get(linkedSlot) : undefined) ?? override ?? world.slots.at(0);
  const activeSlot = override ?? slot;
  const inSlot = activeSlot ? bookings.get(activeSlot.id) ?? [] : [];
  const preview = focus && inSlot.includes(focus) ? [focus, ...inSlot.filter((a) => a !== focus)].slice(0, 4) : inSlot.slice(0, 4);
  const futureSlot = activeSlot && !isSlotBeforeClock(world.slotMap, activeSlot.id, world.clockSlotId);

  function pickSlot(slotId: string) {
    setSlotOverride(slotId);
    if (!explicit?.slotIds.includes(slotId)) onSelectEvent(null);
  }

  return (
    <div className="cm-overview">
      <BookingEvidence key={focus?.eventId ?? 'empty'} booking={focus} snapshot={snapshot} world={world} previous={previous} snapshots={snapshots}
        showUpdate={Boolean(explicit || override)} onFollowUpdate={() => { setSlotOverride(null); onSelectEvent(null); }} onHistory={onHistory} />
      <SlotPlot slots={world.slots} day={activeSlot?.day ?? 1} selected={activeSlot} totals={totals} bookingCount={inSlot.length}
        freeVolunteers={futureSlot && activeSlot ? snapshot.unassignedBySlot[activeSlot.id]?.length ?? 0 : undefined}
        onDay={(day) => { const first = world.slots.find((item) => item.day === day); if (first) pickSlot(first.id); }}
        onSlot={pickSlot} onOpenSlot={() => onSchedule(activeSlot?.id ?? null)} />
      <div className="cm-overview-lower">
        <section className="cm-surface cm-panel" aria-label="Schedule preview">
          <header className="cm-panel-heading"><h2>{activeSlot ? `${activeSlot.id} · Schedule` : 'Schedule'}</h2>
            <button className="cm-link" type="button" onClick={() => onSchedule(null)}>View all</button>
          </header>
          {preview.length ? <ul className="cm-preview-list">{preview.map((row) => <li key={row.eventId}>
            <button type="button" aria-pressed={row.eventId === focus?.eventId} onClick={() => { setSlotOverride(null); onSelectEvent(row.eventId); }}>
              <span><strong>{row.eventId}</strong> {world.events.get(row.eventId)?.name}</span>
              <span className="cm-muted">{row.venueId} · {getStatusMeta(row.status, row.locked).label}</span>
              <strong>{formatInr(row.cost.total)}</strong>
            </button>
          </li>)}</ul> : <p className="cm-muted text-sm">No bookings in this slot.</p>}
        </section>
        <Budget snapshot={snapshot} />
        <UpdateImpact snapshot={snapshot} previous={previous} onChanges={onChanges} />
      </div>
    </div>
  );
}

function Budget({ snapshot }: { snapshot: Snapshot }) {
  const { budget, incurredSpend, bookedSpend, totalSpend, remainingFunds } = snapshot;
  return (
    <section className="cm-surface cm-panel" aria-label="Budget">
      <h2>Budget</h2>
      {budget > 0 && remainingFunds >= 0 && <div className="cm-budget-band" aria-hidden="true">
        <span style={{ flexGrow: incurredSpend }} /><span style={{ flexGrow: bookedSpend }} /><span style={{ flexGrow: remainingFunds }} />
      </div>}
      <dl className="cm-ledger">
        <div><dt>Cap</dt><dd>{formatInr(budget)}</dd></div>
        <div><dt>Incurred</dt><dd>{formatInr(incurredSpend)}</dd></div>
        <div><dt>Booked</dt><dd>{formatInr(bookedSpend)}</dd></div>
        <div><dt>Spent</dt><dd>{formatInr(totalSpend)}</dd></div>
        <div className={remainingFunds < 0 ? 'cm-negative' : 'cm-positive'}><dt>{remainingFunds < 0 ? 'Deficit' : 'Left'}</dt><dd>{formatInr(remainingFunds)}</dd></div>
      </dl>
    </section>
  );
}

function UpdateImpact({ snapshot, previous, onChanges }: { snapshot: Snapshot; previous: Snapshot | null; onChanges: () => void }) {
  const { impact } = snapshot;
  const previouslyCompleted = new Set(previous?.assignments.filter((a) => a.status === 'completed').map((a) => a.eventId));
  const newCompleted = snapshot.assignments.filter((a) => a.status === 'completed' && !previouslyCompleted.has(a.eventId)).length;
  return (
    <section className="cm-surface cm-panel" aria-label="This update">
      <header className="cm-panel-heading"><h2>{snapshot.step ? 'This update' : 'Baseline'}</h2>
        {snapshot.updateId && <span className="cm-eyebrow">{snapshot.updateId}</span>}
      </header>
      {snapshot.step === 0 ? <p className="cm-muted text-sm">Initial placements</p> : <>
        {impact.noEffect && <p className="cm-muted text-sm">Schedule and spending unchanged</p>}
        <dl className="cm-ledger">
          <div><dt>Moved</dt><dd>{impact.eventsMoved}</dd></div>
          <div><dt>Newly completed</dt><dd>{newCompleted}</dd></div>
          <div><dt>Newly cancelled</dt><dd>{impact.eventsCancelledNow}</dd></div>
          {impact.eventsReinstated > 0 && <div><dt>Reinstated</dt><dd>{impact.eventsReinstated}</dd></div>}
          {previous && snapshot.budget !== previous.budget && <div><dt>Cap change</dt><dd>{formatSignedInr(snapshot.budget - previous.budget)}</dd></div>}
          {previous && snapshot.fixedOverhead !== previous.fixedOverhead && <div><dt>Overhead change</dt><dd>{formatSignedInr(snapshot.fixedOverhead - previous.fixedOverhead)}</dd></div>}
          {impact.spendDelta !== 0 && <div><dt>Spend change</dt><dd>{formatSignedInr(impact.spendDelta)}</dd></div>}
        </dl>
      </>}
      <button className="cm-link" type="button" onClick={onChanges}>View changes</button>
    </section>
  );
}
