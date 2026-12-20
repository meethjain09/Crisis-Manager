import { findBestPlacement, getUpcomingSlots, isEventBlockedAt, minEventNetCost, type BudgetState, type SavedState } from './budgetExchange.js';
import { bookingCost, cancelledCost } from './ledger.js';
import { recoverFixedSlots } from './fixedSlotRecovery.js';
import { getOccupiedSlots } from './slots.js';
import { formatInr, isResourceFree } from './plannerBudget.js';
import { compareIds } from './staffing.js';
import type { FestEvent } from './types.js';

function rank(state: BudgetState, before: Map<string, SavedState | undefined>): number[] {
  if (state.getSpend() > state.world.budget) return [-1, -1, -Infinity, -Infinity];
  let count = 0;
  let priority = 0;
  let changed = 0;
  for (const a of state.assignments()) {
    if (a.status === 'cancelled') continue;
    count++;
    priority += a.effectivePriority ?? state.world.events.get(a.eventId)?.priority ?? 0;
    const old = state.prevByEvent?.get(a.eventId) ?? before.get(a.eventId)?.assignment;
    if (old && (old.status === 'cancelled' || old.slotId !== a.slotId || old.venueId !== a.venueId || !sameStaff(old.volunteerIds, a.volunteerIds))) changed++;
  }
  for (const [id, old] of (state.prevByEvent ?? new Map())) if (old.status !== 'cancelled' && !Array.from(state.assignments()).some(a => a.eventId === id && a.status !== 'cancelled')) changed++;
  return [count, priority, -state.getSpend(), -changed];
}

function sameStaff(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const left = [...a].sort(compareIds);
  const right = [...b].sort(compareIds);
  return left.every((id, index) => id === right.at(index));
}

function better(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < a.length; i++) if (a.at(i) !== b.at(i)) return a.at(i)! > b.at(i)!;
  return false;
}

function stateSnapshot(state: BudgetState): Map<string, SavedState | undefined> {
  const result = new Map<string, SavedState | undefined>();
  for (const ev of state.world.events.values()) result.set(ev.id, state.save(ev));
  return result;
}

function restoreAll(state: BudgetState, saved: Map<string, SavedState | undefined>): void {
  for (const id of state.world.eventOrder) {
    const ev = state.world.events.get(id);
    if (ev) state.restore(ev, saved.get(id));
  }
}

function rosters(state: BudgetState, ev: FestEvent, slotIds: string[]): string[][] {
  const eligible = Array.from(state.world.volunteers.values()).filter(v =>
    slotIds.every(s => v.availableSlotIds.includes(s)));
  const out: string[][] = [];
  const picked: typeof eligible = [];
  const walk = (start: number, needed: number): void => {
    if (picked.length === needed) {
      const skills = new Set(picked.flatMap(v => v.skills ?? []));
      if ((ev.requiredSkills ?? []).every(skill => skills.has(skill))) out.push(picked.map(v => v.id).sort(compareIds));
      return;
    }
    for (let i = start; i <= eligible.length - (needed - picked.length); i++) {
      picked.push(eligible.at(i)!); walk(i + 1, needed); picked.pop();
    }
  };
  if (ev.minVolunteers === 0 && !(ev.requiredSkills?.length)) out.push([]);
  const minRoster = Math.max(ev.minVolunteers, (ev.requiredSkills?.length ?? 0) > 0 ? 1 : 0);
  const maxRoster = Math.max(minRoster, ev.requiredSkills?.length ?? 0);
  for (let n = minRoster; n <= Math.min(eligible.length, maxRoster); n++) walk(0, n);
  return out;
}

function exactSmall(state: BudgetState): boolean | undefined {
  const events = state.world.eventOrder.map(id => state.world.events.get(id)).filter((e): e is FestEvent => !!e);
  if (events.length > 6 || state.world.volunteers.size > 6) return undefined;
  const mutable = events.filter(ev => {
    const a = Array.from(state.assignments()).find(x => x.eventId === ev.id);
    return !a?.locked && (ev.speakerId === undefined || !state.world.cancelledSpeakers.has(ev.speakerId)) && !state.world.cancelledEventIds.has(ev.id) && !state.world.attempts.has(ev.id);
  }).sort((a, b) => {
    const aOptions = (a.allowedSlotIds?.length ?? state.world.slots.length) * Math.max(1, state.world.venues.size);
    const bOptions = (b.allowedSlotIds?.length ?? state.world.slots.length) * Math.max(1, state.world.venues.size);
    return aOptions - bOptions || b.minVolunteers - a.minVolunteers || compareIds(a.id, b.id);
  });
  const base = stateSnapshot(state);
  let best = stateSnapshot(state);
  let bestRank = rank(state, base);
  const slots = getUpcomingSlots(state.world);
  const venues = Array.from(state.world.venues.values()).sort((a,b) => a.costPerSlot-b.costPerSlot || compareIds(a.id,b.id));
  const rosterCache = new Map<string, string[][]>();
  const lowerBounds = new Map<string, number>();
  for (const ev of mutable) lowerBounds.set(ev.id, Math.min(cancelledCost(state.world, ev).total, minEventNetCost(state.world, ev) + cancelledCost(state.world, ev).total));
  for (const ev of mutable) for (const slot of slots) {
    const ids = getOccupiedSlots(state.world.slots, slot.id, ev.durationSlots);
    if (ids) rosterCache.set(`${ev.id}/${slot.id}`, rosters(state, ev, ids));
  }
  let nodes = 0;
  let exhausted = false;
  const memo = new Map<string, number[]>();
  for (const ev of mutable) state.unbook(ev);
  const visit = (index: number): void => {
    if (exhausted) return;
    if (++nodes > 250000) { exhausted = true; return; }
    if (index === mutable.length) {
      if (state.getSpend() > state.world.budget) return;
      const score = rank(state, base);
      if (better(score, bestRank)) { bestRank = score; best = stateSnapshot(state); }
      return;
    }
    const partial = rank(state, base);
    const remaining = mutable.length - index;
    if (partial[0]! + remaining < bestRank[0]!) return;
    if (partial[0]! + remaining === bestRank[0]!) {
      const priorityBound = partial[1]! + mutable.slice(index).reduce((sum, ev) => sum + ev.priority, 0);
      if (priorityBound < bestRank[1]!) return;
    }
    const relevantSpeakers = new Set(mutable.slice(index).map(ev => ev.speakerId).filter((id): id is string => id !== undefined));
    const occupancy = JSON.stringify([
      Array.from(state.venueBusy.keys()).sort(compareIds),
      Array.from(state.speakerBusy.keys()).filter(key => Array.from(relevantSpeakers).some(id => key.startsWith(`${id}::`) || key === id)).sort(compareIds),
      Array.from(state.volUsage.busyBySlot.entries()).filter(([, ids]) => ids.size > 0).map(([slot, ids]) => [slot, Array.from(ids).sort(compareIds)] as const).sort((a,b) => compareIds(a[0], b[0])),
    ]);
    const memoKey = `${index}|${partial[2]}|${occupancy}`;
    const memoRank = memo.get(memoKey);
    if (memoRank && !better(partial, memoRank)) return;
    memo.set(memoKey, partial);
    let lowerBound = state.getSpend();
    for (let i = index; i < mutable.length; i++) lowerBound += lowerBounds.get(mutable.at(i)!.id) ?? 0;
    if (lowerBound > state.world.budget) return;
    const ev = mutable.at(index)!;
    for (const slot of slots) {
      if (exhausted) return;
      if (ev.allowedSlotIds && !ev.allowedSlotIds.includes(slot.id)) continue;
      const slotIds = getOccupiedSlots(state.world.slots, slot.id, ev.durationSlots);
      if (!slotIds || isEventBlockedAt(state, ev, slotIds)) continue;
      const rosterOptions = rosterCache.get(`${ev.id}/${slot.id}`) ?? [];
      for (const venue of venues) {
        if (exhausted) return;
        if (venue.capacity < ev.expectedAttendance || slotIds.some(s => venue.closedSlotIds.includes(s)) || !isResourceFree(state.venueBusy, venue.id, slotIds, state.world.slotOverlaps)) continue;
        for (const volunteerIds of rosterOptions) {
          const overlapIds = new Set(slotIds.flatMap(s => state.world.slotOverlaps.get(s) ?? [s]));
          const eligibleRoster = volunteerIds.every(id => {
            const v = state.world.volunteers.get(id);
            return !!v && (v.maxSlots === undefined || (state.volUsage.assignedSlotCount.get(id) ?? 0) + slotIds.length <= v.maxSlots) &&
              [...overlapIds].every(s => !state.volUsage.busyBySlot.get(s)?.has(id));
          });
          if (!eligibleRoster) continue;
          const cand = { slot, slotIds, venue, volunteerIds, cost: bookingCost(state.world, ev, venue, volunteerIds.length) };
          const old = base.get(ev.id);
          const reasonCode = old?.reasonCode === 'TIMETABLE_INFEASIBLE' ? 'TIMETABLE_INFEASIBLE' : 'FUNDS_OR_ROOM_FREED';
          const reason = old?.reasonCode === 'TIMETABLE_INFEASIBLE'
            ? `Timetable repair placed ${ev.id} at ${slot.id} in ${venue.id}`
            : 'Reoptimized to improve the feasible schedule';
          state.bookActive(ev, cand, reasonCode, reason);
          visit(index + 1);
          state.unbook(ev);
        }
      }
    }
    const original = base.get(ev.id);
    if (original?.assignment.status === 'cancelled' && original.reason) {
      state.cancel(ev, original.reasonCode ?? 'NO_SLOT', original.reason);
    } else {
      state.cancel(ev, 'NO_SLOT', `No placement for ${ev.id} in the selected schedule within room, staffing and budget limits`);
    }
    visit(index + 1);
    state.unbook(ev);
  };
  visit(0);
  for (const ev of mutable) state.unbook(ev);
  restoreAll(state, best);
  return exhausted;
}

/** Deterministic bounded schedule improvement shared by initial and update repair. */
export function optimizeBudgetSchedule(state: BudgetState): { method: 'exact' | 'heuristic'; limitReached: boolean } {
  const exactLimitReached = exactSmall(state);
  if (exactLimitReached !== undefined) return { method: 'exact', limitReached: exactLimitReached };
  const reference = stateSnapshot(state);
  let current = rank(state, reference);
  const slots = getUpcomingSlots(state.world);
  const venues = Array.from(state.world.venues.values()).sort((a,b) => a.costPerSlot-b.costPerSlot || compareIds(a.id,b.id));
  for (const id of state.world.eventOrder) {
    const ev = state.world.events.get(id);
    if (!ev) continue;
    const old = state.save(ev);
    const a = old?.assignment;
    if (!a || a.status === 'cancelled' || a.locked || state.world.attempts.has(id)) continue;
    state.unbook(ev);
    let best: SavedState | undefined;
    let bestRank = current;
    const oldIndex = a.slotId === null ? 0 : (state.world.slotMap.get(a.slotId)?.index ?? 0);
    const orderedSlots = [...slots].sort((x, y) => Math.abs(x.index - oldIndex) - Math.abs(y.index - oldIndex) || x.index - y.index);
    const lowestVenue = venues.find(v => v.capacity >= ev.expectedAttendance);
    if (lowestVenue && bookingCost(state.world, ev, lowestVenue, ev.minVolunteers).total >= a.cost.total) {
      state.restore(ev, old);
      continue;
    }
    const cand = findBestPlacement(state, ev, a.cost.total - 1, true, orderedSlots, venues);
    if (cand) {
      const saving = a.cost.total - cand.cost.total;
      const rejected = venues.filter(v => v.capacity < ev.expectedAttendance).map(v => `${v.id} (${v.capacity} seats)`).join(', ');
      const capacityNote = rejected ? `; smaller rooms rejected: ${rejected}` : '';
      state.bookActive(ev, cand, 'ROOM_DOWNSIZED_FOR_BUDGET', `Reoptimized ${a.slotId ?? 'none'}/${a.venueId ?? 'none'} -> ${cand.slot.id}/${cand.venue.id}, saving ${formatInr(saving)}${capacityNote}`);
      const score = state.getSpend() <= state.world.budget ? rank(state, reference) : [-1, -1, -Infinity, -Infinity];
      if (better(score, bestRank)) { best = state.save(ev); bestRank = score; }
      state.unbook(ev);
    }
    if (best) { state.restore(ev, best); current = bestRank; }
    else state.restore(ev, old);
  }

  // Try one-for-one substitutions at the current feasible spend. This covers
  // budget cuts where a cheaper, higher-value dropped event can replace an incumbent.
  const active = Array.from(state.assignments()).filter(a => a.status !== 'cancelled' && !a.locked && !state.world.attempts.has(a.eventId));
  const dropped = state.world.eventOrder.map(id => state.world.events.get(id)).filter((ev): ev is FestEvent => !!ev && !Array.from(state.assignments()).some(a => a.eventId === ev.id && a.status !== 'cancelled') && state.isEligibleForRecover(ev));
  let substitutions = 0;
  const substitutionLimit = state.world.events.size >= 80 ? 20 : 240;
  for (const incumbent of active) {
    if (substitutions >= substitutionLimit) break;
    const oldEv = state.world.events.get(incumbent.eventId);
    if (!oldEv) continue;
    const oldSaved = state.save(oldEv);
    for (const candidate of dropped) {
      substitutions++;
      if (substitutions > substitutionLimit) break;
      const savedCandidate = state.save(candidate);
      state.unbook(oldEv);
      state.cancel(oldEv, 'NO_SLOT', `Not retained in the selected schedule; replaced by ${candidate.id} within room, staffing and budget limits`);
      const placement = findBestPlacement(state, candidate, state.world.budget - (state.getSpend() - (savedCandidate?.assignment.cost.total ?? 0)), true, slots, venues);
      if (placement) {
        state.bookActive(candidate, placement, 'FUNDS_OR_ROOM_FREED', 'Restored within budget by replacing a lower-ranked booking');
        const score = state.getSpend() <= state.world.budget ? rank(state, reference) : [-1, -1, -Infinity, -Infinity];
        if (better(score, current)) {
          current = score;
          dropped.splice(dropped.indexOf(candidate), 1);
          break;
        }
      }
      state.restore(candidate, savedCandidate);
      state.restore(oldEv, oldSaved);
    }
  }
  // Restore a prior placement when the optimizer found no cost advantage in moving it.
  for (const ev of state.world.events.values()) {
    const previous = state.prevByEvent?.get(ev.id);
    const currentSaved = state.save(ev);
    const current = currentSaved?.assignment;
    if (!previous || !current || previous.status === 'cancelled' || current.status === 'cancelled' || previous.locked || current.locked || state.world.attempts.has(ev.id)) continue;
    if (previous.slotId === current.slotId && previous.venueId === current.venueId && sameStaff(previous.volunteerIds, current.volunteerIds)) continue;
    if (previous.slotId === null || previous.venueId === null || !slots.some(slot => slot.id === previous.slotId)) continue;
    const slot = state.world.slotMap.get(previous.slotId);
    const venue = state.world.venues.get(previous.venueId);
    const slotIds = getOccupiedSlots(state.world.slots, previous.slotId, ev.durationSlots);
    if (!slot || !venue || !slotIds || (ev.allowedSlotIds && !ev.allowedSlotIds.includes(slot.id)) || venue.capacity < ev.expectedAttendance || slotIds.some(s => venue.closedSlotIds.includes(s))) continue;
    state.unbook(ev);
    const free = !isEventBlockedAt(state, ev, slotIds) && isResourceFree(state.venueBusy, venue.id, slotIds, state.world.slotOverlaps) &&
      (ev.speakerId === undefined || isResourceFree(state.speakerBusy, ev.speakerId, slotIds, state.world.slotOverlaps));
    const overlaps = new Set(slotIds.flatMap(s => state.world.slotOverlaps.get(s) ?? [s]));
    const staffFree = previous.volunteerIds.every(id => {
      const volunteer = state.world.volunteers.get(id);
      return !!volunteer && slotIds.every(s => volunteer.availableSlotIds.includes(s)) &&
        (volunteer.maxSlots === undefined || (state.volUsage.assignedSlotCount.get(id) ?? 0) + slotIds.length <= volunteer.maxSlots) &&
        [...overlaps].every(s => !state.volUsage.busyBySlot.get(s)?.has(id));
    });
    const cost = bookingCost(state.world, ev, venue, previous.volunteerIds.length);
    if (free && staffFree && cost.total === current.cost.total) {
      state.bookActive(ev, { slot, slotIds, venue, volunteerIds: [...previous.volunteerIds], cost }, currentSaved.reasonCode ?? 'FUNDS_OR_ROOM_FREED', currentSaved.reason ?? 'Restored prior placement with equal projected cost');
    } else state.restore(ev, currentSaved);
  }
  recoverFixedSlots(state);
  return { method: 'heuristic', limitReached: substitutions >= substitutionLimit };
}
