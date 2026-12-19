import { computeActiveEventCost } from './cost.js';
import { bookingKey, formatInr, isResourceFree } from './plannerBudget.js';
import {
  bookActiveAssignment,
  listRejectedSmallRoomsNote,
  tryCandidateAt,
  unbookAssignment,
  type CausalNote,
  type RepairCandidate,
  type StepContext,
} from './repairState.js';
import { getOccupiedSlots, isSlotBeforeClock } from './slots.js';
import { compareIds } from './staffing.js';
import type { Assignment, FestEvent, SlotId, VenueId } from './types.js';

export function restoreAssignment(
  ctx: StepContext,
  event: FestEvent,
  prev: Assignment,
  prevNote: CausalNote | undefined,
): void {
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

function findSingleBlocker(
  ctx: StepContext,
  venueId: VenueId,
  slotIds: readonly SlotId[],
): { occ: Assignment; occEvent: FestEvent } | null {
  const blockers = new Set<string>();
  for (const sId of slotIds) {
    const checkIds = ctx.world.slotOverlaps.get(sId) ?? [sId];
    for (const checkId of checkIds) {
      const owner = ctx.venueBusy.get(bookingKey(venueId, checkId));
      if (owner !== undefined) blockers.add(owner);
    }
  }
  if (blockers.size !== 1) return null;
  const occId = Array.from(blockers).at(0);
  if (occId === undefined) return null;
  const occ = ctx.assignmentsByEvent.get(occId);
  const occEvent = ctx.world.events.get(occId);
  if (!occ || !occEvent || occ.locked || occ.status === 'cancelled' || occ.slotId === null) return null;
  return { occ, occEvent };
}

function findCrossSlotAltForBlocker(
  ctx: StepContext,
  occEvent: FestEvent,
  occ: Assignment,
  targetVenueId: VenueId,
): RepairCandidate | undefined {
  const candidates: RepairCandidate[] = [];
  for (const altSlot of ctx.world.slots) {
    if (altSlot.id === occ.slotId) continue;
    for (const altVenue of ctx.world.venues.values()) {
      if (altSlot.id === occ.slotId && altVenue.id === targetVenueId) continue;
      const cand = tryCandidateAt(ctx, occEvent, altSlot.id, altVenue.id, occ.volunteerIds);
      if (cand) candidates.push(cand);
    }
  }
  candidates.sort((a, b) => {
    if (a.venue.capacity !== b.venue.capacity) return a.venue.capacity - b.venue.capacity;
    if (a.cost.total !== b.cost.total) return a.cost.total - b.cost.total;
    return a.slot.index - b.slot.index || compareIds(a.venue.id, b.venue.id);
  });
  return candidates.at(0);
}

export function tryOneHopSwap(
  ctx: StepContext,
  event: FestEvent,
  prefSlotId: SlotId,
  prefVols: readonly string[] | undefined,
  baseCause: CausalNote | undefined,
): boolean {
  const slotIds = getOccupiedSlots(ctx.world.slots, prefSlotId, event.durationSlots);
  if (slotIds === null) return false;
  if (ctx.world.clockSlotId !== null && isSlotBeforeClock(ctx.world.slotMap, prefSlotId, ctx.world.clockSlotId)) return false;

  const targetVenues = Array.from(ctx.world.venues.values())
    .filter((v) => v.capacity >= event.expectedAttendance && slotIds.every((sId) => !v.closedSlotIds.includes(sId)))
    .sort((a, b) => a.capacity - b.capacity || a.costPerSlot - b.costPerSlot || compareIds(a.id, b.id));

  for (const targetVenue of targetVenues) {
    const found = findSingleBlocker(ctx, targetVenue.id, slotIds);
    const occSlotId = found?.occ.slotId ?? null;
    if (!found || occSlotId === null) continue;
    const { occ, occEvent } = found;
    const occSlot = ctx.world.slotMap.get(occSlotId);
    if (!occSlot) continue;

    const altVenues = Array.from(ctx.world.venues.values())
      .filter((v) =>
        v.id !== targetVenue.id && v.capacity >= occEvent.expectedAttendance &&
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

export function tryCrossSlotOneHopSwap(
  ctx: StepContext,
  event: FestEvent,
  prefSlotIndex: number,
  prefVols: readonly string[] | undefined,
  baseCause: CausalNote | undefined,
): boolean {
  const slots = [...ctx.world.slots].sort((a, b) => Math.abs(a.index - prefSlotIndex) - Math.abs(b.index - prefSlotIndex) || a.index - b.index);
  for (const slot of slots) {
    if (ctx.world.clockSlotId !== null && isSlotBeforeClock(ctx.world.slotMap, slot.id, ctx.world.clockSlotId)) continue;
    if (event.allowedSlotIds !== undefined && !event.allowedSlotIds.includes(slot.id)) continue;
    const slotIds = getOccupiedSlots(ctx.world.slots, slot.id, event.durationSlots);
    if (!slotIds) continue;
    const targetVenues = Array.from(ctx.world.venues.values())
      .filter((v) => v.capacity >= event.expectedAttendance && slotIds.every((sId) => !v.closedSlotIds.includes(sId)))
      .sort((a, b) => a.capacity - b.capacity || a.costPerSlot - b.costPerSlot || compareIds(a.id, b.id));
    for (const targetVenue of targetVenues) {
      const found = findSingleBlocker(ctx, targetVenue.id, slotIds);
      if (!found || found.occ.slotId === null) continue;
      const { occ, occEvent } = found;
      const prevOccNote = ctx.causalNotes.get(occEvent.id);
      unbookAssignment(ctx, occEvent);
      const crossAlt = findCrossSlotAltForBlocker(ctx, occEvent, occ, targetVenue.id);
      if (crossAlt) {
        bookActiveAssignment(ctx, occEvent, crossAlt, 'scheduled', false);
        const placed = tryCandidateAt(ctx, event, slot.id, targetVenue.id, prefVols);
        if (placed) {
          const smallNote = listRejectedSmallRoomsNote(ctx, event, placed.slotIds);
          ctx.causalNotes.set(occEvent.id, {
            reasonCode: 'CHAIN_SWAPPED',
            reason: `Relocated from ${occ.slotId}/${targetVenue.id} to ${crossAlt.slot.id}/${crossAlt.venue.id} (cap ${crossAlt.venue.capacity}) to free ${slot.id}/${targetVenue.id} for ${event.id} (${event.expectedAttendance} attendees)`,
          });
          bookActiveAssignment(ctx, event, placed, 'scheduled', false, {
            reasonCode: 'CHAIN_SWAPPED',
            reason: `${baseCause?.reason ?? 'Venue unavailable'}; 1-hop swap moved ${occEvent.id} to ${crossAlt.slot.id}/${crossAlt.venue.id} to free ${slot.id}/${targetVenue.id} (cap ${targetVenue.capacity}, ${formatInr(placed.cost.total)})${smallNote}`,
          });
          return true;
        }
        unbookAssignment(ctx, occEvent);
      }
      restoreAssignment(ctx, occEvent, occ, prevOccNote);
    }
  }
  return false;
}
