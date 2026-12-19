import { computeActiveEventCost, computeLockedSpend, computeTotalSpend } from './cost.js';
import { buildInitialPlan } from './planner.js';
import { isResourceFree } from './plannerBudget.js';
import { bookActiveAssignment, setCancelledAssignment, type CausalNote, type StepContext } from './repairState.js';
import { runStepRepair } from './repair.js';
import { classifyEventLockAtClock, isClockAtOrAfter, isSlotBeforeClock } from './slots.js';
import { createVolunteerUsage } from './staffing.js';
import { buildReconciledChangeLogEntry, sameStringSetOrderInsensitive } from './stepAccounting.js';
import { validateSnapshot } from './validator.js';
import { getFrozenExpectedStatus } from './validatorConsistency.js';
import { applyUpdateToWorldState, computeUnassignedVolunteers, describeUpdate, type WorldState } from './worldState.js';
import type { Assignment, ChangeLogEntry, EventId, FestEvent, Scenario, Snapshot, SolveResult, Update } from './types.js';

function checkPreviousStillValid(ctx: StepContext, event: FestEvent, prev: Assignment): CausalNote | null {
  if (prev.slotId === null || prev.venueId === null) return { reasonCode: 'NO_SLOT', reason: 'Missing previous slot or venue' };
  if (ctx.world.clockSlotId !== null && isSlotBeforeClock(ctx.world.slotMap, prev.slotId, ctx.world.clockSlotId)) {
    return { reasonCode: 'NO_SLOT', reason: `Previous slot ${prev.slotId} is before clock ${ctx.world.clockSlotId}` };
  }
  if (event.allowedSlotIds !== undefined && !event.allowedSlotIds.includes(prev.slotId)) {
    return { reasonCode: 'NO_SLOT', reason: `Previous slot ${prev.slotId} is no longer in allowedSlotIds` };
  }
  const venue = ctx.world.venues.get(prev.venueId);
  if (!venue) return { reasonCode: 'VENUE_CLOSED', reason: `Venue ${prev.venueId} no longer exists` };
  if (venue.capacity < event.expectedAttendance) {
    return { reasonCode: 'ATTENDANCE_CHANGED', reason: `Attendance rose to ${event.expectedAttendance}, exceeding ${venue.id} capacity ${venue.capacity}` };
  }
  const closedHit = prev.slotIds.find((sId) => venue.closedSlotIds.includes(sId));
  if (closedHit !== undefined) return { reasonCode: 'VENUE_CLOSED', reason: `Venue ${venue.id} closed in slot ${closedHit}` };
  if (!isResourceFree(ctx.venueBusy, venue.id, prev.slotIds, ctx.world.slotOverlaps)) return { reasonCode: 'VENUE_CLOSED', reason: `Venue ${venue.id} occupied by a locked event` };

  const evBlocked = ctx.world.eventUnavailableSlots.get(event.id);
  if (evBlocked && prev.slotIds.some((sId) => evBlocked.has(sId))) {
    return { reasonCode: 'SPEAKER_CANCELLED', reason: `Event ${event.id} speaker unavailable in assigned slots` };
  }
  if (event.speakerId !== undefined) {
    const spkBlocked = ctx.world.speakerUnavailableSlots.get(event.speakerId);
    if (spkBlocked && prev.slotIds.some((sId) => spkBlocked.has(sId))) {
      return { reasonCode: 'SPEAKER_CANCELLED', reason: `Speaker ${event.speakerId} unavailable in assigned slots` };
    }
    if (!isResourceFree(ctx.speakerBusy, event.speakerId, prev.slotIds, ctx.world.slotOverlaps)) {
      return { reasonCode: 'SPEAKER_CANCELLED', reason: `Speaker ${event.speakerId} occupied by a locked event` };
    }
  }
  if (prev.volunteerIds.length < event.minVolunteers) {
    return { reasonCode: 'VOLUNTEER_UNAVAILABLE', reason: `Staff count ${prev.volunteerIds.length} below required ${event.minVolunteers}` };
  }

  const skillUnion = new Set<string>();
  const seenVols = new Set<string>();
  for (const volId of prev.volunteerIds) {
    if (seenVols.has(volId)) return { reasonCode: 'VOLUNTEER_UNAVAILABLE', reason: `Duplicate volunteer ${volId}` };
    seenVols.add(volId);
    const vol = ctx.world.volunteers.get(volId);
    if (!vol) return { reasonCode: 'VOLUNTEER_UNAVAILABLE', reason: `Volunteer ${volId} no longer exists` };
    const missingSlot = prev.slotIds.find((sId) => !vol.availableSlotIds.includes(sId));
    if (missingSlot !== undefined) return { reasonCode: 'VOLUNTEER_UNAVAILABLE', reason: `Volunteer ${volId} unavailable in ${missingSlot}` };
    const busyHit = prev.slotIds.find((sId) =>
      (ctx.world.slotOverlaps.get(sId) ?? [sId]).some((oId) => ctx.volUsage.busyBySlot.get(oId)?.has(volId)),
    );
    if (busyHit !== undefined) return { reasonCode: 'VOLUNTEER_UNAVAILABLE', reason: `Volunteer ${volId} busy in locked event at ${busyHit}` };
    const used = ctx.volUsage.assignedSlotCount.get(volId) ?? 0;
    if (vol.maxSlots !== undefined && used + prev.slotIds.length > vol.maxSlots) {
      return { reasonCode: 'VOLUNTEER_UNAVAILABLE', reason: `Volunteer ${volId} exceeds maxSlots (${vol.maxSlots})` };
    }
    for (const sk of vol.skills ?? []) skillUnion.add(sk);
  }
  const missingSkill = event.requiredSkills?.find((sk) => !skillUnion.has(sk));
  if (missingSkill !== undefined) return { reasonCode: 'NO_STAFF', reason: `Assigned staff missing skill "${missingSkill}"` };
  return null;
}

function servedTotals(world: WorldState, assignments: readonly Assignment[]): { att: number; prio: number } {
  let att = 0;
  let prio = 0;
  for (const a of assignments) {
    if (a.status === 'cancelled') continue;
    const ev = world.events.get(a.eventId);
    if (!ev) continue;
    att += ev.expectedAttendance;
    prio += ev.priority;
  }
  return { att, prio };
}

function processSingleUpdate(
  prevWorld: WorldState,
  prevSnap: Snapshot,
  update: Update,
  lastCancelCauseByEvent: Map<EventId, CausalNote>,
): { world: WorldState; snapshot: Snapshot } {
  let nextClockSlotId = prevWorld.clockSlotId;
  if (update.atSlotId !== null) {
    const updSlot = prevWorld.slotMap.get(update.atSlotId);
    const prevClock = prevWorld.clockSlotId !== null ? prevWorld.slotMap.get(prevWorld.clockSlotId) : undefined;
    if (updSlot && (prevClock === undefined || isClockAtOrAfter(updSlot, prevClock))) nextClockSlotId = updSlot.id;
  }
  const completedBeforeUpdate = new Set<EventId>();
  for (const prev of prevSnap.assignments) {
    if (prev.status === 'cancelled') continue;
    const done = prev.status === 'completed' || prevWorld.explicitlyCompletedIds.has(prev.eventId) ||
      (prev.slotIds.length > 0 && classifyEventLockAtClock(prevWorld.slotMap, prev.slotIds, nextClockSlotId) === 'completed');
    if (done) completedBeforeUpdate.add(prev.eventId);
  }
  const nextWorld = applyUpdateToWorldState(prevWorld, update, completedBeforeUpdate);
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

  // Step A: lock frozen events first.
  for (const prev of prevSnap.assignments) {
    const frozenStatus = getFrozenExpectedStatus(nextWorld, prev);
    if (frozenStatus === null) continue;
    const ev = nextWorld.events.get(prev.eventId);
    const venue = prev.venueId !== null ? nextWorld.venues.get(prev.venueId) : undefined;
    const slot = prev.slotId !== null ? nextWorld.slotMap.get(prev.slotId) : undefined;
    if (!ev || !venue || !slot) continue;
    const note: CausalNote | undefined = prev.locked
      ? undefined
      : { reasonCode: 'EVENT_COMPLETED_LOCKED', reason: `Event locked as ${frozenStatus} at clock ${nextWorld.clockSlotId ?? 'start'}` };
    bookActiveAssignment(ctx, ev, { slot, slotIds: prev.slotIds, venue, volunteerIds: prev.volunteerIds, cost: { ...prev.cost } }, frozenStatus, true, note);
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
        const base = isSpeaker ? `Speaker ${event.speakerId ?? ''} cancelled for ${eventId}` : `Event ${eventId} cancelled by update ${update.id}`;
        ctx.causalNotes.set(eventId, {
          reasonCode: isSpeaker ? 'SPEAKER_CANCELLED' : 'MANUAL_CANCEL',
          reason: wasRunning ? `Interrupted running event ${eventId}: ${base}` : base,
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
    const invalidCause = checkPreviousStillValid(ctx, event, prev);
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
    const cost = computeActiveEventCost(event, venue, prev.volunteerIds.length, nextWorld.operatingCosts);
    const note: CausalNote | undefined = cost.total !== prev.cost.total
      ? { reasonCode: 'COST_CHANGED', reason: `Updated event cost INR ${prev.cost.total} -> INR ${cost.total}` }
      : undefined;
    bookActiveAssignment(ctx, event, { slot, slotIds: prev.slotIds, venue, volunteerIds: prev.volunteerIds, cost }, 'scheduled', false, note);
  }

  // Step C: run 6-rung repair + budget enforcement + recovery.
  runStepRepair(ctx);

  // Step D: build exact 1:1 assignments, disposition, changeLog, and impact.
  const assignments: Assignment[] = [];
  const changeLog: ChangeLogEntry[] = [];
  for (const eventId of nextWorld.eventOrder) {
    const curr = ctx.assignmentsByEvent.get(eventId);
    if (!curr) continue;
    const prev = prevByEvent.get(eventId);
    const changed =
      prev === undefined || prev.status !== curr.status || prev.slotId !== curr.slotId ||
      prev.venueId !== curr.venueId || !sameStringSetOrderInsensitive(prev.volunteerIds, curr.volunteerIds) ||
      prev.locked !== curr.locked || prev.cost.total !== curr.cost.total;

    if (curr.locked) curr.disposition = 'locked';
    else if (curr.status === 'cancelled') curr.disposition = prev === undefined || prev.status !== 'cancelled' ? 'cancelled_now' : 'cancelled_prev';
    else if (prev === undefined) curr.disposition = 'added';
    else if (prev.status === 'cancelled') curr.disposition = 'reinstated';
    else if (prev.slotId !== curr.slotId || prev.venueId !== curr.venueId) curr.disposition = 'moved';
    else if (!sameStringSetOrderInsensitive(prev.volunteerIds, curr.volunteerIds)) curr.disposition = 'restaffed';
    else curr.disposition = 'unchanged';

    assignments.push(curr);
    if (curr.status !== 'cancelled') lastCancelCauseByEvent.delete(eventId);
    if (changed) {
      const ev = nextWorld.events.get(eventId);
      if (ev) {
        const entry = buildReconciledChangeLogEntry({
          updateId: update.id, event: ev, prev, curr,
          world: nextWorld, note: ctx.causalNotes.get(eventId),
        });
        if (curr.status === 'cancelled') lastCancelCauseByEvent.set(eventId, { reasonCode: entry.reasonCode, reason: entry.reason });
        changeLog.push(entry);
      }
    }
  }

  const totalSpend = computeTotalSpend(assignments, nextWorld.operatingCosts);
  const lockedSpend = computeLockedSpend(assignments);
  const { unassignedVolunteerIds, unassignedBySlot } = computeUnassignedVolunteers(nextWorld, assignments);
  const prevTotals = servedTotals(prevWorld, prevSnap.assignments);
  const currTotals = servedTotals(nextWorld, assignments);

  const snapshot: Snapshot = {
    step: nextWorld.step,
    updateId: update.id,
    updateSummary: describeUpdate(update, nextWorld.clockSlotId),
    clockSlotId: nextWorld.clockSlotId,
    budget: nextWorld.budget,
    fixedOverhead: nextWorld.operatingCosts.fixedOverhead,
    lockedSpend,
    totalSpend,
    remainingFunds: nextWorld.budget - totalSpend,
    assignments,
    unassignedVolunteerIds,
    unassignedBySlot,
    changeLog,
    impact: {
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
  return { world: nextWorld, snapshot };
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
  return { scenarioName: scenario.name, snapshots, final: snapshots.at(-1) ?? snap0 };
}
