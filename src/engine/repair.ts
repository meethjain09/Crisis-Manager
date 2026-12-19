import { computeActiveEventCost } from './cost.js';
import { bookingKey, formatInr, isResourceFree } from './plannerBudget.js';
import { compareEventPriority, enforceStepBudgetAndRecover } from './repairBudget.js';
import {
  bookActiveAssignment,
  currentStepSpend,
  listRejectedSmallRoomsNote,
  setCancelledAssignment,
  tryCandidateAt,
  unbookAssignment,
  type CausalNote,
  type RepairCandidate,
  type StepContext,
} from './repairState.js';
import { getOccupiedSlots, isSlotBeforeClock } from './slots.js';
import { compareIds } from './staffing.js';
import type { Assignment, FestEvent, ReasonCode, SlotId } from './types.js';

function restoreAssignment(ctx: StepContext, event: FestEvent, prev: Assignment, prevNote: CausalNote | undefined): void {
  const venue = prev.venueId !== null ? ctx.world.venues.get(prev.venueId) : undefined;
  const slot = prev.slotId !== null ? ctx.world.slotMap.get(prev.slotId) : undefined;
  if (venue && slot && prev.status !== 'cancelled') {
    bookActiveAssignment(
      ctx,
      event,
      { slot, slotIds: prev.slotIds, venue, volunteerIds: prev.volunteerIds, cost: prev.cost },
      prev.status,
      prev.locked,
      prevNote,
    );
  }
  if (prevNote === undefined) ctx.causalNotes.delete(event.id);
}

function tryOneHopSwap(
  ctx: StepContext,
  event: FestEvent,
  prefSlotId: SlotId,
  prefVols: readonly string[] | undefined,
  baseCause: CausalNote | undefined,
): boolean {
  const slotIds = getOccupiedSlots(ctx.world.slots, prefSlotId, event.durationSlots);
  if (slotIds === null) return false;
  if (ctx.world.clockSlotId !== null && isSlotBeforeClock(ctx.world.slotMap, prefSlotId, ctx.world.clockSlotId)) {
    return false;
  }

  const targetVenues = Array.from(ctx.world.venues.values())
    .filter((v) => v.capacity >= event.expectedAttendance && slotIds.every((sId) => !v.closedSlotIds.includes(sId)))
    .sort((a, b) => a.capacity - b.capacity || a.costPerSlot - b.costPerSlot || compareIds(a.id, b.id));

  for (const targetVenue of targetVenues) {
    const blockers = new Set<string>();
    for (const sId of slotIds) {
      const checkIds = ctx.world.slotOverlaps.get(sId) ?? [sId];
      for (const checkId of checkIds) {
        const owner = ctx.venueBusy.get(bookingKey(targetVenue.id, checkId));
        if (owner !== undefined) blockers.add(owner);
      }
    }
    if (blockers.size !== 1) continue;
    const occId = Array.from(blockers).at(0);
    if (occId === undefined) continue;
    const occ = ctx.assignmentsByEvent.get(occId);
    const occEvent = ctx.world.events.get(occId);
    if (!occ || !occEvent || occ.locked || occ.status === 'cancelled' || occ.slotId === null) continue;
    const occSlot = ctx.world.slotMap.get(occ.slotId);
    if (!occSlot) continue;

    const altVenues = Array.from(ctx.world.venues.values())
      .filter(
        (v) =>
          v.id !== targetVenue.id &&
          v.capacity >= occEvent.expectedAttendance &&
          occ.slotIds.every((sId) => !v.closedSlotIds.includes(sId)) &&
          isResourceFree(ctx.venueBusy, v.id, occ.slotIds, ctx.world.slotOverlaps),
      )
      .sort((a, b) => a.capacity - b.capacity || a.costPerSlot - b.costPerSlot || compareIds(a.id, b.id));
    if (altVenues.length === 0) continue;

    const prevOccNote = ctx.causalNotes.get(occEvent.id);
    unbookAssignment(ctx, occEvent);
    for (const altVenue of altVenues) {
      const occNewCost = computeActiveEventCost(occEvent, altVenue, occ.volunteerIds.length, ctx.world.operatingCosts);
      const occCand: RepairCandidate = { slot: occSlot, slotIds: occ.slotIds, venue: altVenue, volunteerIds: occ.volunteerIds, cost: occNewCost };
      bookActiveAssignment(ctx, occEvent, occCand, 'scheduled', false);
      const placed = tryCandidateAt(ctx, event, prefSlotId, targetVenue.id, prefVols);
      if (placed) {
        const smallNote = listRejectedSmallRoomsNote(ctx, event, placed.slotIds);
        ctx.causalNotes.set(occEvent.id, {
          reasonCode: 'CHAIN_SWAPPED',
          reason: `Relocated from ${targetVenue.id} to ${altVenue.id} (cap ${altVenue.capacity}) in ${occ.slotId} to free ${targetVenue.id} for ${event.id} (${event.expectedAttendance} attendees)`,
        });
        bookActiveAssignment(ctx, event, placed, 'scheduled', false, {
          reasonCode: 'CHAIN_SWAPPED',
          reason: `${baseCause?.reason ?? 'Venue unavailable'}; 1-hop swap moved ${occEvent.id} to ${altVenue.id} to free ${targetVenue.id} (cap ${targetVenue.capacity}, ${formatInr(placed.cost.total)})${smallNote}`,
        });
        return true;
      }
      unbookAssignment(ctx, occEvent);
    }
    restoreAssignment(ctx, occEvent, occ, prevOccNote);
  }
  return false;
}

function tryPriorityBump(
  ctx: StepContext,
  event: FestEvent,
  prefSlotId: SlotId | null,
  prefSlotIndex: number,
  prefVols: readonly string[] | undefined,
  baseSpend: number,
  baseCause: CausalNote | undefined,
): boolean {
  const affordableRank = (cost: number) => (baseSpend + cost <= ctx.world.budget ? 0 : 1);
  const bumpCandidates = Array.from(ctx.assignmentsByEvent.values())
    .filter((a) => !a.locked && a.status !== 'cancelled')
    .map((a) => ({ assignment: a, other: ctx.world.events.get(a.eventId) }))
    .filter((x): x is { assignment: Assignment; other: FestEvent } => x.other !== undefined && x.other.priority < event.priority)
    .sort((a, b) => a.other.priority - b.other.priority || compareIds(b.other.id, a.other.id));

  for (const { assignment: otherAssign, other: otherEvent } of bumpCandidates) {
    const prevOtherNote = ctx.causalNotes.get(otherEvent.id);
    unbookAssignment(ctx, otherEvent);
    const placements: RepairCandidate[] = [];
    for (const slot of ctx.world.slots) {
      for (const venue of ctx.world.venues.values()) {
        const cand = tryCandidateAt(ctx, event, slot.id, venue.id, prefVols);
        if (cand) placements.push(cand);
      }
    }
    placements.sort((a, b) => {
      const aPref = a.slot.id === prefSlotId ? 0 : 1;
      const bPref = b.slot.id === prefSlotId ? 0 : 1;
      if (aPref !== bPref) return aPref - bPref;
      const aff = affordableRank(a.cost.total) - affordableRank(b.cost.total);
      if (aff !== 0) return aff;
      if (a.venue.capacity !== b.venue.capacity) return a.venue.capacity - b.venue.capacity;
      if (a.cost.total !== b.cost.total) return a.cost.total - b.cost.total;
      const dist = Math.abs(a.slot.index - prefSlotIndex) - Math.abs(b.slot.index - prefSlotIndex);
      return dist !== 0 ? dist : a.slot.index - b.slot.index || compareIds(a.venue.id, b.venue.id);
    });
    const chosen = placements.at(0);
    if (!chosen) {
      restoreAssignment(ctx, otherEvent, otherAssign, prevOtherNote);
      continue;
    }

    bookActiveAssignment(ctx, event, chosen, 'scheduled', false, {
      reasonCode: baseCause?.reasonCode ?? 'BUMPED_BY_HIGHER_PRIORITY',
      reason: `${baseCause?.reason ?? 'Disrupted'}; bumped lower-priority ${otherEvent.id} (p${otherEvent.priority}) to place ${event.id} (p${event.priority}) at ${chosen.slot.id} in ${chosen.venue.id} (${formatInr(chosen.cost.total)})`,
    });

    const reloc: RepairCandidate[] = [];
    for (const slot of ctx.world.slots) {
      for (const venue of ctx.world.venues.values()) {
        const cand = tryCandidateAt(ctx, otherEvent, slot.id, venue.id, otherAssign.volunteerIds);
        if (cand) reloc.push(cand);
      }
    }
    reloc.sort((a, b) => a.venue.capacity - b.venue.capacity || a.cost.total - b.cost.total || a.slot.index - b.slot.index || compareIds(a.venue.id, b.venue.id));
    const movedOther = reloc.at(0);
    if (movedOther) {
      bookActiveAssignment(ctx, otherEvent, movedOther, 'scheduled', false, {
        reasonCode: 'BUMPED_BY_HIGHER_PRIORITY',
        reason: `Bumped by higher-priority ${event.id} (p${event.priority}); relocated to ${movedOther.slot.id} in ${movedOther.venue.id} (${formatInr(movedOther.cost.total)})`,
      });
    } else {
      setCancelledAssignment(ctx, otherEvent, {
        reasonCode: 'BUMPED_BY_HIGHER_PRIORITY',
        reason: `Bumped by higher-priority ${event.id} (p${event.priority}); no alternative upcoming slot available`,
      });
    }
    return true;
  }
  return false;
}

function repairSingleEvent(ctx: StepContext, event: FestEvent): void {
  const prev = ctx.prevByEvent.get(event.id);
  const prefSlotId = prev?.slotId ?? event.scheduledSlotId ?? null;
  const prefVenueId = prev?.venueId ?? event.scheduledVenueId ?? null;
  const prefVols = prev?.volunteerIds;
  const prefSlotIndex = prefSlotId !== null ? (ctx.world.slotMap.get(prefSlotId)?.index ?? 0) : 0;
  const baseSpend = currentStepSpend(ctx);
  const baseCause = ctx.causalNotes.get(event.id);
  const affordableRank = (cost: number) => (baseSpend + cost <= ctx.world.budget ? 0 : 1);

  if (prefSlotId !== null) {
    const r1 = Array.from(ctx.world.venues.values())
      .map((v) => tryCandidateAt(ctx, event, prefSlotId, v.id, prefVols))
      .filter((c): c is RepairCandidate => c !== null)
      .sort((a, b) => affordableRank(a.cost.total) - affordableRank(b.cost.total) || a.venue.capacity - b.venue.capacity || a.cost.total - b.cost.total || compareIds(a.venue.id, b.venue.id));
    const chosen = r1.at(0);
    if (chosen) {
      bookActiveAssignment(ctx, event, chosen, 'scheduled', false, {
        reasonCode: baseCause?.reasonCode ?? 'VENUE_CLOSED',
        reason: `${baseCause?.reason ?? 'Venue unavailable'}; moved to ${chosen.venue.id} (cap ${chosen.venue.capacity}, ${formatInr(chosen.cost.total)})${listRejectedSmallRoomsNote(ctx, event, chosen.slotIds)}`,
      });
      return;
    }
    if (tryOneHopSwap(ctx, event, prefSlotId, prefVols, baseCause)) return;
  }

  if (prefVenueId !== null && ctx.world.venues.has(prefVenueId)) {
    const r3 = ctx.world.slots
      .map((s) => tryCandidateAt(ctx, event, s.id, prefVenueId, prefVols))
      .filter((c): c is RepairCandidate => c !== null)
      .sort((a, b) => affordableRank(a.cost.total) - affordableRank(b.cost.total) || Math.abs(a.slot.index - prefSlotIndex) - Math.abs(b.slot.index - prefSlotIndex) || a.slot.index - b.slot.index);
    const chosen = r3.at(0);
    if (chosen) {
      bookActiveAssignment(ctx, event, chosen, 'scheduled', false, {
        reasonCode: baseCause?.reasonCode ?? 'VENUE_CLOSED',
        reason: `${baseCause?.reason ?? 'Slot unavailable'}; moved ${prefSlotId ?? 'unscheduled'} -> ${chosen.slot.id} in ${chosen.venue.id} (${formatInr(chosen.cost.total)})`,
      });
      return;
    }
  }

  const r4: RepairCandidate[] = [];
  for (const slot of ctx.world.slots) {
    for (const venue of ctx.world.venues.values()) {
      const cand = tryCandidateAt(ctx, event, slot.id, venue.id, prefVols);
      if (cand) r4.push(cand);
    }
  }
  r4.sort((a, b) => {
    const aff = affordableRank(a.cost.total) - affordableRank(b.cost.total);
    if (aff !== 0) return aff;
    if (a.venue.capacity !== b.venue.capacity) return a.venue.capacity - b.venue.capacity;
    if (a.cost.total !== b.cost.total) return a.cost.total - b.cost.total;
    const dist = Math.abs(a.slot.index - prefSlotIndex) - Math.abs(b.slot.index - prefSlotIndex);
    return dist !== 0 ? dist : a.slot.index - b.slot.index || compareIds(a.venue.id, b.venue.id);
  });
  const chosenR4 = r4.at(0);
  if (chosenR4) {
    bookActiveAssignment(ctx, event, chosenR4, 'scheduled', false, {
      reasonCode: baseCause?.reasonCode ?? 'VENUE_CLOSED',
      reason: `${baseCause?.reason ?? 'Disrupted'}; relocated ${prefSlotId ?? 'none'}/${prefVenueId ?? 'none'} -> ${chosenR4.slot.id}/${chosenR4.venue.id} (cap ${chosenR4.venue.capacity}, ${formatInr(chosenR4.cost.total)})${listRejectedSmallRoomsNote(ctx, event, chosenR4.slotIds)}`,
    });
    return;
  }

  if (tryPriorityBump(ctx, event, prefSlotId, prefSlotIndex, prefVols, baseSpend, baseCause)) return;

  const hasFittingUpcomingVenue = ctx.world.slots.some((slot) => {
    if (ctx.world.clockSlotId !== null && isSlotBeforeClock(ctx.world.slotMap, slot.id, ctx.world.clockSlotId)) return false;
    const occ = getOccupiedSlots(ctx.world.slots, slot.id, event.durationSlots);
    if (!occ) return false;
    return Array.from(ctx.world.venues.values()).some((v) => v.capacity >= event.expectedAttendance && occ.every((sId) => !v.closedSlotIds.includes(sId)));
  });
  const reasonCode: ReasonCode = !hasFittingUpcomingVenue ? 'NO_CAPACITY' : baseCause?.reasonCode === 'VOLUNTEER_UNAVAILABLE' ? 'NO_STAFF' : (baseCause?.reasonCode ?? 'NO_SLOT');
  const prefOcc = prefSlotId !== null ? getOccupiedSlots(ctx.world.slots, prefSlotId, event.durationSlots) : null;
  const smallNote = prefOcc ? listRejectedSmallRoomsNote(ctx, event, prefOcc) : '';
  setCancelledAssignment(ctx, event, {
    reasonCode,
    reason: `Cancelled ${event.id}: no feasible upcoming venue/slot/staff for ${event.expectedAttendance} attendees${smallNote}`,
  });
}

export function runStepRepair(ctx: StepContext): void {
  const ordered = [...ctx.brokenEventIds]
    .map((id) => ctx.world.events.get(id))
    .filter((ev): ev is FestEvent => ev !== undefined)
    .sort(compareEventPriority);

  for (const event of ordered) {
    if (ctx.hardCancelledIds.has(event.id)) {
      setCancelledAssignment(
        ctx,
        event,
        ctx.causalNotes.get(event.id) ?? { reasonCode: 'MANUAL_CANCEL', reason: 'Event cancelled by update' },
      );
      continue;
    }
    repairSingleEvent(ctx, event);
  }
  enforceStepBudgetAndRecover(ctx);
}
