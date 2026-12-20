import { computeActiveEventCost, computeCancelledEventCost, ZERO_COST } from './cost.js';
import { isSlotBeforeClock, isSlotFinishedAtClock } from './slots.js';
import type { Assignment, CostBreakdown, EventAttempt, FestEvent, Venue } from './types.js';
import type { WorldState } from './worldState.js';

// Append only new work. A changed clock is evaluated against the *previous* rates.
// Copy on write so an interruption can never alter an earlier snapshot.
export function recordWork(before: WorldState, next: WorldState, a: Assignment, cause?: string): void {
  if (!a.venueId || a.status === 'cancelled') return;
  const venue = before.venues.get(a.venueId);
  const event = before.events.get(a.eventId);
  if (!venue || !event) return;
  const history = before.attempts.get(a.eventId) ?? [];
  const last = history.at(-1);
  const ongoing = last && !last.stoppedAt ? last : undefined;
  const started = a.slotIds.filter(id => a.status === 'completed' || isSlotBeforeClock(next.slotMap, id, next.clockSlotId));
  const fresh = started.slice(ongoing?.worked.length ?? 0);
  if (!fresh.length && !cause) return;
  const attempt: EventAttempt = ongoing ? { ...ongoing, worked: [...ongoing.worked] } : {
    number: history.length + 1, venueId: venue.id, volunteerIds: [...a.volunteerIds],
    fixedFee: history.length ? 0 : bookingBase(before, event), worked: [],
  };
  for (const id of fresh) {
    const slot = before.slotMap.get(id);
    if (slot) attempt.worked.push({ slotId: id, end: slot.end, venueRate: venue.costPerSlot, staffRate: before.operatingCosts.volunteerCostPerSlot });
  }
  const clock = next.clockSlotId ? next.slotMap.get(next.clockSlotId) : undefined;
  if (cause && clock) {
    attempt.stoppedAt = clock.id;
    attempt.cause = cause;
    attempt.worked = attempt.worked.map(w => {
      const slot = next.slotMap.get(w.slotId);
      return slot && !isSlotFinishedAtClock(slot, clock) ? { ...w, end: clock.start } : w;
    });
    for (const id of attempt.volunteerIds) {
      const shifts = next.interruptedShifts.get(id) ?? new Map<string, string>();
      for (const w of attempt.worked) shifts.set(w.slotId, clock.id);
      next.interruptedShifts.set(id, shifts);
    }
  }
  next.attempts.set(a.eventId, [...history.slice(0, attempt.number - 1), attempt]);
}

function charges(history: EventAttempt[]): CostBreakdown {
  const cost = { ...ZERO_COST };
  for (const attempt of history) {
    cost.base += attempt.fixedFee;
    for (const w of attempt.worked) {
      cost.venue += w.venueRate;
      cost.staff += w.staffRate * attempt.volunteerIds.length;
    }
  }
  cost.total = cost.base + cost.venue + cost.staff;
  return cost;
}

export function cancelledCost(world: WorldState, event: FestEvent): CostBreakdown {
  const history = world.attempts.get(event.id);
  if (!history) return computeCancelledEventCost(event);
  const cost = charges(history);
  // Preserve the legacy deposit field as a component of the fee, never an extra penalty.
  cost.sunk = Math.min(event.sunkCost ?? 0, cost.base);
  cost.base -= cost.sunk;
  return cost;
}

export function bookingBase(world: WorldState, event: FestEvent): number {
  const history = world.attempts.get(event.id);
  return history ? charges(history).total : Math.max(event.baseCost, world.deposits.get(event.id) ?? 0);
}

export function bookingCost(world: WorldState, event: FestEvent, venue: Venue, staff: number): CostBreakdown {
  const history = world.attempts.get(event.id);
  if (!history) {
    const price = { baseCost: bookingBase(world, event), durationSlots: event.durationSlots };
    return computeActiveEventCost(price, venue, staff, world.operatingCosts);
  }
  const cost = charges(history);
  const last = history.at(-1);
  const pending = event.durationSlots - (last && !last.stoppedAt ? last.worked.length : 0);
  cost.venue += pending * venue.costPerSlot;
  cost.staff += pending * staff * world.operatingCosts.volunteerCostPerSlot;
  cost.total = cost.base + cost.venue + cost.staff;
  return cost;
}

export function historyFields(world: WorldState, a: Assignment): Partial<Assignment> {
  const history = world.attempts.get(a.eventId);
  const event = world.events.get(a.eventId);
  const paid = history ? charges(history).total : world.deposits.get(a.eventId) ?? 0;
  const fields: Partial<Assignment> = { incurred: paid };
  if (history) fields.attempts = history;
  if (a.status === 'cancelled' && event) {
    const blocked = world.cancelledEventIds.has(event.id) || (event.speakerId && world.cancelledSpeakers.has(event.speakerId));
    fields.interrupted = !!history?.at(-1)?.stoppedAt;
    fields.recovery = blocked ? 'blocked' : fields.interrupted ? 'approval' : 'ordinary';
    fields.incurred = cancelledCost(world, event).total;
  }
  return fields;
}

export function attachHistory(world: WorldState, assignments: Assignment[]): void {
  for (const a of assignments) {
    if (!world.step && a.status === 'completed') recordWork(world, world, a);
    const fields = historyFields(world, a);
    if (fields.attempts) fields.attempts = structuredClone(fields.attempts);
    Object.assign(a, fields);
  }
}

export function financialTotals(world: WorldState, assignments: Assignment[], total: number) {
  let incurredSpend = world.operatingCosts.fixedOverhead;
  let committed = incurredSpend;
  for (const a of assignments) {
    const paid = historyFields(world, a).incurred ?? 0;
    incurredSpend += paid;
    committed += a.locked ? a.cost.total : paid;
  }
  return { incurredSpend, bookedSpend: total - incurredSpend, commitmentDeficit: Math.max(0, committed - world.budget) };
}
