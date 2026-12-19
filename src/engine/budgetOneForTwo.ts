import { findBestPlacement, getUpcomingSlots, isEventBlockedAt, minEventNetCost, type BudgetState, type PlacementCand } from './budgetExchange.js';
import { computeCancelledEventCost } from './cost.js';
import { formatInr, isResourceFree } from './plannerBudget.js';
import { getOccupiedSlots } from './slots.js';
import { compareIds } from './staffing.js';
import type { Assignment, EventId, FestEvent, ReasonCode, Slot, SlotId, Venue, VolunteerId } from './types.js';

function pickBetterCand(a: PlacementCand | undefined, b: PlacementCand | undefined): PlacementCand | undefined {
  if (!a) return b;
  if (!b) return a;
  if (a.cost.total !== b.cost.total) return a.cost.total < b.cost.total ? a : b;
  if (a.venue.capacity !== b.venue.capacity) return a.venue.capacity < b.venue.capacity ? a : b;
  if (a.slot.index !== b.slot.index) return a.slot.index < b.slot.index ? a : b;
  return compareIds(a.venue.id, b.venue.id) <= 0 ? a : b;
}

function getOpenVenueSlots(
  state: BudgetState, event: FestEvent, maxCost: number, futureSlots: readonly Slot[], venuesByCost: readonly Venue[],
): Slot[] {
  const { world } = state;
  const minBaseStaff = Math.round(event.baseCost) + Math.round(event.minVolunteers * world.operatingCosts.volunteerCostPerSlot * event.durationSlots);
  const fitVenues = venuesByCost.filter((v) => v.capacity >= event.expectedAttendance && minBaseStaff + Math.round(v.costPerSlot * event.durationSlots) <= maxCost);
  if (fitVenues.length === 0) return [];
  const open: Slot[] = [];
  for (const slot of futureSlots) {
    if (event.allowedSlotIds !== undefined && !event.allowedSlotIds.includes(slot.id)) continue;
    const slotIds = getOccupiedSlots(world.slots, slot.id, event.durationSlots);
    if (!slotIds || isEventBlockedAt(state, event, slotIds)) continue;
    if (fitVenues.some((v) => !v.closedSlotIds.some((cId) => slotIds.includes(cId)) && isResourceFree(state.venueBusy, v.id, slotIds, world.slotOverlaps))) {
      open.push(slot);
    }
  }
  return open;
}

function computeBaseFreeVolSlots(state: BudgetState): number {
  let total = 0;
  for (const v of state.world.volunteers.values()) {
    if (v.maxSlots === undefined) return Infinity;
    total += Math.max(0, v.maxSlots - (state.volUsage.assignedSlotCount.get(v.id) ?? 0));
  }
  return total;
}

function buildFreeVolCountBySlot(state: BudgetState, futureSlots: readonly Slot[], volAvailSets: ReadonlyMap<VolunteerId, ReadonlySet<SlotId>>): Map<SlotId, number> {
  const map = new Map<SlotId, number>();
  for (const slot of futureSlots) {
    const overlaps = state.world.slotOverlaps.get(slot.id) ?? [slot.id];
    let count = 0;
    for (const v of state.world.volunteers.values()) {
      if (!volAvailSets.get(v.id)?.has(slot.id)) continue;
      if (v.maxSlots !== undefined && (state.volUsage.assignedSlotCount.get(v.id) ?? 0) >= v.maxSlots) continue;
      if (overlaps.some((oId) => state.volUsage.busyBySlot.get(oId)?.has(v.id))) continue;
      count++;
    }
    map.set(slot.id, count);
  }
  return map;
}

function canStaffWithDrop(
  state: BudgetState, event: FestEvent, slot: Slot, freeVolBySlot: ReadonlyMap<SlotId, number>,
  dropAvailInSlot: ReadonlyMap<SlotId, number>,
): boolean {
  if (event.durationSlots === 1) {
    return (freeVolBySlot.get(slot.id) ?? 0) + (dropAvailInSlot.get(slot.id) ?? 0) >= event.minVolunteers;
  }
  const slotIds = getOccupiedSlots(state.world.slots, slot.id, event.durationSlots);
  if (!slotIds) return false;
  for (const sId of slotIds) {
    if ((freeVolBySlot.get(sId) ?? 0) + (dropAvailInSlot.get(sId) ?? 0) < event.minVolunteers) return false;
  }
  return true;
}

export function runBudgetUnlockingRefill(
  state: BudgetState, comparePriority: (a: FestEvent, b: FestEvent) => number, reasonCode: ReasonCode, verb: string,
): void {
  const futureSlots = getUpcomingSlots(state.world);
  const venuesByCost = Array.from(state.world.venues.values()).sort(
    (a, b) => a.costPerSlot - b.costPerSlot || a.capacity - b.capacity || compareIds(a.id, b.id),
  );
  for (let iter = 0; iter < state.world.events.size; iter++) {
    const recoverable = state.world.eventOrder
      .map((id) => state.world.events.get(id))
      .filter((ev): ev is FestEvent => ev !== undefined && state.isEligibleForRecover(ev))
      .sort(comparePriority);
    if (recoverable.length === 0) break;
    const volAvailSets = new Map<VolunteerId, ReadonlySet<SlotId>>(
      Array.from(state.world.volunteers.values(), (v) => [v.id, new Set(v.availableSlotIds)]),
    );
    const freeVolBySlot = buildFreeVolCountBySlot(state, futureSlots, volAvailSets);
    let maxSlotFreeVol = 0;
    for (const cnt of freeVolBySlot.values()) if (cnt > maxSlotFreeVol) maxSlotFreeVol = cnt;
    const baseHeadroom = state.world.budget - state.getSpend();
    const activeList = Array.from(state.assignments()).filter((a) => !a.locked && a.status !== 'cancelled');
    let improved = false;
    for (const ev of recoverable) {
      if (maxSlotFreeVol < ev.minVolunteers) continue;
      const cancelCost = computeCancelledEventCost(ev).total;
      const rCand = findBestPlacement(state, ev, Infinity, true, futureSlots, venuesByCost);
      if (!rCand) continue;
      const deficit = (rCand.cost.total - cancelCost) - baseHeadroom;
      if (deficit <= 0) {
        state.bookActive(ev, rCand, reasonCode, `${verb} ${ev.id} at ${rCand.slot.id} in ${rCand.venue.id} (${formatInr(rCand.cost.total)}) within budget ${formatInr(state.world.budget)}`);
        improved = true;
        break;
      }
      for (const act of activeList) {
        const actEv = state.world.events.get(act.eventId);
        if (!actEv || act.cost.total - minEventNetCost(state.world, actEv) - computeCancelledEventCost(actEv).total < deficit) continue;
        const actSaved = state.save(actEv);
        state.unbook(actEv);
        const altAct = findBestPlacement(state, actEv, act.cost.total - deficit, true, futureSlots, venuesByCost);
        if (altAct) {
          const savings = act.cost.total - altAct.cost.total;
          state.bookActive(actEv, altAct, 'ROOM_DOWNSIZED_FOR_BUDGET', `Relocated ${act.slotId ?? 'prior'}/${act.venueId ?? 'prior'} -> ${altAct.slot.id}/${altAct.venue.id} saving ${formatInr(savings)} to fund ${ev.id}`);
          const rAfter = findBestPlacement(state, ev, baseHeadroom + savings + cancelCost, true, futureSlots, venuesByCost);
          if (rAfter) {
            state.bookActive(ev, rAfter, reasonCode, `${verb} ${ev.id} at ${rAfter.slot.id} in ${rAfter.venue.id} (${formatInr(rAfter.cost.total)}) within budget ${formatInr(state.world.budget)}`);
            improved = true;
            break;
          }
        }
        state.restore(actEv, actSaved);
      }
      if (improved) break;
    }
    if (!improved) break;
  }
}

export function runOneForTwoExchange(state: BudgetState, comparePriority: (a: FestEvent, b: FestEvent) => number): void {
  const futureSlots = getUpcomingSlots(state.world);
  const venuesByCost = Array.from(state.world.venues.values()).sort(
    (a, b) => a.costPerSlot - b.costPerSlot || a.capacity - b.capacity || compareIds(a.id, b.id),
  );
  const addReason: ReasonCode = state.step === 0 ? 'INITIAL_PLAN' : 'FUNDS_OR_ROOM_FREED';
  const volAvailSets = new Map<VolunteerId, ReadonlySet<SlotId>>(
    Array.from(state.world.volunteers.values(), (v) => [v.id, new Set(v.availableSlotIds)]),
  );
  for (let iter = 0; iter < state.world.events.size; iter++) {
    const activeList = Array.from(state.assignments())
      .filter((a) => !a.locked && a.status !== 'cancelled')
      .map((assign) => ({ assign, event: state.world.events.get(assign.eventId) }))
      .filter((x): x is { assign: Assignment; event: FestEvent } => x.event !== undefined)
      .sort((a, b) => a.event.priority - b.event.priority || b.assign.cost.total - a.assign.cost.total || compareIds(a.event.id, b.event.id));
    const cancelledList = state.world.eventOrder
      .map((id) => state.world.events.get(id))
      .filter((ev): ev is FestEvent => ev !== undefined && state.isEligibleForRecover(ev))
      .sort(comparePriority);
    if (cancelledList.length < 2) break;
    const minNetMap = new Map(cancelledList.map((ev) => [ev.id, minEventNetCost(state.world, ev)]));
    const minCancelNet = Math.min(...minNetMap.values());
    const baseSpend = state.getSpend();
    let maxGlobalHeadroom = -Infinity;
    let maxDropVolFreed = 0;
    for (const { assign, event } of activeList) {
      const h = state.world.budget - (baseSpend - assign.cost.total + computeCancelledEventCost(event).total);
      if (h > maxGlobalHeadroom) maxGlobalHeadroom = h;
      const vf = assign.volunteerIds.length * assign.slotIds.length;
      if (vf > maxDropVolFreed) maxDropVolFreed = vf;
    }
    if (minCancelNet * 2 > maxGlobalHeadroom) break;
    const baseFreeVolSlots = computeBaseFreeVolSlots(state);
    const globalMaxVolBudget = baseFreeVolSlots + maxDropVolFreed;
    const volDemandMap = new Map(cancelledList.map((ev) => [ev.id, ev.minVolunteers * ev.durationSlots]));
    const minGlobalVol = Math.min(...volDemandMap.values());
    if (minGlobalVol * 2 > globalMaxVolBudget) break;
    const globalViable = cancelledList.filter((r) =>
      (minNetMap.get(r.id) ?? Infinity) + minCancelNet <= maxGlobalHeadroom &&
      (volDemandMap.get(r.id) ?? Infinity) + minGlobalVol <= globalMaxVolBudget,
    );
    if (globalViable.length < 2) break;

    const freeVolBySlot = buildFreeVolCountBySlot(state, futureSlots, volAvailSets);
    let maxSlotFreeVol = 0;
    for (const cnt of freeVolBySlot.values()) {
      if (cnt > maxSlotFreeVol) maxSlotFreeVol = cnt;
    }
    const maxViableDuration = Math.max(...globalViable.map((r) => r.durationSlots));
    const baseCandMap = new Map<EventId, PlacementCand | undefined>();
    const openSlotsMap = new Map<EventId, Slot[]>();
    const baseCancelCostMap = new Map<EventId, number>();
    for (const r of globalViable) {
      const cc = computeCancelledEventCost(r).total;
      baseCancelCostMap.set(r.id, cc);
      const maxCost = maxGlobalHeadroom + cc;
      const openSlots = getOpenVenueSlots(state, r, maxCost, futureSlots, venuesByCost);
      openSlotsMap.set(r.id, openSlots);
      baseCandMap.set(r.id, maxSlotFreeVol >= r.minVolunteers && openSlots.length > 0 ? findBestPlacement(state, r, maxCost, true, openSlots, venuesByCost) : undefined);
    }

    let improved = false;
    for (const { assign: dropAssign, event: dropEv } of activeList) {
      const dropCancel = computeCancelledEventCost(dropEv).total;
      const maxHeadroom = state.world.budget - (baseSpend - dropAssign.cost.total + dropCancel);
      const maxVolBudget = baseFreeVolSlots + dropAssign.volunteerIds.length * dropAssign.slotIds.length;
      if (minCancelNet * 2 > maxHeadroom || minGlobalVol * 2 > maxVolBudget) continue;
      const freedMaxCapVol = dropAssign.volunteerIds.some((vId) => {
        const v = state.world.volunteers.get(vId);
        return v?.maxSlots !== undefined && (state.volUsage.assignedSlotCount.get(vId) ?? 0) + maxViableDuration > v.maxSlots;
      });
      const overlapSet = new Set<SlotId>();
      for (const sId of dropAssign.slotIds) {
        for (const oId of state.world.slotOverlaps.get(sId) ?? [sId]) overlapSet.add(oId);
      }
      const freedSlots = futureSlots.filter((s) => overlapSet.has(s.id));
      const dropAvailInSlot = new Map<SlotId, number>();
      for (const s of futureSlots) {
        let extra = 0;
        for (const vId of dropAssign.volunteerIds) {
          if (volAvailSets.get(vId)?.has(s.id)) extra++;
        }
        if (extra > 0) dropAvailInSlot.set(s.id, extra);
      }
      const searchSlotsFor = (r: FestEvent): Slot[] => {
        const baseList = r.speakerId !== undefined && r.speakerId === dropEv.speakerId
          ? futureSlots
          : freedMaxCapVol && (openSlotsMap.get(r.id)?.length ?? 0) > 0
            ? (() => {
                const combined = new Set<SlotId>(overlapSet);
                for (const s of openSlotsMap.get(r.id) ?? []) combined.add(s.id);
                return futureSlots.filter((s) => combined.has(s.id));
              })()
            : freedSlots;
        return baseList.filter((s) => canStaffWithDrop(state, r, s, freeVolBySlot, dropAvailInSlot));
      };

      const dropSaved = state.save(dropEv);
      state.cancel(dropEv, 'OVER_BUDGET', 'Evaluating 1-for-2 exchange');
      const viable: Array<{ ev: FestEvent; cand: PlacementCand; cancelCost: number; net: number; volDemand: number; slots: Slot[] }> = [];
      for (const r of globalViable) {
        const rMin = minNetMap.get(r.id) ?? Infinity;
        const rVol = volDemandMap.get(r.id) ?? Infinity;
        if (rMin + minCancelNet > maxHeadroom || rVol + minGlobalVol > maxVolBudget) continue;
        if (maxSlotFreeVol + dropAssign.volunteerIds.length < r.minVolunteers) continue;
        if (!globalViable.some((o) => o.id !== r.id && r.priority + o.priority >= dropEv.priority && rMin + (minNetMap.get(o.id) ?? Infinity) <= maxHeadroom && rVol + (volDemandMap.get(o.id) ?? Infinity) <= maxVolBudget)) continue;
        const cancelCost = baseCancelCostMap.get(r.id) ?? computeCancelledEventCost(r).total;
        const rawBase = baseCandMap.get(r.id);
        const usableBase = rawBase !== undefined && rawBase.cost.total <= maxHeadroom + cancelCost ? rawBase : undefined;
        const slots = searchSlotsFor(r);
        const freedCand = slots.length > 0 ? findBestPlacement(state, r, maxHeadroom + cancelCost, true, slots, venuesByCost) : undefined;
        const cand = pickBetterCand(usableBase, freedCand);
        if (cand) viable.push({ ev: r, cand, cancelCost, net: cand.cost.total - cancelCost, volDemand: rVol, slots });
      }
      if (viable.length >= 2) {
        for (let i = 0; i < viable.length && !improved; i++) {
          const v1 = viable.at(i);
          if (!v1) continue;
          for (let j = i + 1; j < viable.length && !improved; j++) {
            const v2 = viable.at(j);
            if (!v2 || v1.ev.priority + v2.ev.priority < dropEv.priority || v1.net + v2.net > maxHeadroom || v1.volDemand + v2.volDemand > maxVolBudget) continue;
            const r1Saved = state.save(v1.ev);
            const r2Saved = state.save(v2.ev);
            state.bookActive(v1.ev, v1.cand, addReason, '1-for-2 probe');
            const v2Conflict =
              v1.cand.volunteerIds.some((id) => v2.cand.volunteerIds.includes(id)) ||
              (v1.cand.slotIds.some((sId) => (state.world.slotOverlaps.get(sId) ?? [sId]).some((oId) => v2.cand.slotIds.includes(oId))) &&
                (v1.cand.venue.id === v2.cand.venue.id || (v1.ev.speakerId !== undefined && v1.ev.speakerId === v2.ev.speakerId)));
            const v2SearchSlots = baseCandMap.get(v2.ev.id) === undefined ? v2.slots : futureSlots;
            const c2 = !v2Conflict ? v2.cand : (v2SearchSlots.length > 0 ? findBestPlacement(state, v2.ev, maxHeadroom - v1.net + v2.cancelCost, true, v2SearchSlots, venuesByCost) : undefined);
            if (c2) {
              state.cancel(dropEv, 'OVER_BUDGET', `Cancelled priority-${dropEv.priority} event saving ${formatInr(dropAssign.cost.total - dropCancel)} to fund ${v1.ev.id} and ${v2.ev.id}`);
              state.unbook(v1.ev);
              state.bookActive(v1.ev, v1.cand, addReason, `Scheduled ${v1.ev.id} at ${v1.cand.slot.id} in ${v1.cand.venue.id} (${formatInr(v1.cand.cost.total)}) via 1-for-2 exchange replacing ${dropEv.id}`);
              state.bookActive(v2.ev, c2, addReason, `Scheduled ${v2.ev.id} at ${c2.slot.id} in ${c2.venue.id} (${formatInr(c2.cost.total)}) via 1-for-2 exchange replacing ${dropEv.id}`);
              improved = true;
              break;
            }
            state.restore(v1.ev, r1Saved);
            state.restore(v2.ev, r2Saved);
          }
        }
      }
      if (!improved) state.restore(dropEv, dropSaved);
      if (improved) break;
    }
    if (!improved) break;
  }
}
