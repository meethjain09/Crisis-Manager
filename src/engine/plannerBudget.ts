import { computeActiveEventCost, computeCancelledEventCost, computeTotalSpend } from './cost.js';
import { compareIds, releaseVolunteers } from './staffing.js';
import type { VolunteerUsage } from './staffing.js';
import type { Assignment, CostBreakdown, EventId, FestEvent, ReasonCode, SlotId, Venue, VenueId } from './types.js';
import type { WorldState } from './worldState.js';

export interface DraftEntry {
  assignment: Assignment;
  reasonCode: ReasonCode;
  reason: string;
}

export function formatInr(amount: number): string {
  const rounded = Math.round(amount);
  const digits = String(Math.abs(rounded));
  const prefix = rounded < 0 ? '-' : '';
  if (digits.length <= 3) return `INR ${prefix}${digits}`;
  const tail = digits.slice(-3);
  let head = digits.slice(0, -3);
  let grouped = tail;
  while (head.length > 2) {
    grouped = `${head.slice(-2)},${grouped}`;
    head = head.slice(0, -2);
  }
  return `INR ${prefix}${head},${grouped}`;
}

export function bookingKey(resourceId: string, slotId: SlotId): string {
  return `${resourceId}::${slotId}`;
}

export function bookResource(map: Map<string, EventId>, resourceId: string, slotIds: readonly SlotId[], eventId: EventId): void {
  for (const sId of slotIds) map.set(bookingKey(resourceId, sId), eventId);
}

export function releaseResource(map: Map<string, EventId>, resourceId: string, slotIds: readonly SlotId[]): void {
  for (const sId of slotIds) map.delete(bookingKey(resourceId, sId));
}

export function isResourceFree(
  map: ReadonlyMap<string, EventId>,
  resourceId: string,
  slotIds: readonly SlotId[],
  slotOverlaps?: ReadonlyMap<SlotId, readonly SlotId[]>,
  ignoreEventId?: EventId,
): boolean {
  for (const sId of slotIds) {
    const checkSlots = slotOverlaps?.get(sId) ?? [sId];
    for (const checkId of checkSlots) {
      const owner = map.get(bookingKey(resourceId, checkId));
      if (owner !== undefined && owner !== ignoreEventId) return false;
    }
  }
  return true;
}

function currentSpend(draftByEvent: ReadonlyMap<EventId, DraftEntry>, world: WorldState): number {
  const assignments: Pick<Assignment, 'cost'>[] = [];
  for (const entry of draftByEvent.values()) assignments.push(entry.assignment);
  return computeTotalSpend(assignments, world.operatingCosts);
}

export function enforceInitialBudget(
  world: WorldState,
  draftByEvent: Map<EventId, DraftEntry>,
  venueBusy: Map<string, EventId>,
  speakerBusy: Map<string, EventId>,
  volUsage: VolunteerUsage,
): void {
  // Pass 3a: same-slot room downsizing before any cancellation.
  while (currentSpend(draftByEvent, world) > world.budget) {
    let bestSwap: {
      entry: DraftEntry;
      event: FestEvent;
      oldVenueId: VenueId;
      newVenue: Venue;
      newCost: CostBreakdown;
      savings: number;
    } | undefined;

    for (const entry of draftByEvent.values()) {
      const { assignment } = entry;
      if (assignment.status === 'cancelled' || assignment.locked || assignment.venueId === null) continue;
      const event = world.events.get(assignment.eventId);
      const currVenue = world.venues.get(assignment.venueId);
      if (!event || !currVenue) continue;

      for (const altVenue of world.venues.values()) {
        if (altVenue.id === currVenue.id || altVenue.capacity < event.expectedAttendance) continue;
        if (altVenue.costPerSlot >= currVenue.costPerSlot) continue;
        if (assignment.slotIds.some((sId) => altVenue.closedSlotIds.includes(sId))) continue;
        if (!isResourceFree(venueBusy, altVenue.id, assignment.slotIds, world.slotOverlaps, assignment.eventId)) continue;
        const newCost = computeActiveEventCost(event, altVenue, assignment.volunteerIds.length, world.operatingCosts);
        const savings = assignment.cost.total - newCost.total;
        if (savings <= 0) continue;
        if (
          bestSwap === undefined ||
          savings > bestSwap.savings ||
          (savings === bestSwap.savings && compareIds(event.id, bestSwap.event.id) < 0)
        ) {
          bestSwap = { entry, event, oldVenueId: currVenue.id, newVenue: altVenue, newCost, savings };
        }
      }
    }
    if (!bestSwap) break;
    releaseResource(venueBusy, bestSwap.oldVenueId, bestSwap.entry.assignment.slotIds);
    bookResource(venueBusy, bestSwap.newVenue.id, bestSwap.entry.assignment.slotIds, bestSwap.event.id);
    bestSwap.entry.assignment.venueId = bestSwap.newVenue.id;
    bestSwap.entry.assignment.cost = bestSwap.newCost;
    bestSwap.entry.reasonCode = 'ROOM_DOWNSIZED_FOR_BUDGET';
    bestSwap.entry.reason = `Downsized room from ${bestSwap.oldVenueId} to ${bestSwap.newVenue.id} saving ${formatInr(bestSwap.savings)}`;
  }

  // Pass 3b: value-per-rupee pruning.
  while (currentSpend(draftByEvent, world) > world.budget) {
    let victim: { entry: DraftEntry; event: FestEvent; ratio: number; savings: number; cancelCost: CostBreakdown } | undefined;
    for (const entry of draftByEvent.values()) {
      const { assignment } = entry;
      if (assignment.status === 'cancelled' || assignment.locked) continue;
      const event = world.events.get(assignment.eventId);
      if (!event) continue;
      const cancelCost = computeCancelledEventCost(event);
      const savings = assignment.cost.total - cancelCost.total;
      if (savings <= 0) continue;
      const ratio = event.priority / savings;
      const worse =
        victim === undefined ||
        ratio < victim.ratio ||
        (ratio === victim.ratio && event.priority < victim.event.priority) ||
        (ratio === victim.ratio && event.priority === victim.event.priority && savings > victim.savings) ||
        (ratio === victim.ratio && event.priority === victim.event.priority && savings === victim.savings && compareIds(event.id, victim.event.id) > 0);
      if (worse) victim = { entry, event, ratio, savings, cancelCost };
    }
    if (!victim) break;
    const { assignment } = victim.entry;
    if (assignment.venueId !== null) releaseResource(venueBusy, assignment.venueId, assignment.slotIds);
    if (victim.event.speakerId !== undefined) releaseResource(speakerBusy, victim.event.speakerId, assignment.slotIds);
    releaseVolunteers(volUsage, assignment.slotIds, assignment.volunteerIds);
    victim.entry.assignment = {
      eventId: victim.event.id,
      slotId: null,
      slotIds: [],
      venueId: null,
      volunteerIds: [],
      status: 'cancelled',
      disposition: 'initial',
      locked: false,
      cost: victim.cancelCost,
    };
    victim.entry.reasonCode = 'OVER_BUDGET';
    victim.entry.reason = `Cancelled priority-${victim.event.priority} event saving ${formatInr(victim.savings)} to stay within ${formatInr(world.budget)} budget`;
  }
}
