import { applyApproval, matchApproval, proposeRestarts } from './restart.js';
import { computeLockedSpend, computeTotalSpend } from './cost.js';
import { attachHistory, bookingCost, financialTotals, recordWork } from './ledger.js';
import { buildInitialPlan } from './planner.js';
import { bookActiveAssignment, setCancelledAssignment, type CausalNote, type StepContext } from './repairState.js';
import { runStepRepair } from './repair.js';
import { scenarioRevision } from './revision.js';
import { finalizeBudgetSearch } from './searchReport.js';
import { classifyEventLockAtClock, isClockAtOrAfter, isSlotRemainingAtClock } from './slots.js';
import { createVolunteerUsage } from './staffing.js';
import { buildReconciledChangeLogEntry, eventChanged, sameStringSetOrderInsensitive } from './stepAccounting.js';
import { checkPreviousStillValid, formatSlotTime } from './updateChecks.js';
import { validateSnapshot } from './validator.js';
import { getFrozenExpectedStatus } from './validatorConsistency.js';
import { applyUpdateToWorldState, computeUnassignedVolunteers, createInitialWorldState, describeUpdate, type WorldState } from './worldState.js';
import type { Assignment, ChangeLogEntry, EventId, Scenario, Snapshot, SolveResult, Update } from './types.js';

function servedTotals(world: WorldState, assignments: readonly Assignment[]): { att: number; prio: number } {
  let att = 0;
  let prio = 0;
  for (const a of assignments) {
    if (a.status === 'cancelled') continue;
    const ev = world.events.get(a.eventId);
    att += a.effectiveAttendance ?? ev?.expectedAttendance ?? 0;
    prio += a.effectivePriority ?? ev?.priority ?? 0;
  }
  return { att, prio };
}

function advanceWorldForUpdate(prevWorld: WorldState, prevSnap: Snapshot | undefined, update: Update): WorldState {
  let nextClockSlotId = prevWorld.clockSlotId;
  if (update.type !== 'RESTART_APPROVE' && update.atSlotId !== null) {
    const updSlot = prevWorld.slotMap.get(update.atSlotId);
    const prevClock = prevWorld.clockSlotId !== null ? prevWorld.slotMap.get(prevWorld.clockSlotId) : undefined;
    if (updSlot && (prevClock === undefined || isClockAtOrAfter(updSlot, prevClock))) nextClockSlotId = updSlot.id;
  }
  const completedBeforeUpdate = new Set<EventId>();
  if (prevSnap) {
    for (const prev of prevSnap.assignments) {
      if (prev.status === 'cancelled') continue;
      const done = prev.status === 'completed' || prevWorld.explicitlyCompletedIds.has(prev.eventId) ||
        (prev.slotIds.length > 0 && classifyEventLockAtClock(prevWorld.slotMap, prev.slotIds, nextClockSlotId) === 'completed');
      if (done) completedBeforeUpdate.add(prev.eventId);
    }
  }
  const next = applyUpdateToWorldState(prevWorld, update, completedBeforeUpdate);
  if (prevSnap && update.type === 'RESTART_APPROVE') next.approvedRestart = matchApproval(prevSnap, update);
  for (const a of prevSnap?.assignments ?? []) {
    if (a.status === 'cancelled') {
      const event = prevWorld.events.get(a.eventId);
      if (event && !prevWorld.attempts.has(a.eventId) && !prevWorld.deposits.has(a.eventId) && a.cost.sunk > 0) {
        next.deposits.set(a.eventId, Math.min(a.cost.sunk, event.baseCost));
      }
      continue;
    }
    if (a.status === 'completed') continue;
    const stopped = !completedBeforeUpdate.has(a.eventId) &&
      classifyEventLockAtClock(next.slotMap, a.slotIds, next.clockSlotId) === 'in_progress' &&
      getFrozenExpectedStatus(next, a) === null;
    recordWork(prevWorld, next, a, stopped ? describeUpdate(update, next.clockSlotId) : undefined);
  }
  return next;
}

function processSingleUpdate(
  prevWorld: WorldState,
  prevSnap: Snapshot,
  update: Update,
  lastCancelCauseByEvent: Map<EventId, CausalNote>,
): { world: WorldState; snapshot: Snapshot } {
  const nextWorld = advanceWorldForUpdate(prevWorld, prevSnap, update);
  const prevByEvent = new Map(prevSnap.assignments.map((a) => [a.eventId, a]));
  const ctx: StepContext = {
    world: nextWorld,
    prevSnapshot: prevSnap,
    prevByEvent,
    assignmentsByEvent: new Map(),
    causalNotes: new Map(),
    venueBusy: new Map(),
    speakerBusy: new Map(),
    volUsage: createVolunteerUsage(),
    brokenEventIds: [],
    hardCancelledIds: new Set(),
  };

  for (const [id, shifts] of nextWorld.interruptedShifts) ctx.volUsage.assignedSlotCount.set(id, shifts.size);

  // Step A: lock frozen events first.
  for (const prev of prevSnap.assignments) {
    const frozenStatus = getFrozenExpectedStatus(nextWorld, prev);
    if (frozenStatus === null) continue;
    const ev = nextWorld.events.get(prev.eventId);
    const venue = prev.venueId !== null ? nextWorld.venues.get(prev.venueId) : undefined;
    const slot = prev.slotId !== null ? nextWorld.slotMap.get(prev.slotId) : undefined;
    if (!ev || !venue || !slot) continue;
    const cost = bookingCost(nextWorld, ev, venue, prev.volunteerIds.length);
    const note: CausalNote | undefined = cost.total !== prev.cost.total
      ? { reasonCode: 'COST_CHANGED', reason: `Repriced unstarted slots for ${ev.id} from INR ${prev.cost.total} to INR ${cost.total}` }
      : prev.locked
      ? undefined
      : { reasonCode: 'EVENT_COMPLETED_LOCKED', reason: `Event locked as ${frozenStatus} at clock ${nextWorld.clockSlotId ?? 'start'}` };
    bookActiveAssignment(ctx, ev, { slot, slotIds: [...prev.slotIds], venue, volunteerIds: [...prev.volunteerIds], cost }, frozenStatus, true, note);
  }

  // Step B: classify remaining events in deterministic eventOrder.
  for (const eventId of nextWorld.eventOrder) {
    if (ctx.assignmentsByEvent.has(eventId)) continue;
    const event = nextWorld.events.get(eventId);
    if (!event) continue;
    const prev = prevByEvent.get(eventId);
    const speakerDead = event.speakerId !== undefined && nextWorld.cancelledSpeakers.has(event.speakerId);
    const wasRunning =
      prev !== undefined && prev.status !== 'cancelled' && prev.slotIds.length > 0 &&
      classifyEventLockAtClock(nextWorld.slotMap, prev.slotIds, nextWorld.clockSlotId) === 'in_progress';
    if (nextWorld.cancelledEventIds.has(eventId) || speakerDead) {
      ctx.hardCancelledIds.add(eventId);
      if (prev && prev.status !== 'cancelled') {
        ctx.brokenEventIds.push(eventId);
        const isSpeaker = update.type === 'SPEAKER_CANCEL' || speakerDead;
        const clockSlot = nextWorld.clockSlotId !== null ? nextWorld.slotMap.get(nextWorld.clockSlotId) : undefined;
        const remWindow = wasRunning
          ? prev.slotIds
              .filter((sId) => {
                const sl = nextWorld.slotMap.get(sId);
                return sl !== undefined && isSlotRemainingAtClock(sl, clockSlot);
              })
              .map((sId) => formatSlotTime(nextWorld.slotMap, sId))
              .join(', ')
          : '';
        const base = isSpeaker ? `Speaker ${event.speakerId ?? ''} cancelled for ${eventId}` : `Event ${eventId} cancelled by update ${update.id}`;
        ctx.causalNotes.set(eventId, {
          reasonCode: isSpeaker ? 'SPEAKER_CANCELLED' : 'MANUAL_CANCEL',
          reason: wasRunning ? `Interrupted running event ${eventId} (${remWindow || 'remaining slots'}): ${base}` : base,
        });
      } else {
        const cause = lastCancelCauseByEvent.get(eventId) ?? { reasonCode: 'MANUAL_CANCEL', reason: 'Remains cancelled' };
        setCancelledAssignment(ctx, event, cause, 'cancelled_prev');
      }
      continue;
    }
    if (prev === undefined) {
      ctx.brokenEventIds.push(eventId);
      ctx.causalNotes.set(eventId, { reasonCode: 'EVENT_ADDED', reason: `New event ${eventId} added by update ${update.id}` });
      continue;
    }
    if (prev.status === 'cancelled') {
      const cause = lastCancelCauseByEvent.get(eventId) ?? { reasonCode: 'MANUAL_CANCEL', reason: 'Previously cancelled' };
      setCancelledAssignment(ctx, event, cause, 'cancelled_prev');
      continue;
    }
    const invalidCause = checkPreviousStillValid(ctx, event, prev, wasRunning);
    if (wasRunning) {
      ctx.hardCancelledIds.add(eventId);
      ctx.brokenEventIds.push(eventId);
      ctx.causalNotes.set(eventId, {
        reasonCode: invalidCause?.reasonCode ?? 'NO_SLOT',
        reason: `Interrupted running event ${eventId}: ${invalidCause?.reason ?? 'remaining slots unavailable'}`,
      });
      continue;
    }
    if (invalidCause !== null) {
      ctx.brokenEventIds.push(eventId);
      ctx.causalNotes.set(eventId, invalidCause);
      continue;
    }
    const venue = prev.venueId !== null ? nextWorld.venues.get(prev.venueId) : undefined;
    const slot = prev.slotId !== null ? nextWorld.slotMap.get(prev.slotId) : undefined;
    if (!venue || !slot) {
      ctx.brokenEventIds.push(eventId);
      continue;
    }
    const cost = bookingCost(nextWorld, event, venue, prev.volunteerIds.length);
    const note: CausalNote | undefined = cost.total !== prev.cost.total
      ? { reasonCode: 'COST_CHANGED', reason: `Updated event cost INR ${prev.cost.total} -> INR ${cost.total}` }
      : undefined;
    bookActiveAssignment(ctx, event, { slot, slotIds: prev.slotIds, venue, volunteerIds: prev.volunteerIds, cost }, 'scheduled', false, note);
  }

  // Step C: run 6-rung repair + budget enforcement + recovery.
  const approval = update.type === 'RESTART_APPROVE';
  const accepted = approval && applyApproval(ctx);
  const search = !approval ? runStepRepair(ctx) : { method: 'heuristic' as const, limitReached: false };

  // Step D: build exact 1:1 assignments, disposition, changeLog, and impact.
  const assignments: Assignment[] = [];
  const changeLog: ChangeLogEntry[] = [];
  const updateSummary = approval && !accepted
    ? `${update.id} rejected stale or duplicate restart. Review the current proposal.`
    : describeUpdate(update, nextWorld.clockSlotId, prevWorld.budget);
  for (const eventId of nextWorld.eventOrder) {
    const curr = ctx.assignmentsByEvent.get(eventId);
    if (!curr) continue;
    const prev = prevByEvent.get(eventId);

    if (curr.locked) curr.disposition = 'locked';
    else if (curr.status === 'cancelled') curr.disposition = prev === undefined || prev.status !== 'cancelled' ? 'cancelled_now' : 'cancelled_prev';
    else if (prev === undefined) curr.disposition = 'added';
    else if (prev.status === 'cancelled') curr.disposition = 'reinstated';
    else if (prev.slotId !== curr.slotId || prev.venueId !== curr.venueId) curr.disposition = 'moved';
    else if (!sameStringSetOrderInsensitive(prev.volunteerIds, curr.volunteerIds)) curr.disposition = 'restaffed';
    else curr.disposition = 'unchanged';

    const evMeta = nextWorld.events.get(eventId);
    if (evMeta) {
      if (curr.status === 'completed' && prev !== undefined) {
        curr.effectiveAttendance = prev.effectiveAttendance ?? evMeta.expectedAttendance;
        curr.effectivePriority = prev.effectivePriority ?? evMeta.priority;
      } else {
        curr.effectiveAttendance = evMeta.expectedAttendance;
        curr.effectivePriority = evMeta.priority;
      }
    }
    assignments.push(curr);
    if (curr.status !== 'cancelled') lastCancelCauseByEvent.delete(eventId);
    if (eventChanged(prev, curr)) {
      const ev = nextWorld.events.get(eventId);
      if (ev) {
        const entry = buildReconciledChangeLogEntry({
          updateId: update.id, cause: updateSummary, event: ev, prev, curr,
          world: nextWorld, note: ctx.causalNotes.get(eventId),
        });
        if (curr.status === 'cancelled') lastCancelCauseByEvent.set(eventId, { reasonCode: entry.reasonCode, reason: entry.reason });
        changeLog.push(entry);
      }
    }
  }

  attachHistory(nextWorld, assignments);
  const totalSpend = computeTotalSpend(assignments, nextWorld.operatingCosts);
  const lockedSpend = computeLockedSpend(assignments);
  const { unassignedVolunteerIds, unassignedBySlot } = computeUnassignedVolunteers(nextWorld, assignments);
  const prevTotals = servedTotals(prevWorld, prevSnap.assignments);
  const currTotals = servedTotals(nextWorld, assignments);

  const snapshot: Snapshot = {
    step: nextWorld.step,
    updateId: update.id,
    updateSummary,
    scenarioRevision: nextWorld.scenarioRevision, rulesVersion: nextWorld.rulesVersion,
    clockSlotId: nextWorld.clockSlotId,
    budget: nextWorld.budget,
    fixedOverhead: nextWorld.operatingCosts.fixedOverhead,
    ...financialTotals(nextWorld, assignments, totalSpend),
    lockedSpend,
    totalSpend,
    remainingFunds: nextWorld.budget - totalSpend,
    assignments,
    unassignedVolunteerIds,
    unassignedBySlot,
    changeLog,
    impact: {
      overheadDelta: nextWorld.operatingCosts.fixedOverhead - prevSnap.fixedOverhead,
      budgetDelta: nextWorld.budget - prevSnap.budget,
      noEffect: !changeLog.length && nextWorld.budget === prevSnap.budget &&
        nextWorld.operatingCosts.fixedOverhead === prevSnap.fixedOverhead,
      budgetBefore: prevSnap.budget,
      budgetAfter: nextWorld.budget,
      eventsCompletedLocked: assignments.filter((a) => a.status === 'completed').length,
      eventsKept: assignments.filter((a) => a.disposition === 'unchanged' || a.disposition === 'restaffed').length,
      eventsMoved: assignments.filter((a) => a.disposition === 'moved').length,
      eventsCancelledNow: assignments.filter((a) => a.disposition === 'cancelled_now').length,
      eventsReinstated: assignments.filter((a) => a.disposition === 'reinstated').length,
      spendDelta: totalSpend - prevSnap.totalSpend,
      attendanceServedDelta: currTotals.att - prevTotals.att,
      priorityScoreDelta: currTotals.prio - prevTotals.prio,
    },
    validation: { valid: true, violations: [] },
  };
  snapshot.validation = validateSnapshot(nextWorld, snapshot, prevSnap);
  snapshot.search = finalizeBudgetSearch(snapshot, search);
  if (accepted && !snapshot.validation.valid) throw new Error('Restart failed validation. Review the current schedule.');
  if (assignments.some(a => a.recovery === 'approval')) snapshot.restartProposals = proposeRestarts(nextWorld, snapshot);
  return { world: nextWorld, snapshot };
}

export function buildStepWorlds(scenario: Scenario, result: SolveResult): WorldState[] {
  const initial = createInitialWorldState(scenario);
  if (scenarioRevision(scenario) !== result.scenarioRevision || initial.rulesVersion !== result.rulesVersion) {
    throw new Error('Result revision does not match the scenario or current rules.');
  }
  for (const a of result.snapshots[0]?.assignments ?? []) if (a.status === 'completed') recordWork(initial, initial, a);
  const worlds: WorldState[] = [initial];
  for (let idx = 0; idx < scenario.updates.length; idx++) {
    const prevWorld = worlds.at(-1);
    const update = scenario.updates.at(idx);
    if (!prevWorld || !update) continue;
    worlds.push(advanceWorldForUpdate(prevWorld, result.snapshots.at(idx), update));
  }
  return worlds;
}

export function solveScenario(scenario: Scenario): SolveResult {
  const { world: w0, snapshot: snap0 } = buildInitialPlan(scenario);
  const lastCancelCauseByEvent = new Map<EventId, CausalNote>();
  for (const entry of snap0.changeLog) {
    if (entry.action === 'cancelled') {
      lastCancelCauseByEvent.set(entry.eventId, { reasonCode: entry.reasonCode, reason: entry.reason });
    }
  }
  const snapshots: Snapshot[] = [snap0];
  let prevWorld = w0;
  let prevSnap = snap0;
  for (const update of scenario.updates) {
    const next = processSingleUpdate(prevWorld, prevSnap, update, lastCancelCauseByEvent);
    snapshots.push(next.snapshot);
    prevWorld = next.world;
    prevSnap = next.snapshot;
  }
  return { scenarioRevision: prevWorld.scenarioRevision, rulesVersion: w0.rulesVersion, scenarioName: scenario.name, snapshots, final: snapshots.at(-1) ?? snap0 };
}
