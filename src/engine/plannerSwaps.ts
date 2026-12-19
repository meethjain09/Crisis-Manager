import { computeActiveEventCost } from './cost.js';
import {
  bookResource,
  isResourceFree,
  releaseResource,
  type DraftEntry,
} from './plannerBudget.js';
import {
  canAnyBlockerFreeVols,
  findBestInitialCrossSlotAlt,
  findSingleVenueOwner,
} from './plannerSwapsCross.js';
import { getOccupiedSlots } from './slots.js';
import {
  allocateVolunteersForEvent,
  commitVolunteers,
  compareIds,
  releaseVolunteers,
  trySkillVolunteerSwap,
  type VolunteerUsage,
} from './staffing.js';
import type { CostBreakdown, EventId, FestEvent, Slot, SlotId, Venue, VenueId, VolunteerId } from './types.js';
import type { WorldState } from './worldState.js';

export interface CandidatePlacement {
  slot: Slot;
  slotIds: SlotId[];
  venue: Venue;
  volunteerIds: VolunteerId[];
  cost: CostBreakdown;
}

export interface PlannerState {
  world: WorldState;
  venueBusy: Map<string, EventId>;
  speakerBusy: Map<string, EventId>;
  volUsage: VolunteerUsage;
  draftByEvent: Map<EventId, DraftEntry>;
}

export function checkResourcesAt(
  state: PlannerState,
  event: FestEvent,
  startSlotId: SlotId,
  venueId: VenueId,
): { slot: Slot; slotIds: SlotId[]; venue: Venue } | null {
  const { world, venueBusy, speakerBusy } = state;
  if (event.allowedSlotIds !== undefined && !event.allowedSlotIds.includes(startSlotId)) return null;
  const slot = world.slotMap.get(startSlotId);
  if (!slot) return null;
  const slotIds = getOccupiedSlots(world.slots, startSlotId, event.durationSlots);
  if (slotIds === null) return null;
  const venue = world.venues.get(venueId);
  if (!venue || venue.capacity < event.expectedAttendance || slotIds.some((sId) => venue.closedSlotIds.includes(sId))) return null;
  if (!isResourceFree(venueBusy, venue.id, slotIds, world.slotOverlaps)) return null;
  if (event.speakerId !== undefined) {
    if (world.cancelledSpeakers.has(event.speakerId)) return null;
    const blocked = world.speakerUnavailableSlots.get(event.speakerId);
    if ((blocked && slotIds.some((sId) => blocked.has(sId))) || !isResourceFree(speakerBusy, event.speakerId, slotIds, world.slotOverlaps)) return null;
  }
  return { slot, slotIds, venue };
}

export function canPlaceAt(
  state: PlannerState,
  event: FestEvent,
  startSlotId: SlotId,
  venueId: VenueId,
): CandidatePlacement | null {
  const res = checkResourcesAt(state, event, startSlotId, venueId);
  if (!res) return null;
  const volunteerIds = allocateVolunteersForEvent(state.world, event, res.slotIds, state.volUsage);
  if (volunteerIds === null) return null;
  return {
    ...res,
    volunteerIds,
    cost: computeActiveEventCost(event, res.venue, volunteerIds.length, state.world.operatingCosts),
  };
}

export function applySkillSwapAt(
  state: PlannerState,
  event: FestEvent,
  startSlotId: SlotId,
  venueId: VenueId,
): CandidatePlacement | null {
  if ((event.requiredSkills?.length ?? 0) === 0) return null;
  const res = checkResourcesAt(state, event, startSlotId, venueId);
  if (!res) return null;
  const { world, volUsage, draftByEvent } = state;
  const activeAssignments = Array.from(draftByEvent.values(), (d) => d.assignment);
  const swap = trySkillVolunteerSwap({
    world,
    event,
    occupiedSlotIds: res.slotIds,
    usage: volUsage,
    activeAssignments,
    getEvent: (id) => world.events.get(id),
  });
  if (!swap) return null;
  const otherEv = world.events.get(swap.swappedAssignment.eventId);
  const otherVenue = swap.swappedAssignment.venueId !== null ? world.venues.get(swap.swappedAssignment.venueId) : undefined;
  if (!otherEv || !otherVenue) return null;
  releaseVolunteers(volUsage, swap.swappedAssignment.slotIds, swap.swappedAssignment.volunteerIds);
  commitVolunteers(volUsage, swap.swappedAssignment.slotIds, swap.newOtherVols);
  swap.swappedAssignment.volunteerIds = swap.newOtherVols;
  swap.swappedAssignment.cost = computeActiveEventCost(otherEv, otherVenue, swap.newOtherVols.length, world.operatingCosts);
  return {
    ...res,
    volunteerIds: swap.volunteerIds,
    cost: computeActiveEventCost(event, res.venue, swap.volunteerIds.length, world.operatingCosts),
  };
}

export function computeFreeVolBySlot(state: PlannerState): Map<SlotId, number> {
  const map = new Map<SlotId, number>();
  for (const slot of state.world.slots) map.set(slot.id, 0);
  for (const v of state.world.volunteers.values()) {
    if (v.maxSlots !== undefined && (state.volUsage.assignedSlotCount.get(v.id) ?? 0) >= v.maxSlots) continue;
    for (const sId of new Set(v.availableSlotIds)) {
      const overlaps = state.world.slotOverlaps.get(sId);
      let busy = false;
      if (!overlaps || overlaps.length === 1) {
        busy = state.volUsage.busyBySlot.get(overlaps ? overlaps.at(0) ?? sId : sId)?.has(v.id) ?? false;
      } else {
        for (const oId of overlaps) {
          if (state.volUsage.busyBySlot.get(oId)?.has(v.id)) { busy = true; break; }
        }
      }
      if (!busy) map.set(sId, (map.get(sId) ?? 0) + 1);
    }
  }
  return map;
}

export function tryInitialOneHopSwap(
  state: PlannerState,
  event: FestEvent,
  startSlotId: SlotId,
  freeVolBySlot?: ReadonlyMap<SlotId, number>,
  failedCrossBlockers?: Set<EventId>,
): CandidatePlacement | null {
  const { world, venueBusy, draftByEvent } = state;
  if (event.allowedSlotIds !== undefined && !event.allowedSlotIds.includes(startSlotId)) return null;
  const slot = world.slotMap.get(startSlotId);
  const slotIds = slot ? getOccupiedSlots(world.slots, startSlotId, event.durationSlots) : null;
  if (!slot || !slotIds) return null;
  const startFree = freeVolBySlot !== undefined ? (freeVolBySlot.get(startSlotId) ?? 0) : Infinity;
  const startNeedsVols = startFree < event.minVolunteers;
  const allVenues = Array.from(world.venues.values());
  const targetVenues = allVenues
    .filter((v) => v.capacity >= event.expectedAttendance && slotIds.every((sId) => !v.closedSlotIds.includes(sId)))
    .sort((a, b) => a.capacity - b.capacity || a.costPerSlot - b.costPerSlot || compareIds(a.id, b.id));
  const anyOtherSlotFree = freeVolBySlot === undefined || world.slots.some((s) => s.id !== startSlotId && (freeVolBySlot.get(s.id) ?? 0) > 0);
  if (startNeedsVols && !anyOtherSlotFree && event.minVolunteers > 0 && !canAnyBlockerFreeVols(state, event, slotIds, targetVenues, startFree)) {
    return null;
  }
  for (const targetVenue of targetVenues) {
    const occId = findSingleVenueOwner(state, targetVenue.id, slotIds);
    if (occId === null) continue;
    const occDraft = draftByEvent.get(occId);
    const occEv = world.events.get(occId);
    if (!occDraft || !occEv || occDraft.assignment.locked || occDraft.assignment.status === 'cancelled' || occDraft.assignment.venueId === null) continue;
    const occA = occDraft.assignment;
    const oldSlotId = occA.slotId;
    const oldVenueId = occA.venueId;
    if (oldSlotId === null || oldVenueId === null) continue;
    const oldSlotIds = [...occA.slotIds];
    const oldVols = [...occA.volunteerIds];
    if (startNeedsVols && startFree + oldVols.length < event.minVolunteers) continue;

    if (!startNeedsVols) {
      const altVenue = allVenues
        .filter((v) => v.id !== targetVenue.id && v.capacity >= occEv.expectedAttendance && oldSlotIds.every((sId) => !v.closedSlotIds.includes(sId)) && isResourceFree(venueBusy, v.id, oldSlotIds, world.slotOverlaps))
        .sort((a, b) => a.capacity - b.capacity || a.costPerSlot - b.costPerSlot || compareIds(a.id, b.id))
        .at(0);
      if (altVenue) {
        releaseResource(venueBusy, oldVenueId, oldSlotIds);
        bookResource(venueBusy, altVenue.id, oldSlotIds, occEv.id);
        const placed = canPlaceAt(state, event, startSlotId, targetVenue.id);
        if (placed) {
          occA.venueId = altVenue.id;
          occA.cost = computeActiveEventCost(occEv, altVenue, oldVols.length, world.operatingCosts);
          occDraft.reasonCode = 'CHAIN_SWAPPED';
          occDraft.reason = `Relocated from ${oldVenueId} to ${altVenue.id} to free ${targetVenue.id} for ${event.id}`;
          return placed;
        }
        releaseResource(venueBusy, altVenue.id, oldSlotIds);
        bookResource(venueBusy, oldVenueId, oldSlotIds, occEv.id);
      }
    }

    const oldVolsAllAtCap = startNeedsVols && oldVols.length <= occEv.minVolunteers && oldVols.every((vId) => {
      const v = world.volunteers.get(vId);
      return v?.maxSlots !== undefined && (state.volUsage.assignedSlotCount.get(vId) ?? 0) >= v.maxSlots;
    });
    if (occEv.allowedSlotIds !== undefined && occEv.allowedSlotIds.every((sId) => sId === oldSlotId)) continue;
    if (failedCrossBlockers?.has(occEv.id)) continue;
    if (oldVolsAllAtCap && freeVolBySlot !== undefined && world.slots.every((s) => s.id === oldSlotId || (freeVolBySlot.get(s.id) ?? 0) === 0)) continue;
    releaseResource(venueBusy, oldVenueId, oldSlotIds);
    if (occEv.speakerId !== undefined) releaseResource(state.speakerBusy, occEv.speakerId, oldSlotIds);
    releaseVolunteers(state.volUsage, oldSlotIds, oldVols);
    const eventPossibleHere = checkResourcesAt(state, event, startSlotId, targetVenue.id) !== null &&
      allocateVolunteersForEvent(world, event, slotIds, state.volUsage) !== null;
    const altCand = eventPossibleHere
      ? findBestInitialCrossSlotAlt(state, occEv, oldSlotId, oldSlotIds, oldVols, allVenues, freeVolBySlot)
      : undefined;
    if (!altCand && eventPossibleHere) failedCrossBlockers?.add(occEv.id);
    if (altCand) {
      bookResource(venueBusy, altCand.venue.id, altCand.slotIds, occEv.id);
      if (occEv.speakerId !== undefined) bookResource(state.speakerBusy, occEv.speakerId, altCand.slotIds, occEv.id);
      commitVolunteers(state.volUsage, altCand.slotIds, altCand.volunteerIds);
      const placed = canPlaceAt(state, event, startSlotId, targetVenue.id);
      if (placed) {
        occA.slotId = altCand.slot.id;
        occA.slotIds = [...altCand.slotIds];
        occA.venueId = altCand.venue.id;
        occA.volunteerIds = [...altCand.volunteerIds];
        occA.cost = altCand.cost;
        occDraft.reasonCode = 'CHAIN_SWAPPED';
        occDraft.reason = `Relocated from ${oldSlotId}/${oldVenueId} to ${altCand.slot.id}/${altCand.venue.id} to free ${startSlotId}/${targetVenue.id} for ${event.id}`;
        return placed;
      }
      releaseResource(venueBusy, altCand.venue.id, altCand.slotIds);
      if (occEv.speakerId !== undefined) releaseResource(state.speakerBusy, occEv.speakerId, altCand.slotIds);
      releaseVolunteers(state.volUsage, altCand.slotIds, altCand.volunteerIds);
    }
    bookResource(venueBusy, oldVenueId, oldSlotIds, occEv.id);
    if (occEv.speakerId !== undefined) bookResource(state.speakerBusy, occEv.speakerId, oldSlotIds, occEv.id);
    commitVolunteers(state.volUsage, oldSlotIds, oldVols);
  }
  return null;
}
