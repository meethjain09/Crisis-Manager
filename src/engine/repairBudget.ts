import { computeActiveEventCost, computeCancelledEventCost } from './cost.js';
import { bookResource, formatInr, isResourceFree, releaseResource } from './plannerBudget.js';
import {
  bookActiveAssignment,
  currentStepSpend,
  listRejectedSmallRoomsNote,
  setCancelledAssignment,
  tryCandidateAt,
  type RepairCandidate,
  type StepContext,
} from './repairState.js';
import { compareIds } from './staffing.js';
import type { Assignment, CostBreakdown, FestEvent, Venue, VenueId } from './types.js';

export function compareEventPriority(a: FestEvent, b: FestEvent): number {
  if (a.priority !== b.priority) return b.priority - a.priority;
  if (a.expectedAttendance !== b.expectedAttendance) return b.expectedAttendance - a.expectedAttendance;
  return compareIds(a.id, b.id);
}

export function enforceStepBudgetAndRecover(ctx: StepContext): void {
  // Phase 2a: same-slot room downsizing.
  while (currentStepSpend(ctx) > ctx.world.budget) {
    let best: {
      assign: Assignment;
      event: FestEvent;
      oldVenueId: VenueId;
      newVenue: Venue;
      newCost: CostBreakdown;
      savings: number;
    } | undefined;

    for (const assign of ctx.assignmentsByEvent.values()) {
      if (assign.status === 'cancelled' || assign.locked || assign.venueId === null) continue;
      const event = ctx.world.events.get(assign.eventId);
      const currVenue = ctx.world.venues.get(assign.venueId);
      if (!event || !currVenue) continue;
      for (const alt of ctx.world.venues.values()) {
        if (alt.id === currVenue.id || alt.capacity < event.expectedAttendance || alt.costPerSlot >= currVenue.costPerSlot) continue;
        if (assign.slotIds.some((sId) => alt.closedSlotIds.includes(sId)) || !isResourceFree(ctx.venueBusy, alt.id, assign.slotIds, ctx.world.slotOverlaps, assign.eventId)) continue;
        const newCost = computeActiveEventCost(event, alt, assign.volunteerIds.length, ctx.world.operatingCosts);
        const savings = assign.cost.total - newCost.total;
        if (savings > 0 && (!best || savings > best.savings || (savings === best.savings && compareIds(event.id, best.event.id) < 0))) {
          best = { assign, event, oldVenueId: currVenue.id, newVenue: alt, newCost, savings };
        }
      }
    }
    if (!best) break;
    releaseResource(ctx.venueBusy, best.oldVenueId, best.assign.slotIds);
    bookResource(ctx.venueBusy, best.newVenue.id, best.assign.slotIds, best.event.id);
    best.assign.venueId = best.newVenue.id;
    best.assign.cost = best.newCost;
    ctx.causalNotes.set(best.event.id, {
      reasonCode: 'ROOM_DOWNSIZED_FOR_BUDGET',
      reason: `Downsized room from ${best.oldVenueId} to ${best.newVenue.id} saving ${formatInr(best.savings)} within ${formatInr(ctx.world.budget)} budget${listRejectedSmallRoomsNote(ctx, best.event, best.assign.slotIds)}`,
    });
  }

  // Phase 2b: value-per-rupee pruning.
  while (currentStepSpend(ctx) > ctx.world.budget) {
    let victim: { event: FestEvent; ratio: number; savings: number } | undefined;
    for (const assign of ctx.assignmentsByEvent.values()) {
      if (assign.status === 'cancelled' || assign.locked) continue;
      const event = ctx.world.events.get(assign.eventId);
      if (!event) continue;
      const savings = assign.cost.total - computeCancelledEventCost(event).total;
      if (savings <= 0) continue;
      const ratio = event.priority / savings;
      const worse =
        !victim ||
        ratio < victim.ratio ||
        (ratio === victim.ratio &&
          (event.priority < victim.event.priority ||
            (event.priority === victim.event.priority &&
              (savings > victim.savings || (savings === victim.savings && compareIds(event.id, victim.event.id) > 0)))));
      if (worse) victim = { event, ratio, savings };
    }
    if (!victim) break;
    setCancelledAssignment(ctx, victim.event, {
      reasonCode: 'OVER_BUDGET',
      reason: `Cancelled priority-${victim.event.priority} event saving ${formatInr(victim.savings)} to stay within ${formatInr(ctx.world.budget)} budget`,
    });
  }

  // Phase 3: opportunity recovery pass (reinstatement).
  const recoverable = ctx.world.eventOrder
    .map((id) => ctx.world.events.get(id))
    .filter((ev): ev is FestEvent => {
      if (!ev || ctx.assignmentsByEvent.get(ev.id)?.status !== 'cancelled') return false;
      if (ctx.hardCancelledIds.has(ev.id) || ctx.world.cancelledEventIds.has(ev.id)) return false;
      return ev.speakerId === undefined || !ctx.world.cancelledSpeakers.has(ev.speakerId);
    })
    .sort(compareEventPriority);

  for (const event of recoverable) {
    const headroom = ctx.world.budget - currentStepSpend(ctx) + computeCancelledEventCost(event).total;
    const options: RepairCandidate[] = [];
    for (const slot of ctx.world.slots) {
      for (const venue of ctx.world.venues.values()) {
        const cand = tryCandidateAt(ctx, event, slot.id, venue.id);
        if (cand && cand.cost.total <= headroom) options.push(cand);
      }
    }
    options.sort(
      (a, b) =>
        a.venue.capacity - b.venue.capacity ||
        a.cost.total - b.cost.total ||
        a.slot.index - b.slot.index ||
        compareIds(a.venue.id, b.venue.id),
    );
    const chosen = options.at(0);
    if (chosen) {
      bookActiveAssignment(ctx, event, chosen, 'scheduled', false, {
        reasonCode: 'FUNDS_OR_ROOM_FREED',
        reason: `Reinstated ${event.id} at ${chosen.slot.id} in ${chosen.venue.id} (${formatInr(chosen.cost.total)}) within revised budget ${formatInr(ctx.world.budget)}`,
      });
    }
  }
}
