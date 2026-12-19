import { computeActiveEventCost } from './cost.js';
import { isResourceFree } from './plannerBudget.js';
import type { CandidatePlacement, PlannerState } from './plannerSwaps.js';
import { getOccupiedSlots } from './slots.js';
import { allocateVolunteersForEvent, compareIds } from './staffing.js';
import type { EventId, FestEvent, SlotId, Venue } from './types.js';

export function findSingleVenueOwner(
  state: PlannerState,
  venueId: string,
  slotIds: readonly SlotId[],
): EventId | null {
  const { world, venueBusy } = state;
  let occId: string | undefined;
  for (const sId of slotIds) {
    const overlaps = world.slotOverlaps.get(sId);
    if (!overlaps || overlaps.length === 1) {
      const owner = venueBusy.get(`${venueId}::${overlaps ? overlaps.at(0) ?? sId : sId}`);
      if (owner !== undefined) {
        if (occId === undefined) occId = owner;
        else if (occId !== owner) return null;
      }
      continue;
    }
    for (const oId of overlaps) {
      const owner = venueBusy.get(`${venueId}::${oId}`);
      if (owner !== undefined) {
        if (occId === undefined) occId = owner;
        else if (occId !== owner) return null;
      }
    }
  }
  return occId ?? null;
}

export function canAnyBlockerFreeVols(
  state: PlannerState,
  event: FestEvent,
  slotIds: readonly SlotId[],
  targetVenues: readonly Venue[],
  startFree: number,
): boolean {
  const { world, draftByEvent, venueBusy } = state;
  for (const tv of targetVenues) {
    let occId: string | undefined;
    let multi = false;
    for (const sId of slotIds) {
      const owner = venueBusy.get(`${tv.id}::${sId}`);
      if (owner !== undefined) {
        if (occId === undefined) occId = owner;
        else if (occId !== owner) { multi = true; break; }
      }
    }
    if (multi) continue;
    if (occId === undefined) return true;
    const od = draftByEvent.get(occId);
    const oe = world.events.get(occId);
    if (!od || !oe || od.assignment.locked || od.assignment.status === 'cancelled') continue;
    if (startFree + od.assignment.volunteerIds.length < event.minVolunteers) continue;
    if (
      od.assignment.volunteerIds.length > oe.minVolunteers ||
      od.assignment.volunteerIds.some((vId) => {
        const v = world.volunteers.get(vId);
        return v?.maxSlots === undefined || (state.volUsage.assignedSlotCount.get(vId) ?? 0) < v.maxSlots;
      })
    ) {
      return true;
    }
  }
  return false;
}

export function findBestInitialCrossSlotAlt(
  state: PlannerState,
  occEv: FestEvent,
  oldSlotId: SlotId,
  oldSlotIds: readonly SlotId[],
  oldVols: readonly string[],
  allVenues: readonly Venue[],
  freeVolBySlot: ReadonlyMap<SlotId, number> | undefined,
): CandidatePlacement | undefined {
  const { world, venueBusy } = state;
  const crossCands: CandidatePlacement[] = [];
  for (const altSlot of world.slots) {
    if (altSlot.id === oldSlotId) continue;
    if (occEv.allowedSlotIds !== undefined && !occEv.allowedSlotIds.includes(altSlot.id)) continue;
    const altSlotIds = getOccupiedSlots(world.slots, altSlot.id, occEv.durationSlots);
    if (!altSlotIds) continue;
    if (freeVolBySlot !== undefined && (freeVolBySlot.get(altSlot.id) ?? 0) < occEv.minVolunteers) {
      let extra = 0;
      const altOverlaps = world.slotOverlaps.get(altSlot.id) ?? [altSlot.id];
      for (const vId of oldVols) {
        const v = world.volunteers.get(vId);
        if (!v || !v.availableSlotIds.includes(altSlot.id)) continue;
        if (altOverlaps.some((oId) => state.volUsage.busyBySlot.get(oId)?.has(vId))) continue;
        const atCap = v.maxSlots !== undefined && (state.volUsage.assignedSlotCount.get(vId) ?? 0) + oldSlotIds.length >= v.maxSlots;
        const wasOverlap = oldSlotIds.some((oId) => altOverlaps.includes(oId));
        if (atCap || wasOverlap) extra++;
      }
      if ((freeVolBySlot.get(altSlot.id) ?? 0) + extra < occEv.minVolunteers) continue;
    }
    if (occEv.speakerId !== undefined) {
      if (world.cancelledSpeakers.has(occEv.speakerId)) break;
      const spkBlocked = world.speakerUnavailableSlots.get(occEv.speakerId);
      if ((spkBlocked && altSlotIds.some((sId) => spkBlocked.has(sId))) || !isResourceFree(state.speakerBusy, occEv.speakerId, altSlotIds, world.slotOverlaps)) continue;
    }
    const freeVenues = allVenues.filter((v) =>
      v.capacity >= occEv.expectedAttendance &&
      altSlotIds.every((sId) => !v.closedSlotIds.includes(sId)) &&
      isResourceFree(venueBusy, v.id, altSlotIds, world.slotOverlaps),
    );
    if (freeVenues.length === 0) continue;
    const altVols = allocateVolunteersForEvent(world, occEv, altSlotIds, state.volUsage);
    if (!altVols) continue;
    for (const v of freeVenues) {
      crossCands.push({ slot: altSlot, slotIds: altSlotIds, venue: v, volunteerIds: altVols, cost: computeActiveEventCost(occEv, v, altVols.length, world.operatingCosts) });
    }
  }
  crossCands.sort((a, b) => {
    const same = (a.slot.id === oldSlotId ? 0 : 1) - (b.slot.id === oldSlotId ? 0 : 1);
    if (same !== 0) return same;
    if (a.venue.capacity !== b.venue.capacity) return a.venue.capacity - b.venue.capacity;
    if (a.cost.total !== b.cost.total) return a.cost.total - b.cost.total;
    return a.slot.index - b.slot.index || compareIds(a.venue.id, b.venue.id);
  });
  return crossCands.at(0);
}
