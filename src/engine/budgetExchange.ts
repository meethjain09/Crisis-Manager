import { computeActiveEventCost, computeCancelledEventCost } from './cost.js';
import { bookResource, formatInr, isResourceFree, releaseResource } from './plannerBudget.js';
import { getOccupiedSlots } from './slots.js';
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

function minEventNetCost(world: WorldState, ev: FestEvent): number {
  let minVenueCost = Infinity;
  for (const v of world.venues.values()) {
    if (v.capacity >= ev.expectedAttendance && v.costPerSlot < minVenueCost) minVenueCost = v.costPerSlot;
  }
  if (!Number.isFinite(minVenueCost)) return Infinity;
  const minActive = Math.round(ev.baseCost) + Math.round(minVenueCost * ev.durationSlots) +
    Math.round(ev.minVolunteers * world.operatingCosts.volunteerCostPerSlot * ev.durationSlots);
  return minActive - computeCancelledEventCost(ev).total;
}

function isEventBlockedAt(state: BudgetState, ev: FestEvent, slotIds: readonly SlotId[]): boolean {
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

export function runCrossSlotRelocationForBudget(state: BudgetState): void {
  const { world } = state;
  const clockIdx = world.clockSlotId !== null ? (world.slotMap.get(world.clockSlotId)?.index ?? -1) : -1;
  const futureSlots = world.slots.filter((s) => s.index >= clockIdx);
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

function findBestPlacement(state: BudgetState, event: FestEvent, maxCost: number, cheapestFirst: boolean, futureSlots: readonly Slot[], venuesByCost: readonly Venue[]): PlacementCand | undefined {
  const { world } = state;
  const minBaseStaff = Math.round(event.baseCost) + Math.round(event.minVolunteers * world.operatingCosts.volunteerCostPerSlot * event.durationSlots);
  const fitVenues = venuesByCost.filter((v) => v.capacity >= event.expectedAttendance && minBaseStaff + Math.round(v.costPerSlot * event.durationSlots) <= maxCost);
  if (fitVenues.length === 0) return undefined;
  let best: PlacementCand | undefined;
  for (const slot of futureSlots) {
    if (event.allowedSlotIds !== undefined && !event.allowedSlotIds.includes(slot.id)) continue;
    const slotIds = getOccupiedSlots(world.slots, slot.id, event.durationSlots);
    if (!slotIds || isEventBlockedAt(state, event, slotIds)) continue;
    const openVenues = fitVenues.filter((v) => !slotIds.some((sId) => v.closedSlotIds.includes(sId)) && isResourceFree(state.venueBusy, v.id, slotIds, world.slotOverlaps));
    if (openVenues.length === 0) continue;
    const volunteerIds = allocateVolunteersForEvent(world, event, slotIds, state.volUsage);
    if (!volunteerIds) continue;
    for (const venue of openVenues) {
      const cost = computeActiveEventCost(event, venue, volunteerIds.length, world.operatingCosts);
      if (cost.total > maxCost) break;
      const cand: PlacementCand = { slot, slotIds, venue, volunteerIds, cost };
      const better = !best || (cheapestFirst
        ? cand.cost.total < best.cost.total || (cand.cost.total === best.cost.total && (cand.venue.capacity < best.venue.capacity || (cand.venue.capacity === best.venue.capacity && (cand.slot.index < best.slot.index || (cand.slot.index === best.slot.index && compareIds(cand.venue.id, best.venue.id) < 0)))))
        : cand.venue.capacity < best.venue.capacity || (cand.venue.capacity === best.venue.capacity && (cand.cost.total < best.cost.total || (cand.cost.total === best.cost.total && (cand.slot.index < best.slot.index || (cand.slot.index === best.slot.index && compareIds(cand.venue.id, best.venue.id) < 0))))));
      if (better) best = cand;
      if (cheapestFirst) break;
    }
  }
  return best;
}

export function refillCancelledWithinBudget(state: BudgetState, comparePriority: (a: FestEvent, b: FestEvent) => number, reasonCode: ReasonCode, verb: string): void {
  const clockIdx = state.world.clockSlotId !== null ? (state.world.slotMap.get(state.world.clockSlotId)?.index ?? -1) : -1;
  const futureSlots = state.world.slots.filter((s) => s.index >= clockIdx);
  const venuesByCost = Array.from(state.world.venues.values()).sort((a, b) => a.costPerSlot - b.costPerSlot || a.capacity - b.capacity || compareIds(a.id, b.id));
  const recoverable = state.world.eventOrder.map((id) => state.world.events.get(id)).filter((ev): ev is FestEvent => ev !== undefined && state.isEligibleForRecover(ev)).sort(comparePriority);
  for (const event of recoverable) {
    const headroom = state.world.budget - state.getSpend() + computeCancelledEventCost(event).total;
    const chosen = findBestPlacement(state, event, headroom, false, futureSlots, venuesByCost);
    if (chosen) state.bookActive(event, chosen, reasonCode, `${verb} ${event.id} at ${chosen.slot.id} in ${chosen.venue.id} (${formatInr(chosen.cost.total)}) within budget ${formatInr(state.world.budget)}`);
  }
}

export function runOneForTwoExchange(state: BudgetState, comparePriority: (a: FestEvent, b: FestEvent) => number): void {
  const clockIdx = state.world.clockSlotId !== null ? (state.world.slotMap.get(state.world.clockSlotId)?.index ?? -1) : -1;
  const futureSlots = state.world.slots.filter((s) => s.index >= clockIdx);
  const venuesByCost = Array.from(state.world.venues.values()).sort((a, b) => a.costPerSlot - b.costPerSlot || a.capacity - b.capacity || compareIds(a.id, b.id));
  const addReason: ReasonCode = state.step === 0 ? 'INITIAL_PLAN' : 'FUNDS_OR_ROOM_FREED';
  for (let iter = 0; iter < state.world.events.size; iter++) {
    const activeList = Array.from(state.assignments())
      .filter((a) => !a.locked && a.status !== 'cancelled')
      .map((assign) => ({ assign, event: state.world.events.get(assign.eventId) }))
      .filter((x): x is { assign: Assignment; event: FestEvent } => x.event !== undefined)
      .sort((a, b) => a.event.priority - b.event.priority || b.assign.cost.total - a.assign.cost.total || compareIds(a.event.id, b.event.id));
    const cancelledList = state.world.eventOrder.map((id) => state.world.events.get(id)).filter((ev): ev is FestEvent => ev !== undefined && state.isEligibleForRecover(ev)).sort(comparePriority);
    if (cancelledList.length < 2) break;
    const minNetMap = new Map(cancelledList.map((ev) => [ev.id, minEventNetCost(state.world, ev)]));
    const minCancelNet = Math.min(...minNetMap.values());
    let improved = false;
    const baseSpend = state.getSpend();
    for (const { assign: dropAssign, event: dropEv } of activeList) {
      const dropCancel = computeCancelledEventCost(dropEv).total;
      const maxHeadroom = state.world.budget - (baseSpend - dropAssign.cost.total + dropCancel);
      if (minCancelNet * 2 > maxHeadroom) continue;
      const c1Cache = new Map<EventId, PlacementCand | null>();
      for (let i = 0; i < cancelledList.length && !improved; i++) {
        const r1 = cancelledList.at(i);
        if (!r1) continue;
        const r1Min = minNetMap.get(r1.id) ?? Infinity;
        if (r1Min + minCancelNet > maxHeadroom) continue;
        for (let j = i + 1; j < cancelledList.length && !improved; j++) {
          const r2 = cancelledList.at(j);
          if (!r2 || r1.priority + r2.priority < dropEv.priority || r1Min + (minNetMap.get(r2.id) ?? Infinity) > maxHeadroom) continue;
          const dropSaved = state.save(dropEv); const r1Saved = state.save(r1); const r2Saved = state.save(r2);
          state.cancel(dropEv, 'OVER_BUDGET', `Cancelled priority-${dropEv.priority} event saving ${formatInr(dropAssign.cost.total - dropCancel)} to fund ${r1.id} and ${r2.id}`);
          const c1Cancel = computeCancelledEventCost(r1).total;
          let c1 = c1Cache.get(r1.id);
          if (c1 === undefined) { c1 = findBestPlacement(state, r1, maxHeadroom + c1Cancel, true, futureSlots, venuesByCost) ?? null; c1Cache.set(r1.id, c1); }
          if (c1) {
            state.bookActive(r1, c1, addReason, `Scheduled ${r1.id} at ${c1.slot.id} in ${c1.venue.id} (${formatInr(c1.cost.total)}) via 1-for-2 exchange replacing ${dropEv.id}`);
            const c2Cancel = computeCancelledEventCost(r2).total;
            const c2 = findBestPlacement(state, r2, maxHeadroom - (c1.cost.total - c1Cancel) + c2Cancel, true, futureSlots, venuesByCost);
            if (c2) {
              state.bookActive(r2, c2, addReason, `Scheduled ${r2.id} at ${c2.slot.id} in ${c2.venue.id} (${formatInr(c2.cost.total)}) via 1-for-2 exchange replacing ${dropEv.id}`);
              improved = true; break;
            }
            state.restore(r1, r1Saved);
          }
          state.restore(r2, r2Saved); state.restore(dropEv, dropSaved);
        }
      }
      if (improved) break;
    }
    if (!improved) break;
  }
}
