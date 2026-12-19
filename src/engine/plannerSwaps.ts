import { computeActiveEventCost } from './cost.js';
import {
  bookResource,
  bookingKey,
  isResourceFree,
  releaseResource,
  type DraftEntry,
} from './plannerBudget.js';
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

export function tryInitialOneHopSwap(
  state: PlannerState,
  event: FestEvent,
  startSlotId: SlotId,
): CandidatePlacement | null {
  const { world, venueBusy, draftByEvent } = state;
  if (event.allowedSlotIds !== undefined && !event.allowedSlotIds.includes(startSlotId)) return null;
  const slot = world.slotMap.get(startSlotId);
  const slotIds = slot ? getOccupiedSlots(world.slots, startSlotId, event.durationSlots) : null;
  if (!slot || !slotIds) return null;
  const targetVenues = Array.from(world.venues.values())
    .filter((v) => v.capacity >= event.expectedAttendance && slotIds.every((sId) => !v.closedSlotIds.includes(sId)))
    .sort((a, b) => a.capacity - b.capacity || a.costPerSlot - b.costPerSlot || compareIds(a.id, b.id));
  for (const targetVenue of targetVenues) {
    const blockers = new Set<string>();
    for (const sId of slotIds) {
      for (const oId of world.slotOverlaps.get(sId) ?? [sId]) {
        const owner = venueBusy.get(bookingKey(targetVenue.id, oId));
        if (owner !== undefined) blockers.add(owner);
      }
    }
    if (blockers.size !== 1) continue;
    const occId = Array.from(blockers).at(0);
    const occDraft = occId !== undefined ? draftByEvent.get(occId) : undefined;
    const occEv = occId !== undefined ? world.events.get(occId) : undefined;
    if (!occDraft || !occEv || occDraft.assignment.locked || occDraft.assignment.status === 'cancelled' || occDraft.assignment.venueId === null) continue;
    const occA = occDraft.assignment;
    const altVenue = Array.from(world.venues.values())
      .filter((v) => v.id !== targetVenue.id && v.capacity >= occEv.expectedAttendance && occA.slotIds.every((sId) => !v.closedSlotIds.includes(sId)) && isResourceFree(venueBusy, v.id, occA.slotIds, world.slotOverlaps))
      .sort((a, b) => a.capacity - b.capacity || a.costPerSlot - b.costPerSlot || compareIds(a.id, b.id))
      .at(0);
    if (!altVenue) continue;
    const oldVenueId = occA.venueId;
    if (oldVenueId === null) continue;
    releaseResource(venueBusy, oldVenueId, occA.slotIds);
    bookResource(venueBusy, altVenue.id, occA.slotIds, occEv.id);
    const placed = canPlaceAt(state, event, startSlotId, targetVenue.id);
    if (placed) {
      occA.venueId = altVenue.id;
      occA.cost = computeActiveEventCost(occEv, altVenue, occA.volunteerIds.length, world.operatingCosts);
      occDraft.reasonCode = 'CHAIN_SWAPPED';
      occDraft.reason = `Relocated from ${oldVenueId} to ${altVenue.id} to free ${targetVenue.id} for ${event.id}`;
      return placed;
    }
    releaseResource(venueBusy, altVenue.id, occA.slotIds);
    bookResource(venueBusy, oldVenueId, occA.slotIds, occEv.id);
  }
  return null;
}
