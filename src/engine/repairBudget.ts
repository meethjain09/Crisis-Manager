import {
  refillCancelledWithinBudget,
  runCrossSlotRelocationForBudget,
  runSameSlotDownsize,
  runValuePerRupeePrune,
  type BudgetState,
} from './budgetExchange.js';
import { runBudgetUnlockingRefill, runOneForTwoExchange } from './budgetOneForTwo.js';
import { optimizeBudgetSchedule } from './budgetOptimizer.js';
import {
  bookActiveAssignment,
  currentStepSpend,
  listRejectedSmallRoomsNote,
  setCancelledAssignment,
  unbookAssignment,
  type StepContext,
} from './repairState.js';
import { compareIds } from './staffing.js';
import type { FestEvent } from './types.js';

export function compareEventPriority(a: FestEvent, b: FestEvent): number {
  if (a.priority !== b.priority) return b.priority - a.priority;
  if (a.expectedAttendance !== b.expectedAttendance) return b.expectedAttendance - a.expectedAttendance;
  return compareIds(a.id, b.id);
}

export function enforceStepBudgetAndRecover(ctx: StepContext) {
  const state: BudgetState = {
    step: ctx.world.step,
    world: ctx.world,
    venueBusy: ctx.venueBusy,
    speakerBusy: ctx.speakerBusy,
    volUsage: ctx.volUsage,
    prevByEvent: ctx.prevByEvent,
    getSpend: () => currentStepSpend(ctx),
    assignments: () => ctx.assignmentsByEvent.values(),
    isEligibleForRecover: (ev) => {
      if (ctx.assignmentsByEvent.get(ev.id)?.status !== 'cancelled') return false;
      if (ctx.world.attempts.has(ev.id) || ctx.hardCancelledIds.has(ev.id) || ctx.world.cancelledEventIds.has(ev.id)) return false;
      return ev.speakerId === undefined || !ctx.world.cancelledSpeakers.has(ev.speakerId);
    },
    save: (ev) => {
      const assign = ctx.assignmentsByEvent.get(ev.id);
      if (!assign) return undefined;
      const note = ctx.causalNotes.get(ev.id);
      return {
        assignment: { ...assign, slotIds: [...assign.slotIds], volunteerIds: [...assign.volunteerIds], cost: { ...assign.cost } },
        reasonCode: note?.reasonCode,
        reason: note?.reason,
      };
    },
    restore: (ev, saved) => {
      unbookAssignment(ctx, ev);
      if (!saved) {
        ctx.causalNotes.delete(ev.id);
        return;
      }
      const a = saved.assignment;
      const note = saved.reasonCode !== undefined && saved.reason !== undefined
        ? { reasonCode: saved.reasonCode, reason: saved.reason }
        : undefined;
      if (a.status !== 'cancelled') {
        const slot = a.slotId !== null ? ctx.world.slotMap.get(a.slotId) : undefined;
        const venue = a.venueId !== null ? ctx.world.venues.get(a.venueId) : undefined;
        if (slot && venue) {
          bookActiveAssignment(ctx, ev, { slot, slotIds: a.slotIds, venue, volunteerIds: a.volunteerIds, cost: a.cost }, a.status === 'in_progress' || a.status === 'completed' ? a.status : 'scheduled', a.locked, note);
        }
      } else {
        ctx.assignmentsByEvent.set(ev.id, a);
        if (note) ctx.causalNotes.set(ev.id, note);
        else ctx.causalNotes.delete(ev.id);
      }
      if (!note) ctx.causalNotes.delete(ev.id);
    },
    bookActive: (ev, cand, reasonCode, reason) => {
      unbookAssignment(ctx, ev);
      bookActiveAssignment(ctx, ev, cand, 'scheduled', false, { reasonCode, reason });
    },
    unbook: (ev) => { unbookAssignment(ctx, ev); },
    cancel: (ev, reasonCode, reason) => setCancelledAssignment(ctx, ev, { reasonCode, reason }),
    downsizeVenue: (assign, ev, _oldVenueId, newVenue, newCost, reason) => {
      assign.venueId = newVenue.id;
      assign.cost = newCost;
      ctx.causalNotes.set(ev.id, { reasonCode: 'ROOM_DOWNSIZED_FOR_BUDGET', reason });
    },
  };

  runSameSlotDownsize(state, (ev, slotIds) => listRejectedSmallRoomsNote(ctx, ev, slotIds));
  runCrossSlotRelocationForBudget(state);
  runValuePerRupeePrune(state);
  refillCancelledWithinBudget(state, compareEventPriority, 'FUNDS_OR_ROOM_FREED', 'Reinstated');
  runBudgetUnlockingRefill(state, compareEventPriority, 'FUNDS_OR_ROOM_FREED', 'Reinstated');
  runOneForTwoExchange(state, compareEventPriority);
  return optimizeBudgetSchedule(state);
}
