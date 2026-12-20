import {
  refillCancelledWithinBudget,
  runCrossSlotRelocationForBudget,
  runSameSlotDownsize,
  runValuePerRupeePrune,
  type BudgetState,
} from './budgetExchange.js';
import { runBudgetUnlockingRefill, runOneForTwoExchange } from './budgetOneForTwo.js';
import { optimizeBudgetSchedule } from './budgetOptimizer.js';
import { computeCancelledEventCost, computeTotalSpend } from './cost.js';
import { commitVolunteers, compareIds, releaseVolunteers } from './staffing.js';
import type { VolunteerUsage } from './staffing.js';
import type { Assignment, EventId, FestEvent, ReasonCode, SlotId } from './types.js';
import type { WorldState } from './worldState.js';

export interface DraftEntry {
  assignment: Assignment;
  reasonCode: ReasonCode;
  reason: string;
}

export function formatInr(amount: number): string {
  const rounded = Math.round(amount);
  const digits = String(Math.abs(rounded));
  const prefix = rounded < 0 ? '-' : '';
  if (digits.length <= 3) return `INR ${prefix}${digits}`;
  const tail = digits.slice(-3);
  let head = digits.slice(0, -3);
  let grouped = tail;
  while (head.length > 2) {
    grouped = `${head.slice(-2)},${grouped}`;
    head = head.slice(0, -2);
  }
  return `INR ${prefix}${head},${grouped}`;
}

export function bookingKey(resourceId: string, slotId: SlotId): string {
  return `${resourceId}::${slotId}`;
}

export function bookResource(map: Map<string, EventId>, resourceId: string, slotIds: readonly SlotId[], eventId: EventId): void {
  for (const sId of slotIds) map.set(bookingKey(resourceId, sId), eventId);
}

export function releaseResource(map: Map<string, EventId>, resourceId: string, slotIds: readonly SlotId[]): void {
  for (const sId of slotIds) map.delete(bookingKey(resourceId, sId));
}

export function isResourceFree(
  map: ReadonlyMap<string, EventId>,
  resourceId: string,
  slotIds: readonly SlotId[],
  slotOverlaps?: ReadonlyMap<SlotId, readonly SlotId[]>,
  ignoreEventId?: EventId,
): boolean {
  const len = slotIds.length;
  for (let i = 0; i < len; i++) {
    const sId = slotIds.at(i);
    if (sId === undefined) continue;
    const overlap = slotOverlaps?.get(sId);
    if (!overlap || overlap.length === 1) {
      const checkId = overlap ? overlap.at(0) : sId;
      if (checkId !== undefined) {
        const owner = map.get(`${resourceId}::${checkId}`);
        if (owner !== undefined && owner !== ignoreEventId) return false;
      }
      continue;
    }
    for (let j = 0; j < overlap.length; j++) {
      const checkId = overlap.at(j);
      if (checkId === undefined) continue;
      const owner = map.get(`${resourceId}::${checkId}`);
      if (owner !== undefined && owner !== ignoreEventId) return false;
    }
  }
  return true;
}

function currentSpend(draftByEvent: ReadonlyMap<EventId, DraftEntry>, world: WorldState): number {
  const assignments: Pick<Assignment, 'cost'>[] = [];
  for (const entry of draftByEvent.values()) assignments.push(entry.assignment);
  return computeTotalSpend(assignments, world.operatingCosts);
}

function compareInitialPriority(a: FestEvent, b: FestEvent): number {
  if (a.priority !== b.priority) return b.priority - a.priority;
  if (a.expectedAttendance !== b.expectedAttendance) return b.expectedAttendance - a.expectedAttendance;
  return compareIds(a.id, b.id);
}

export function enforceInitialBudget(
  world: WorldState,
  draftByEvent: Map<EventId, DraftEntry>,
  venueBusy: Map<string, EventId>,
  speakerBusy: Map<string, EventId>,
  volUsage: VolunteerUsage,
) {
  const unbookDraft = (ev: FestEvent): void => {
    const entry = draftByEvent.get(ev.id);
    if (!entry) return;
    if (entry.assignment.status !== 'cancelled') {
      if (entry.assignment.venueId !== null) releaseResource(venueBusy, entry.assignment.venueId, entry.assignment.slotIds);
      if (ev.speakerId !== undefined) releaseResource(speakerBusy, ev.speakerId, entry.assignment.slotIds);
      releaseVolunteers(volUsage, entry.assignment.slotIds, entry.assignment.volunteerIds);
    }
    draftByEvent.delete(ev.id);
  };

  const state: BudgetState = {
    step: 0,
    world,
    venueBusy,
    speakerBusy,
    volUsage,
    getSpend: () => currentSpend(draftByEvent, world),
    assignments: function* () { for (const entry of draftByEvent.values()) yield entry.assignment; },
    isEligibleForRecover: (ev) => {
      if (draftByEvent.get(ev.id)?.assignment.status !== 'cancelled') return false;
      if (world.cancelledEventIds.has(ev.id) || world.cancelledSpeakers.has(ev.speakerId ?? '')) return false;
      return ev.speakerId === undefined || !world.cancelledSpeakers.has(ev.speakerId);
    },
    save: (ev) => {
      const entry = draftByEvent.get(ev.id);
      if (!entry) return undefined;
      return { assignment: { ...entry.assignment, slotIds: [...entry.assignment.slotIds], volunteerIds: [...entry.assignment.volunteerIds], cost: { ...entry.assignment.cost } }, reasonCode: entry.reasonCode, reason: entry.reason };
    },
    restore: (ev, saved) => {
      unbookDraft(ev);
      if (!saved) return;
      const a = saved.assignment;
      if (a.status !== 'cancelled' && a.venueId !== null) {
        bookResource(venueBusy, a.venueId, a.slotIds, ev.id);
        if (ev.speakerId !== undefined) bookResource(speakerBusy, ev.speakerId, a.slotIds, ev.id);
        commitVolunteers(volUsage, a.slotIds, a.volunteerIds);
      }
      draftByEvent.set(ev.id, { assignment: a, reasonCode: saved.reasonCode ?? 'INITIAL_PLAN', reason: saved.reason ?? '' });
    },
    bookActive: (ev, cand, reasonCode, reason) => {
      unbookDraft(ev);
      bookResource(venueBusy, cand.venue.id, cand.slotIds, ev.id);
      if (ev.speakerId !== undefined) bookResource(speakerBusy, ev.speakerId, cand.slotIds, ev.id);
      commitVolunteers(volUsage, cand.slotIds, cand.volunteerIds);
      draftByEvent.set(ev.id, {
        assignment: { eventId: ev.id, slotId: cand.slot.id, slotIds: [...cand.slotIds], venueId: cand.venue.id, volunteerIds: [...cand.volunteerIds], status: 'scheduled', disposition: 'initial', locked: false, cost: cand.cost },
        reasonCode,
        reason,
      });
    },
    unbook: unbookDraft,
    cancel: (ev, reasonCode, reason) => {
      unbookDraft(ev);
      draftByEvent.set(ev.id, {
        assignment: { eventId: ev.id, slotId: null, slotIds: [], venueId: null, volunteerIds: [], status: 'cancelled', disposition: 'initial', locked: false, cost: computeCancelledEventCost(ev) },
        reasonCode,
        reason,
      });
    },
    downsizeVenue: (assign, ev, _oldVenueId, newVenue, newCost, reason) => {
      assign.venueId = newVenue.id;
      assign.cost = newCost;
      const entry = draftByEvent.get(ev.id);
      if (entry) { entry.reasonCode = 'ROOM_DOWNSIZED_FOR_BUDGET'; entry.reason = reason; }
    },
  };

  runSameSlotDownsize(state);
  runCrossSlotRelocationForBudget(state);
  runValuePerRupeePrune(state);
  refillCancelledWithinBudget(state, compareInitialPriority, 'INITIAL_PLAN', 'Scheduled');
  runBudgetUnlockingRefill(state, compareInitialPriority, 'INITIAL_PLAN', 'Scheduled');
  runOneForTwoExchange(state, compareInitialPriority);
  return optimizeBudgetSchedule(state);
}
