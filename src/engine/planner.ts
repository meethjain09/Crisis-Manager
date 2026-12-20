import { attachHistory, financialTotals } from './ledger.js';
import {
  computeActiveEventCost,
  computeCancelledEventCost,
  computeLockedSpend,
  computeTotalSpend,
} from './cost.js';
import { bookResource, enforceInitialBudget, formatInr, type DraftEntry } from './plannerBudget.js';
import { eventDetails, placementOf } from './stepAccounting.js';
import { finalizeBudgetSearch } from './searchReport.js';
import {
  applySkillSwapAt,
  canPlaceAt,
  computeFreeVolBySlot,
  tryInitialOneHopSwap,
  type CandidatePlacement,
  type PlannerState,
} from './plannerSwaps.js';
import { getOccupiedSlots, timetableBreaks } from './slots.js';
import { ScenarioInputError } from './sanitize.js';
import { allocateVolunteersForEvent, commitVolunteers, compareIds, createVolunteerUsage } from './staffing.js';
import { validateSnapshot } from './validator.js';
import { computeUnassignedVolunteers, createInitialWorldState, type WorldState } from './worldState.js';
import type { Assignment, ChangeLogEntry, EventId, FestEvent, ReasonCode, Scenario, Snapshot } from './types.js';

function compareEventPriority(a: FestEvent, b: FestEvent): number {
  if (a.priority !== b.priority) return b.priority - a.priority;
  if (a.expectedAttendance !== b.expectedAttendance) return b.expectedAttendance - a.expectedAttendance;
  return compareIds(a.id, b.id);
}

export function buildInitialPlan(scenario: Scenario): { world: WorldState; snapshot: Snapshot } {
  for (const e of scenario.events) {
    if (e.initialStatus === 'completed' && (!e.scheduledSlotId || !e.scheduledVenueId)) {
      throw new ScenarioInputError('SCHEMA_INVALID', `Completed event ${e.id} requires scheduledSlotId and scheduledVenueId`);
    }
  }
  const world = createInitialWorldState(scenario);
  const state: PlannerState = {
    world,
    venueBusy: new Map<string, EventId>(),
    speakerBusy: new Map<string, EventId>(),
    volUsage: createVolunteerUsage(),
    draftByEvent: new Map<EventId, DraftEntry>(),
  };
  const { venueBusy, speakerBusy, volUsage, draftByEvent } = state;

  const commitDraft = (
    event: FestEvent,
    placement: CandidatePlacement,
    locked: boolean,
    reasonCode: ReasonCode,
    reason: string,
  ): void => {
    bookResource(venueBusy, placement.venue.id, placement.slotIds, event.id);
    if (event.speakerId !== undefined) bookResource(speakerBusy, event.speakerId, placement.slotIds, event.id);
    commitVolunteers(volUsage, placement.slotIds, placement.volunteerIds);
    draftByEvent.set(event.id, {
      assignment: {
        eventId: event.id,
        slotId: placement.slot.id,
        slotIds: placement.slotIds,
        venueId: placement.venue.id,
        volunteerIds: placement.volunteerIds,
        status: locked ? 'completed' : 'scheduled',
        disposition: locked ? 'locked' : 'initial',
        locked,
        cost: placement.cost,
      },
      reasonCode,
      reason,
    });
  };

  // Pass 1: honor feasible baseline placements; lock pre-completed conflicts as recorded.
  const baselineEvents = Array.from(world.events.values())
    .filter((e) => e.scheduledSlotId !== undefined && e.scheduledVenueId !== undefined)
    .sort((a, b) => {
      const aDone = a.initialStatus === 'completed' ? 0 : 1;
      const bDone = b.initialStatus === 'completed' ? 0 : 1;
      return aDone !== bDone ? aDone - bDone : compareEventPriority(a, b);
    });

  for (const event of baselineEvents) {
    if (event.scheduledSlotId === undefined || event.scheduledVenueId === undefined) continue;
    const isDone = world.explicitlyCompletedIds.has(event.id);
    const placement =
      canPlaceAt(state, event, event.scheduledSlotId, event.scheduledVenueId) ??
      applySkillSwapAt(state, event, event.scheduledSlotId, event.scheduledVenueId);
    if (!placement) {
      if (event.initialStatus === 'completed') {
        const slot = world.slotMap.get(event.scheduledSlotId);
        const slotIds = slot ? (getOccupiedSlots(world.slots, event.scheduledSlotId, event.durationSlots) ?? [event.scheduledSlotId]) : [event.scheduledSlotId];
        const venue = world.venues.get(event.scheduledVenueId);
        if (venue) bookResource(venueBusy, venue.id, slotIds, event.id);
        if (event.speakerId !== undefined) bookResource(speakerBusy, event.speakerId, slotIds, event.id);
        const volunteerIds = slot && venue ? (allocateVolunteersForEvent(world, event, slotIds, volUsage) ?? []) : [];
        if (volunteerIds.length > 0) commitVolunteers(volUsage, slotIds, volunteerIds);
        const cost = venue ? computeActiveEventCost(event, venue, volunteerIds.length, world.operatingCosts) : computeCancelledEventCost(event);
        draftByEvent.set(event.id, {
          assignment: {
            eventId: event.id, slotId: event.scheduledSlotId, slotIds, venueId: event.scheduledVenueId,
            volunteerIds, status: 'completed', disposition: 'locked', locked: true, cost,
          },
          reasonCode: 'TIMETABLE_INFEASIBLE',
          reason: `Historical record conflict for completed event ${event.id} in ${event.scheduledVenueId} — flagged for reconciliation`,
        });
      }
      continue;
    }
    const label = isDone ? 'Pre-completed' : 'Baseline scheduled';
    const reason = `${label} at ${placement.slot.id} in ${placement.venue.id} (${placement.venue.capacity} seats, ${placement.volunteerIds.length} staff, ${formatInr(placement.cost.total)})`;
    commitDraft(event, placement, isDone, isDone ? 'EVENT_COMPLETED_LOCKED' : 'INITIAL_PLAN', reason);
  }

  // Pass 2: place unscheduled or baseline-infeasible events.
  const remainingEvents = Array.from(world.events.values())
    .filter((e) => !draftByEvent.has(e.id))
    .sort(compareEventPriority);
  const failedCrossBlockers = new Set<EventId>();

  for (const event of remainingEvents) {
    const candidates: CandidatePlacement[] = [];
    for (const slot of world.slots) {
      if (event.allowedSlotIds !== undefined && !event.allowedSlotIds.includes(slot.id)) continue;
      const slotIds = getOccupiedSlots(world.slots, slot.id, event.durationSlots);
      if (!slotIds) continue;
      if (event.speakerId !== undefined) {
        if (world.cancelledSpeakers.has(event.speakerId)) break;
        const blocked = world.speakerUnavailableSlots.get(event.speakerId);
        if (blocked && slotIds.some((sId) => blocked.has(sId))) continue;
        if (slotIds.some((sId) => (world.slotOverlaps.get(sId) ?? [sId]).some((oId) => speakerBusy.has(`${event.speakerId}::${oId}`)))) continue;
      }
      const openVenues = Array.from(world.venues.values()).filter((v) =>
        v.capacity >= event.expectedAttendance &&
        slotIds.every((sId) => !v.closedSlotIds.includes(sId)) &&
        slotIds.every((sId) => (world.slotOverlaps.get(sId) ?? [sId]).every((oId) => !venueBusy.has(`${v.id}::${oId}`))),
      );
      if (openVenues.length === 0) continue;
      const volunteerIds = allocateVolunteersForEvent(world, event, slotIds, volUsage);
      if (!volunteerIds) continue;
      for (const venue of openVenues) {
        candidates.push({ slot, slotIds, venue, volunteerIds, cost: computeActiveEventCost(event, venue, volunteerIds.length, world.operatingCosts) });
      }
    }
    candidates.sort((a, b) => {
      const aKeep = a.slot.id === event.scheduledSlotId ? 0 : 1;
      const bKeep = b.slot.id === event.scheduledSlotId ? 0 : 1;
      if (aKeep !== bKeep) return aKeep - bKeep;
      if (a.venue.capacity !== b.venue.capacity) return a.venue.capacity - b.venue.capacity;
      if (a.cost.total !== b.cost.total) return a.cost.total - b.cost.total;
      if (a.slot.index !== b.slot.index) return a.slot.index - b.slot.index;
      return compareIds(a.venue.id, b.venue.id);
    });
    const hadBaseline = event.scheduledSlotId !== undefined || event.scheduledVenueId !== undefined;
    const chosen = candidates.at(0);
    if (chosen) {
      const reason = hadBaseline
        ? `Repaired infeasible baseline (${event.scheduledSlotId ?? 'none'} / ${event.scheduledVenueId ?? 'none'}) -> ${chosen.slot.id} in ${chosen.venue.id} (${chosen.venue.capacity} seats, ${chosen.volunteerIds.length} staff, ${formatInr(chosen.cost.total)})`
        : `Scheduled at ${chosen.slot.id} in ${chosen.venue.id} (${chosen.venue.capacity} seats, ${chosen.volunteerIds.length} staff, ${formatInr(chosen.cost.total)})`;
      commitDraft(event, chosen, false, hadBaseline ? 'TIMETABLE_INFEASIBLE' : 'INITIAL_PLAN', reason);
      failedCrossBlockers.clear();
      continue;
    }

    const orderedSlots = [...world.slots].sort((a, b) => (a.id === event.scheduledSlotId ? 0 : 1) - (b.id === event.scheduledSlotId ? 0 : 1) || a.index - b.index);
    const orderedVenues = Array.from(world.venues.values()).sort((a, b) => a.capacity - b.capacity || a.costPerSlot - b.costPerSlot || compareIds(a.id, b.id));
    let swapped: CandidatePlacement | null = null;
    for (const slot of orderedSlots) {
      if (swapped) break;
      for (const venue of orderedVenues) {
        swapped = applySkillSwapAt(state, event, slot.id, venue.id);
        if (swapped) break;
      }
    }
    if (swapped) {
      commitDraft(event, swapped, false, 'INITIAL_PLAN', `Scheduled via volunteer skill swap at ${swapped.slot.id} in ${swapped.venue.id} (${formatInr(swapped.cost.total)})`);
      failedCrossBlockers.clear();
      continue;
    }
    let hopPlaced: CandidatePlacement | null = null;
    const freeVolBySlot = computeFreeVolBySlot(state);
    for (const slot of orderedSlots) {
      hopPlaced = tryInitialOneHopSwap(state, event, slot.id, freeVolBySlot, failedCrossBlockers);
      if (hopPlaced) break;
    }
    if (hopPlaced) {
      commitDraft(event, hopPlaced, false, 'CHAIN_SWAPPED', `Scheduled via 1-hop room swap at ${hopPlaced.slot.id} in ${hopPlaced.venue.id} (${formatInr(hopPlaced.cost.total)})`);
      failedCrossBlockers.clear();
      continue;
    }
    draftByEvent.set(event.id, {
      assignment: { eventId: event.id, slotId: null, slotIds: [], venueId: null, volunteerIds: [], status: 'cancelled', disposition: 'initial', locked: false, cost: computeCancelledEventCost(event) },
      reasonCode: hadBaseline ? 'TIMETABLE_INFEASIBLE' : 'NO_SLOT',
      reason: `No feasible slot/venue/staff combination found for ${event.id} (${event.expectedAttendance} attendees, ${event.minVolunteers} staff)`,
    });
  }

  // Pass 3: downsizing, cross-slot relocation, pruning, refill, and 1-for-2 exchange.
  const search = enforceInitialBudget(world, draftByEvent, venueBusy, speakerBusy, volUsage);

  const assignments: Assignment[] = [];
  const changeLog: ChangeLogEntry[] = [];
  for (const eventId of world.eventOrder) {
    const draft = draftByEvent.get(eventId);
    if (!draft) continue;
    const a = draft.assignment;
    const ev = world.events.get(eventId);
    if (ev) {
      a.effectiveAttendance = ev.expectedAttendance;
      a.effectivePriority = ev.priority;
    }
    assignments.push(a);
    changeLog.push({
      ...eventDetails(undefined, a, 'Initial timetable'),
      updateId: null,
      eventId: a.eventId,
      action: a.locked ? 'locked' : a.status === 'cancelled' ? 'cancelled' : 'scheduled',
      from: null,
      to: placementOf(a),
      reasonCode: draft.reasonCode,
      reason: draft.reason + timetableBreaks(world.slotMap, a.slotIds),
      costBefore: 0,
      costAfter: a.cost.total,
      costDelta: a.cost.total,
    });
  }

  attachHistory(world, assignments);
  const totalSpend = computeTotalSpend(assignments, world.operatingCosts);
  const lockedSpend = computeLockedSpend(assignments);
  const { unassignedVolunteerIds, unassignedBySlot } = computeUnassignedVolunteers(world, assignments);

  const snapshot: Snapshot = {
    scenarioRevision: world.scenarioRevision, rulesVersion: world.rulesVersion,
    step: 0,
    updateId: null,
    updateSummary: 'Step 0 initial feasible plan',
    clockSlotId: null,
    budget: world.budget,
    fixedOverhead: world.operatingCosts.fixedOverhead,
    ...financialTotals(world, assignments, totalSpend),
    lockedSpend,
    totalSpend,
    remainingFunds: world.budget - totalSpend,
    assignments,
    unassignedVolunteerIds,
    unassignedBySlot,
    changeLog,
    impact: {
      budgetBefore: world.budget,
      budgetAfter: world.budget,
      eventsCompletedLocked: assignments.filter((a) => a.status === 'completed').length,
      eventsKept: assignments.filter((a) => a.status !== 'cancelled').length,
      eventsMoved: 0,
      eventsCancelledNow: assignments.filter((a) => a.status === 'cancelled').length,
      eventsReinstated: 0,
      overheadDelta: 0, budgetDelta: 0, noEffect: false,
      spendDelta: 0,
      attendanceServedDelta: 0,
      priorityScoreDelta: 0,
    },
    validation: { valid: true, violations: [] },
  };
  snapshot.validation = validateSnapshot(world, snapshot, null);
  snapshot.search = finalizeBudgetSearch(snapshot, search);
  if (!snapshot.validation.valid) snapshot.updateSummary = 'Step 0 schedule is unresolved under the current constraints';
  return { world, snapshot };
}
