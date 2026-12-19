import {
  computeActiveEventCost,
  computeCancelledEventCost,
  computeLockedSpend,
  computeTotalSpend,
} from './cost.js';
import {
  bookResource,
  enforceInitialBudget,
  formatInr,
  isResourceFree,
  type DraftEntry,
} from './plannerBudget.js';
import { computeRubricScore } from './scorer.js';
import { getOccupiedSlots } from './slots.js';
import { allocateVolunteersForEvent, commitVolunteers, createVolunteerUsage } from './staffing.js';
import { validateSnapshot } from './validator.js';
import { computeUnassignedVolunteers, createInitialWorldState, type WorldState } from './worldState.js';
import type {
  Assignment,
  ChangeLogEntry,
  CostBreakdown,
  EventId,
  FestEvent,
  ReasonCode,
  Scenario,
  Slot,
  SlotId,
  Snapshot,
  Venue,
  VenueId,
  VolunteerId,
} from './types.js';

interface CandidatePlacement {
  slot: Slot;
  slotIds: SlotId[];
  venue: Venue;
  volunteerIds: VolunteerId[];
  cost: CostBreakdown;
}

function compareEventPriority(a: FestEvent, b: FestEvent): number {
  if (a.priority !== b.priority) return b.priority - a.priority;
  if (a.expectedAttendance !== b.expectedAttendance) return b.expectedAttendance - a.expectedAttendance;
  return a.id.localeCompare(b.id);
}

export function buildInitialPlan(scenario: Scenario): { world: WorldState; snapshot: Snapshot } {
  const world = createInitialWorldState(scenario);
  const venueBusy = new Map<string, EventId>();
  const speakerBusy = new Map<string, EventId>();
  const volUsage = createVolunteerUsage();
  const draftByEvent = new Map<EventId, DraftEntry>();

  const canPlaceAt = (event: FestEvent, startSlotId: SlotId, venueId: VenueId): CandidatePlacement | null => {
    if (event.allowedSlotIds !== undefined && !event.allowedSlotIds.includes(startSlotId)) return null;
    const slot = world.slotMap.get(startSlotId);
    if (!slot) return null;
    const slotIds = getOccupiedSlots(world.slots, startSlotId, event.durationSlots);
    if (slotIds === null) return null;
    const venue = world.venues.get(venueId);
    if (!venue || venue.capacity < event.expectedAttendance) return null;
    if (slotIds.some((sId) => venue.closedSlotIds.includes(sId))) return null;
    if (!isResourceFree(venueBusy, venue.id, slotIds)) return null;

    if (event.speakerId !== undefined) {
      if (world.cancelledSpeakers.has(event.speakerId)) return null;
      const blocked = world.speakerUnavailableSlots.get(event.speakerId);
      if (blocked && slotIds.some((sId) => blocked.has(sId))) return null;
      if (!isResourceFree(speakerBusy, event.speakerId, slotIds)) return null;
    }

    const volunteerIds = allocateVolunteersForEvent(world, event, slotIds, volUsage);
    if (volunteerIds === null) return null;
    const cost = computeActiveEventCost(event, venue, volunteerIds.length, world.operatingCosts);
    return { slot, slotIds, venue, volunteerIds, cost };
  };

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

  // Pass 1: honor feasible baseline timetable placements.
  const baselineEvents = Array.from(world.events.values())
    .filter((e) => e.scheduledSlotId !== undefined && e.scheduledVenueId !== undefined)
    .sort((a, b) => {
      const aDone = a.initialStatus === 'completed' ? 0 : 1;
      const bDone = b.initialStatus === 'completed' ? 0 : 1;
      return aDone !== bDone ? aDone - bDone : compareEventPriority(a, b);
    });

  for (const event of baselineEvents) {
    if (event.scheduledSlotId === undefined || event.scheduledVenueId === undefined) continue;
    const placement = canPlaceAt(event, event.scheduledSlotId, event.scheduledVenueId);
    if (!placement) continue;
    const isDone = world.explicitlyCompletedIds.has(event.id);
    const label = isDone ? 'Pre-completed' : 'Baseline scheduled';
    const reason = `${label} at ${placement.slot.id} in ${placement.venue.id} (${placement.venue.capacity} seats, ${placement.volunteerIds.length} staff, ${formatInr(placement.cost.total)})`;
    commitDraft(event, placement, isDone, isDone ? 'EVENT_COMPLETED_LOCKED' : 'INITIAL_PLAN', reason);
  }

  // Pass 2: place unscheduled or baseline-infeasible events.
  const remainingEvents = Array.from(world.events.values())
    .filter((e) => !draftByEvent.has(e.id))
    .sort(compareEventPriority);

  for (const event of remainingEvents) {
    const candidates: CandidatePlacement[] = [];
    for (const slot of world.slots) {
      for (const venue of world.venues.values()) {
        const candidate = canPlaceAt(event, slot.id, venue.id);
        if (candidate) candidates.push(candidate);
      }
    }
    candidates.sort((a, b) => {
      const aKeep = a.slot.id === event.scheduledSlotId ? 0 : 1;
      const bKeep = b.slot.id === event.scheduledSlotId ? 0 : 1;
      if (aKeep !== bKeep) return aKeep - bKeep;
      if (a.venue.capacity !== b.venue.capacity) return a.venue.capacity - b.venue.capacity;
      if (a.cost.total !== b.cost.total) return a.cost.total - b.cost.total;
      if (a.slot.index !== b.slot.index) return a.slot.index - b.slot.index;
      return a.venue.id.localeCompare(b.venue.id);
    });
    const hadBaseline = event.scheduledSlotId !== undefined || event.scheduledVenueId !== undefined;
    const chosen = candidates.at(0);
    if (chosen) {
      const reason = hadBaseline
        ? `Repaired infeasible baseline (${event.scheduledSlotId ?? 'none'} / ${event.scheduledVenueId ?? 'none'}) -> ${chosen.slot.id} in ${chosen.venue.id} (${chosen.venue.capacity} seats, ${chosen.volunteerIds.length} staff, ${formatInr(chosen.cost.total)})`
        : `Scheduled at ${chosen.slot.id} in ${chosen.venue.id} (${chosen.venue.capacity} seats, ${chosen.volunteerIds.length} staff, ${formatInr(chosen.cost.total)})`;
      commitDraft(event, chosen, false, hadBaseline ? 'TIMETABLE_INFEASIBLE' : 'INITIAL_PLAN', reason);
    } else {
      draftByEvent.set(event.id, {
        assignment: {
          eventId: event.id,
          slotId: null,
          slotIds: [],
          venueId: null,
          volunteerIds: [],
          status: 'cancelled',
          disposition: 'initial',
          locked: false,
          cost: computeCancelledEventCost(event),
        },
        reasonCode: hadBaseline ? 'TIMETABLE_INFEASIBLE' : 'NO_SLOT',
        reason: `No feasible slot/venue/staff combination found for ${event.id} (${event.expectedAttendance} attendees, ${event.minVolunteers} staff)`,
      });
    }
  }

  // Pass 3: room downsizing then value-per-rupee pruning.
  enforceInitialBudget(world, draftByEvent, venueBusy, speakerBusy, volUsage);

  const assignments: Assignment[] = [];
  const changeLog: ChangeLogEntry[] = [];
  for (const eventId of world.eventOrder) {
    const draft = draftByEvent.get(eventId);
    if (!draft) continue;
    const a = draft.assignment;
    assignments.push(a);
    changeLog.push({
      updateId: null,
      eventId: a.eventId,
      action: a.locked ? 'locked' : a.status === 'cancelled' ? 'cancelled' : 'scheduled',
      from: null,
      to: a.status === 'cancelled' ? null : { slotId: a.slotId, venueId: a.venueId, volunteerIds: a.volunteerIds },
      reasonCode: draft.reasonCode,
      reason: draft.reason,
    });
  }

  const totalSpend = computeTotalSpend(assignments, world.operatingCosts);
  const lockedSpend = computeLockedSpend(assignments);
  const { unassignedVolunteerIds, unassignedBySlot } = computeUnassignedVolunteers(world, assignments);

  const snapshot: Snapshot = {
    step: 0,
    updateId: null,
    updateSummary: 'Step 0 initial feasible plan',
    clockSlotId: null,
    budget: world.budget,
    fixedOverhead: world.operatingCosts.fixedOverhead,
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
      eventsCompletedLocked: assignments.filter((a) => a.locked).length,
      eventsKept: assignments.filter((a) => a.status !== 'cancelled').length,
      eventsMoved: 0,
      eventsCancelledNow: assignments.filter((a) => a.status === 'cancelled').length,
      eventsReinstated: 0,
      spendDelta: 0,
      attendanceServedDelta: 0,
      priorityScoreDelta: 0,
    },
    validation: { valid: true, violations: [] },
    score: { completedEvents: 0, budgetEfficiency: 0, resourceAllocation: 0, disruptionAdaptation: 0, consistency: 0, total: 0 },
  };
  snapshot.validation = validateSnapshot(world, snapshot, null);
  snapshot.score = computeRubricScore(world, snapshot, null);
  return { world, snapshot };
}
