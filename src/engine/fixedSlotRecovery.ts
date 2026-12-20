import { getUpcomingSlots, isEventBlockedAt, type BudgetState, type PlacementCand, type SavedState } from './budgetExchange.js';
import { bookingCost, cancelledCost } from './ledger.js';
import { formatInr, isResourceFree } from './plannerBudget.js';
import { compareIds } from './staffing.js';
import type { FestEvent, Slot, Volunteer } from './types.js';

interface Candidate {
  event: FestEvent;
  saved: SavedState;
}

interface Booking extends Candidate {
  placement: PlacementCand;
}

interface Choice {
  bookings: Booking[];
  priority: number;
  netCost: number;
}

function fixedGroups(state: BudgetState): Map<Slot, Candidate[]> | undefined {
  const slots = new Map(getUpcomingSlots(state.world).map(slot => [slot.id, slot]));
  const groups = new Map<Slot, Candidate[]>();
  for (const event of state.world.events.values()) {
    const saved = state.save(event);
    if (!saved || saved.assignment.locked || state.world.attempts.has(event.id)) continue;
    if (saved.assignment.status === 'cancelled' && !state.isEligibleForRecover(event)) continue;
    const slot = slots.get(event.allowedSlotIds?.at(0) ?? '');
    if (!slot && saved.assignment.status === 'cancelled' && event.allowedSlotIds?.length === 0) continue;
    if (!slot || event.allowedSlotIds?.length !== 1 || event.durationSlots !== 1 ||
        !Number.isInteger(event.priority) || state.world.slotOverlaps.get(slot.id)?.length !== 1) return;
    const group = groups.get(slot) ?? [];
    group.push({ event, saved });
    if (group.length > 8) return;
    groups.set(slot, group);
  }
  return groups;
}

function staffBySlot(state: BudgetState, groups: Map<Slot, Candidate[]>): Map<Slot, Volunteer[]> | undefined {
  const result = new Map<Slot, Volunteer[]>(Array.from(groups.keys(), slot => [slot, []]));
  for (const volunteer of [...state.world.volunteers.values()].sort((a, b) => compareIds(a.id, b.id))) {
    const free = [...groups.keys()].filter(slot => volunteer.availableSlotIds.includes(slot.id) &&
      !state.volUsage.busyBySlot.get(slot.id)?.has(volunteer.id));
    const remaining = volunteer.maxSlots === undefined ? Infinity :
      volunteer.maxSlots - (state.volUsage.assignedSlotCount.get(volunteer.id) ?? 0);
    if (remaining <= 0) continue;
    // The groups can be combined independently only if taking one shift never blocks another.
    if (remaining < free.length) return;
    for (const slot of free) result.get(slot)?.push(volunteer);
  }
  return result;
}

function slotChoices(state: BudgetState, slot: Slot, group: Candidate[], staff: Volunteer[]): Choice[] {
  const slotIds = [slot.id];
  const venues = [...state.world.venues.values()]
    .filter(v => !v.closedSlotIds.includes(slot.id) &&
      isResourceFree(state.venueBusy, v.id, slotIds, state.world.slotOverlaps))
    .sort((a, b) => a.costPerSlot - b.costPerSlot || a.capacity - b.capacity || compareIds(a.id, b.id));
  const eligible = group.filter(({event}) => !isEventBlockedAt(state, event, slotIds))
    .sort((a, b) => b.event.expectedAttendance - a.event.expectedAttendance || compareIds(a.event.id, b.event.id));
  const best = new Map<string, Choice>();
  const bookings: Booking[] = [];
  const occupied = new Set<string>();
  const speakers = new Set<string>();
  function visit(index: number, staffUsed: number, priority: number, netCost: number): void {
    const key = `${bookings.length}:${priority}`;
    const prior = best.get(key);
    if (!prior || netCost < prior.netCost) best.set(key, { bookings: [...bookings], priority, netCost });

    for (let i = index; i < eligible.length; i++) {
      const candidate = eligible.at(i)!;
      const { event, saved } = candidate;
      const nextUsed = staffUsed + event.minVolunteers;
      if (nextUsed > staff.length || (event.speakerId && speakers.has(event.speakerId))) continue;
      // Largest audiences go first. Any room fitting this audience can fit all later ones.
      const cheapest = venues.find(v => v.capacity >= event.expectedAttendance && !occupied.has(v.id));
      if (!cheapest) continue;
      const venue = venues.find(v => v.id === saved.assignment.venueId && v.costPerSlot === cheapest.costPerSlot &&
        v.capacity >= event.expectedAttendance && !occupied.has(v.id)) ?? cheapest;
      const cost = bookingCost(state.world, event, venue, event.minVolunteers);
      bookings.push({ ...candidate, placement: { slot, slotIds, venue, cost,
        volunteerIds: staff.slice(staffUsed, nextUsed).map(v => v.id) } });
      occupied.add(venue.id);
      if (event.speakerId) speakers.add(event.speakerId);
      visit(i + 1, nextUsed, priority + event.priority, netCost + cost.total - cancelledCost(state.world, event).total);
      if (event.speakerId) speakers.delete(event.speakerId);
      occupied.delete(venue.id);
      bookings.pop();
    }
  }
  visit(0, 0, 0, 0);

  // Reserve any prior crew that still fits before assigning the rest of each group.
  for (const choice of best.values()) {
    const available = new Set(staff.map(v => v.id));
    const bookings = choice.bookings.map(row => ({ ...row, placement: { ...row.placement, volunteerIds: [] as string[] } }));
    for (const row of bookings) {
      const prior = row.saved.assignment.volunteerIds;
      if (prior.length !== row.event.minVolunteers || !prior.every(id => available.has(id))) continue;
      row.placement.volunteerIds = prior;
      for (const id of prior) available.delete(id);
    }
    const remaining = [...available];
    let index = 0;
    for (const row of bookings) {
      if (row.placement.volunteerIds.length || !row.event.minVolunteers) continue;
      row.placement.volunteerIds = remaining.slice(index, index + row.event.minVolunteers);
      index += row.event.minVolunteers;
    }
    choice.bookings = bookings;
  }
  return [...best.values()];
}

function combine(groups: Choice[][], budget: number): Choice | undefined {
  let choices: Choice[] = [{ bookings: [], priority: 0, netCost: 0 }];
  let comparisons = 0;
  for (const options of groups) {
    const next = new Map<string, Choice>();
    for (const a of choices) for (const b of options) {
      if (++comparisons > 250_000) return;
      const netCost = a.netCost + b.netCost;
      const priority = a.priority + b.priority;
      const key = `${a.bookings.length + b.bookings.length}:${priority}`;
      const prior = next.get(key);
      if (!prior || netCost < prior.netCost) next.set(key, { bookings: [...a.bookings, ...b.bookings], priority, netCost });
    }
    choices = [...next.values()];
  }
  // Filter only after combining every slot. A cancellation can cost more than booking.
  return choices.filter(choice => choice.netCost <= budget)
    .sort((a, b) => b.bookings.length - a.bookings.length || b.priority - a.priority || a.netCost - b.netCost)
    .at(0);
}

/** Improve the full-size fixed-start case without making assumptions about flexible schedules. */
export function recoverFixedSlots(state: BudgetState): void {
  if (state.world.events.size > 48) return;
  const groups = fixedGroups(state);
  if (!groups?.size) return;
  const candidates = [...groups.values()].flat();
  const active = candidates.filter(({saved}) => saved.assignment.status !== 'cancelled');
  const originalPriority = active.reduce((sum, {event}) => sum + event.priority, 0);
  const originalSpend = state.getSpend();
  const cancellationCost = candidates.reduce((sum, {event}) => sum + cancelledCost(state.world, event).total, 0);
  for (const {event} of candidates) state.unbook(event);
  let winner: Choice | undefined;
  try {
    const staff = staffBySlot(state, groups);
    if (!staff) return;
    for (const [slot, group] of groups) {
      // Shared skill requirements keep crew interchangeable within this slot.
      const pool = staff.get(slot) ?? [];
      if (group.some(({event}) => event.requiredSkills?.length && (!event.minVolunteers ||
        pool.some(v => event.requiredSkills?.some(skill => !v.skills?.includes(skill)))))) return;
    }
    const baseSpend = state.getSpend() + cancellationCost;
    const choices = [...groups].map(([slot, group]) => slotChoices(state, slot, group, staff.get(slot) ?? []));
    const best = combine(choices, state.world.budget - baseSpend);
    if (!best || best.bookings.length < active.length) return;
    if (best.bookings.length === active.length && (best.priority < originalPriority ||
      (best.priority === originalPriority && best.netCost + baseSpend >= originalSpend))) return;
    winner = best;
  } finally {
    if (!winner) for (const {event, saved} of candidates) state.restore(event, saved);
  }
  const selected = new Map(winner.bookings.map(row => [row.event.id, row.placement]));
  for (const {event, saved} of candidates) {
    const old = saved.assignment;
    const placement = selected.get(event.id);
    if (!placement) {
      if (old.status === 'cancelled') state.restore(event, saved);
      else state.cancel(event, 'NO_SLOT', `Replaced ${event.id} to improve the recovered schedule within ${formatInr(state.world.budget)}`);
    } else if (old.slotId === placement.slot.id && old.venueId === placement.venue.id &&
      old.cost.total === placement.cost.total && old.volunteerIds.length === placement.volunteerIds.length &&
      old.volunteerIds.every(id => placement.volunteerIds.includes(id))) {
      state.restore(event, saved);
    } else {
      state.bookActive(event, placement, 'FUNDS_OR_ROOM_FREED',
        `Selected ${event.id} at ${placement.slot.id} in ${placement.venue.id} for ${formatInr(placement.cost.total)} in the recovered schedule`);
    }
  }
}
