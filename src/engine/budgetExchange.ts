import { computeActiveEventCost, computeCancelledEventCost } from './cost.js';
import { bookResource, formatInr, isResourceFree, releaseResource } from './plannerBudget.js';
import { getOccupiedSlots, isSlotBeforeClock } from './slots.js';
import { allocateVolunteersForEvent, compareIds, type VolunteerUsage } from './staffing.js';
import type { Assignment, CostBreakdown, EventId, FestEvent, ReasonCode, Slot, SlotId, Venue, VenueId, VolunteerId } from './types.js';
import type { WorldState } from './worldState.js';

export interface PlacementCand { slot: Slot; slotIds: SlotId[]; venue: Venue; volunteerIds: VolunteerId[]; cost: CostBreakdown; }
export interface SavedState { assignment: Assignment; reasonCode: ReasonCode | undefined; reason: string | undefined; }

export interface BudgetState {
  step: number;
  world: WorldState;
  getSpend: () => number;
  assignments: () => Iterable<Assignment>;
  isEligibleForRecover: (ev: FestEvent) => boolean;
  save: (ev: FestEvent) => SavedState | undefined;
  restore: (ev: FestEvent, saved: SavedState | undefined) => void;
  bookActive: (ev: FestEvent, cand: PlacementCand, reasonCode: ReasonCode, reason: string) => void;
  unbook: (ev: FestEvent) => void;
  cancel: (ev: FestEvent, reasonCode: ReasonCode, reason: string) => void;
  downsizeVenue: (assign: Assignment, ev: FestEvent, oldVenueId: VenueId, newVenue: Venue, newCost: CostBreakdown, reason: string) => void;
  venueBusy: Map<string, EventId>;
  speakerBusy: Map<string, EventId>;
  volUsage: VolunteerUsage;
}

export function minEventNetCost(world: WorldState, ev: FestEvent): number {
  let minVenueCost = Infinity;
  for (const v of world.venues.values()) {
    if (v.capacity >= ev.expectedAttendance && v.costPerSlot < minVenueCost) minVenueCost = v.costPerSlot;
  }
  if (!Number.isFinite(minVenueCost)) return Infinity;
  const minActive = Math.round(ev.baseCost) + Math.round(minVenueCost * ev.durationSlots) +
    Math.round(ev.minVolunteers * world.operatingCosts.volunteerCostPerSlot * ev.durationSlots);
  return minActive - computeCancelledEventCost(ev).total;
}

export function isEventBlockedAt(state: BudgetState, ev: FestEvent, slotIds: readonly SlotId[]): boolean {
  const { world, speakerBusy } = state;
  if (world.cancelledEventIds.has(ev.id)) return true;
  const evBlocked = world.eventUnavailableSlots.get(ev.id);
  if (evBlocked && slotIds.some((sId) => evBlocked.has(sId))) return true;
  if (ev.speakerId !== undefined) {
    if (world.cancelledSpeakers.has(ev.speakerId)) return true;
    const spkBlocked = world.speakerUnavailableSlots.get(ev.speakerId);
    if ((spkBlocked && slotIds.some((sId) => spkBlocked.has(sId))) || !isResourceFree(speakerBusy, ev.speakerId, slotIds, world.slotOverlaps)) return true;
  }
  return false;
}

export function runSameSlotDownsize(state: BudgetState, extraNote?: (ev: FestEvent, slotIds: readonly SlotId[]) => string): void {
  while (state.getSpend() > state.world.budget) {
    let best: { assign: Assignment; event: FestEvent; oldVenueId: VenueId; newVenue: Venue; newCost: CostBreakdown; savings: number } | undefined;
    for (const assign of state.assignments()) {
      if (assign.status === 'cancelled' || assign.locked || assign.venueId === null) continue;
      const event = state.world.events.get(assign.eventId);
      const currVenue = state.world.venues.get(assign.venueId);
      if (!event || !currVenue) continue;
      for (const alt of state.world.venues.values()) {
        if (alt.id === currVenue.id || alt.capacity < event.expectedAttendance || alt.costPerSlot >= currVenue.costPerSlot) continue;
        if (assign.slotIds.some((sId) => alt.closedSlotIds.includes(sId)) || !isResourceFree(state.venueBusy, alt.id, assign.slotIds, state.world.slotOverlaps, assign.eventId)) continue;
        const newCost = computeActiveEventCost(event, alt, assign.volunteerIds.length, state.world.operatingCosts);
        const savings = assign.cost.total - newCost.total;
        if (savings > 0 && (!best || savings > best.savings || (savings === best.savings && compareIds(event.id, best.event.id) < 0))) {
          best = { assign, event, oldVenueId: currVenue.id, newVenue: alt, newCost, savings };
        }
      }
    }
    if (!best) break;
    releaseResource(state.venueBusy, best.oldVenueId, best.assign.slotIds);
    bookResource(state.venueBusy, best.newVenue.id, best.assign.slotIds, best.event.id);
    const reason = `Downsized room from ${best.oldVenueId} to ${best.newVenue.id} saving ${formatInr(best.savings)} within ${formatInr(state.world.budget)} budget${extraNote ? extraNote(best.event, best.assign.slotIds) : ''}`;
    state.downsizeVenue(best.assign, best.event, best.oldVenueId, best.newVenue, best.newCost, reason);
  }
}

export function getUpcomingSlots(world: WorldState): Slot[] {
  return world.clockSlotId === null
    ? world.slots
    : world.slots.filter((s) => !isSlotBeforeClock(world.slotMap, s.id, world.clockSlotId));
}

export function runCrossSlotRelocationForBudget(state: BudgetState): void {
  const { world } = state;
  const futureSlots = getUpcomingSlots(world);
  const venuesByCost = Array.from(world.venues.values()).sort((a, b) => a.costPerSlot - b.costPerSlot || compareIds(a.id, b.id));
  while (state.getSpend() > world.budget) {
    let best: { event: FestEvent; oldSlotId: SlotId; oldVenueId: VenueId; cand: PlacementCand; savings: number; dist: number } | undefined;
    const activeList = Array.from(state.assignments()).filter((a) => !a.locked && a.status !== 'cancelled' && a.slotId !== null && a.venueId !== null);
    for (const assign of activeList) {
      const event = world.events.get(assign.eventId);
      if (!event || assign.slotId === null || assign.venueId === null) continue;
      const oldIdx = world.slotMap.get(assign.slotId)?.index ?? 0;
      const minBaseStaff = Math.round(event.baseCost) + Math.round(event.minVolunteers * world.operatingCosts.volunteerCostPerSlot * event.durationSlots);
      const fitVenues = venuesByCost.filter((v) => v.capacity >= event.expectedAttendance && minBaseStaff + Math.round(v.costPerSlot * event.durationSlots) < assign.cost.total);
      if (fitVenues.length === 0) continue;
      const saved = state.save(event);
      state.unbook(event);
      for (const slot of futureSlots) {
        if (event.allowedSlotIds !== undefined && !event.allowedSlotIds.includes(slot.id)) continue;
        const slotIds = getOccupiedSlots(world.slots, slot.id, event.durationSlots);
        if (!slotIds || isEventBlockedAt(state, event, slotIds)) continue;
        const freeVenue = fitVenues.find((v) => !(slot.id === assign.slotId && v.id === assign.venueId) && !slotIds.some((sId) => v.closedSlotIds.includes(sId)) && isResourceFree(state.venueBusy, v.id, slotIds, world.slotOverlaps));
        if (!freeVenue) continue;
        const maxPossibleSavings = assign.cost.total - (minBaseStaff + Math.round(freeVenue.costPerSlot * event.durationSlots));
        if (maxPossibleSavings <= 0 || (best !== undefined && (maxPossibleSavings < best.savings || (maxPossibleSavings === best.savings && event.priority > best.event.priority)))) continue;
        const volunteerIds = allocateVolunteersForEvent(world, event, slotIds, state.volUsage, assign.volunteerIds);
        if (!volunteerIds) continue;
        const cost = computeActiveEventCost(event, freeVenue, volunteerIds.length, world.operatingCosts);
        if (cost.total >= assign.cost.total) continue;
        const savings = assign.cost.total - cost.total;
        const dist = Math.abs(slot.index - oldIdx);
        const better = best === undefined || savings > best.savings ||
          (savings === best.savings && (event.priority < best.event.priority ||
            (event.priority === best.event.priority && (dist < best.dist ||
              (dist === best.dist && (compareIds(event.id, best.event.id) < 0 || (event.id === best.event.id && compareIds(freeVenue.id, best.cand.venue.id) < 0)))))));
        if (better) best = { event, oldSlotId: assign.slotId, oldVenueId: assign.venueId, cand: { slot, slotIds, venue: freeVenue, volunteerIds, cost }, savings, dist };
      }
      state.restore(event, saved);
    }
    if (!best) break;
    state.unbook(best.event);
    state.bookActive(best.event, best.cand, 'ROOM_DOWNSIZED_FOR_BUDGET', `Relocated ${best.oldSlotId}/${best.oldVenueId} -> ${best.cand.slot.id}/${best.cand.venue.id} saving ${formatInr(best.savings)} within ${formatInr(world.budget)} budget`);
  }
}

export function runValuePerRupeePrune(state: BudgetState): void {
  while (state.getSpend() > state.world.budget) {
    let victim: { event: FestEvent; ratio: number; savings: number } | undefined;
    for (const assign of state.assignments()) {
      if (assign.status === 'cancelled' || assign.locked) continue;
      const event = state.world.events.get(assign.eventId);
      if (!event) continue;
      const savings = assign.cost.total - computeCancelledEventCost(event).total;
      if (savings <= 0) continue;
      const ratio = event.priority / savings;
      const worse = !victim || ratio < victim.ratio ||
        (ratio === victim.ratio && (event.priority < victim.event.priority ||
          (event.priority === victim.event.priority && (savings > victim.savings || (savings === victim.savings && compareIds(event.id, victim.event.id) > 0)))));
      if (worse) victim = { event, ratio, savings };
    }
    if (!victim) break;
    state.cancel(victim.event, 'OVER_BUDGET', `Cancelled priority-${victim.event.priority} event saving ${formatInr(victim.savings)} to stay within ${formatInr(state.world.budget)} budget`);
  }
}

export function findBestPlacement(state: BudgetState, event: FestEvent, maxCost: number, cheapestFirst: boolean, futureSlots: readonly Slot[], venuesByCost: readonly Venue[]): PlacementCand | undefined {
  const { world } = state;
  const minBaseStaff = Math.round(event.baseCost) + Math.round(event.minVolunteers * world.operatingCosts.volunteerCostPerSlot * event.durationSlots);
  const fitVenues = venuesByCost.filter((v) => v.capacity >= event.expectedAttendance && minBaseStaff + Math.round(v.costPerSlot * event.durationSlots) <= maxCost);
  const firstFit = fitVenues.at(0);
  if (!firstFit) return undefined;
  const minPossibleCost = minBaseStaff + Math.round(firstFit.costPerSlot * event.durationSlots);
  let best: PlacementCand | undefined;
  for (const slot of futureSlots) {
    if (event.allowedSlotIds !== undefined && !event.allowedSlotIds.includes(slot.id)) continue;
    const slotIds = getOccupiedSlots(world.slots, slot.id, event.durationSlots);
    if (!slotIds || isEventBlockedAt(state, event, slotIds)) continue;
    let firstFree: Venue | undefined;
    let openVenues: Venue[] | undefined;
    for (const v of fitVenues) {
      if (v.closedSlotIds.some((cId) => slotIds.includes(cId))) continue;
      if (!isResourceFree(state.venueBusy, v.id, slotIds, world.slotOverlaps)) continue;
      if (cheapestFirst) { firstFree = v; break; }
      if (!openVenues) openVenues = [v];
      else openVenues.push(v);
    }
    const candidates = cheapestFirst ? (firstFree ? [firstFree] : []) : (openVenues ?? []);
    if (candidates.length === 0) continue;
    if (cheapestFirst && best !== undefined && firstFree !== undefined) {
      const minCandCost = minBaseStaff + Math.round(firstFree.costPerSlot * event.durationSlots);
      if (minCandCost > best.cost.total || (minCandCost === best.cost.total && firstFree.capacity > best.venue.capacity)) continue;
    }
    const volunteerIds = allocateVolunteersForEvent(world, event, slotIds, state.volUsage);
    if (!volunteerIds) continue;
    for (const venue of candidates) {
      const cost = computeActiveEventCost(event, venue, volunteerIds.length, world.operatingCosts);
      if (cost.total > maxCost) break;
      const cand: PlacementCand = { slot, slotIds, venue, volunteerIds, cost };
      const better = !best || (cheapestFirst
        ? cand.cost.total < best.cost.total || (cand.cost.total === best.cost.total && (cand.venue.capacity < best.venue.capacity || (cand.venue.capacity === best.venue.capacity && (cand.slot.index < best.slot.index || (cand.slot.index === best.slot.index && compareIds(cand.venue.id, best.venue.id) < 0)))))
        : cand.venue.capacity < best.venue.capacity || (cand.venue.capacity === best.venue.capacity && (cand.cost.total < best.cost.total || (cand.cost.total === best.cost.total && (cand.slot.index < best.slot.index || (cand.slot.index === best.slot.index && compareIds(cand.venue.id, best.venue.id) < 0))))));
      if (better) best = cand;
      if (cheapestFirst) break;
    }
    if (cheapestFirst && best && best.cost.total === minPossibleCost && best.venue.id === firstFit.id) return best;
  }
  return best;
}

export function refillCancelledWithinBudget(state: BudgetState, comparePriority: (a: FestEvent, b: FestEvent) => number, reasonCode: ReasonCode, verb: string): void {
  const futureSlots = getUpcomingSlots(state.world);
  const freeBySlot = new Map<SlotId, number>();
  for (const s of futureSlots) freeBySlot.set(s.id, 0);
  for (const v of state.world.volunteers.values()) {
    if (v.maxSlots !== undefined && (state.volUsage.assignedSlotCount.get(v.id) ?? 0) >= v.maxSlots) continue;
    for (const sId of new Set(v.availableSlotIds)) {
      if (!freeBySlot.has(sId)) continue;
      const overlaps = state.world.slotOverlaps.get(sId);
      const busy = !overlaps || overlaps.length === 1
        ? (state.volUsage.busyBySlot.get(overlaps ? overlaps.at(0) ?? sId : sId)?.has(v.id) ?? false)
        : overlaps.some((oId) => state.volUsage.busyBySlot.get(oId)?.has(v.id));
      if (!busy) freeBySlot.set(sId, (freeBySlot.get(sId) ?? 0) + 1);
    }
  }
  let maxSlotFreeVol = 0;
  for (const cnt of freeBySlot.values()) if (cnt > maxSlotFreeVol) maxSlotFreeVol = cnt;
  const venuesByCost = Array.from(state.world.venues.values()).sort((a, b) => a.costPerSlot - b.costPerSlot || a.capacity - b.capacity || compareIds(a.id, b.id));
  const recoverable = state.world.eventOrder.map((id) => state.world.events.get(id)).filter((ev): ev is FestEvent => ev !== undefined && state.isEligibleForRecover(ev)).sort(comparePriority);
  for (const event of recoverable) {
    if (maxSlotFreeVol < event.minVolunteers) continue;
    const headroom = state.world.budget - state.getSpend() + computeCancelledEventCost(event).total;
    const chosen = findBestPlacement(state, event, headroom, false, futureSlots, venuesByCost);
    if (chosen) {
      state.bookActive(event, chosen, reasonCode, `${verb} ${event.id} at ${chosen.slot.id} in ${chosen.venue.id} (${formatInr(chosen.cost.total)}) within budget ${formatInr(state.world.budget)}`);
    }
  }
}

export { runBudgetUnlockingRefill, runOneForTwoExchange } from './budgetOneForTwo.js';
