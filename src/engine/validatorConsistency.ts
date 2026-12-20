import { computeLockedSpend, computeTotalSpend } from './cost.js';
import { bookingCost, cancelledCost, financialTotals, historyFields } from './ledger.js';
import { classifyEventLockAtClock, isSlotRemainingAtClock } from './slots.js';
import { classifyChangeAction, eventChanged, placementOf, sameStringSetOrderInsensitive } from './stepAccounting.js';
import { computeUnassignedVolunteers, type WorldState } from './worldState.js';
import type { Assignment, CostBreakdown, Placement, Snapshot, Violation } from './types.js';

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((val, idx) => val === b.at(idx));
}

function sameCost(a: CostBreakdown, b: CostBreakdown): boolean {
  return a.base === b.base && a.venue === b.venue && a.staff === b.staff && a.sunk === b.sunk && a.total === b.total;
}

function samePlacement(a: Placement | null, b: Placement | null): boolean {
  if (a === null || b === null) return a === b;
  return a.slotId === b.slotId && sameStringArray(a.slotIds ?? [], b.slotIds ?? []) && a.venueId === b.venueId && sameStringSetOrderInsensitive(a.volunteerIds, b.volunteerIds);
}

function assignmentAttendance(world: WorldState, a: Assignment): number {
  return a.effectiveAttendance ?? world.events.get(a.eventId)?.expectedAttendance ?? 0;
}

function assignmentPriority(world: WorldState, a: Assignment): number {
  return a.effectivePriority ?? world.events.get(a.eventId)?.priority ?? 0;
}

function canInProgressContinue(world: WorldState, prev: Assignment): boolean {
  const clock = world.clockSlotId !== null ? world.slotMap.get(world.clockSlotId) : undefined;
  const remSlots = prev.slotIds.filter((sId) => {
    const sl = world.slotMap.get(sId);
    return sl !== undefined && isSlotRemainingAtClock(sl, clock);
  });
  const event = world.events.get(prev.eventId);
  if (!event || world.cancelledEventIds.has(prev.eventId)) return false;
  const evBlocked = world.eventUnavailableSlots.get(prev.eventId);
  if (evBlocked && remSlots.some((sId) => evBlocked.has(sId))) return false;
  const venue = prev.venueId !== null ? world.venues.get(prev.venueId) : undefined;
  if (!venue || venue.capacity < event.expectedAttendance || remSlots.some((sId) => venue.closedSlotIds.includes(sId))) return false;
  if (event.speakerId !== undefined) {
    if (world.cancelledSpeakers.has(event.speakerId)) return false;
    const spkBlocked = world.speakerUnavailableSlots.get(event.speakerId);
    if (spkBlocked && remSlots.some((sId) => spkBlocked.has(sId))) return false;
  }
  if (prev.volunteerIds.length < event.minVolunteers) return false;
  const seenVols = new Set<string>();
  const skillUnion = new Set<string>();
  for (const volId of prev.volunteerIds) {
    if (seenVols.has(volId)) return false;
    seenVols.add(volId);
    const vol = world.volunteers.get(volId);
    if (!vol || remSlots.some((sId) => !vol.availableSlotIds.includes(sId))) return false;
    for (const sk of vol.skills ?? []) skillUnion.add(sk);
  }
  return !(event.requiredSkills?.some((sk) => !skillUnion.has(sk)));
}

export function getFrozenExpectedStatus(world: WorldState, prev: Assignment): 'completed' | 'in_progress' | null {
  if (prev.status === 'cancelled' || prev.slotIds.length === 0) return null;
  if (prev.status === 'completed') return 'completed';
  let lockClass: 'upcoming' | 'in_progress' | 'completed';
  try {
    lockClass = classifyEventLockAtClock(world.slotMap, prev.slotIds, world.clockSlotId);
  } catch {
    return prev.locked ? (prev.status === 'in_progress' ? 'in_progress' : 'completed') : null;
  }
  if (lockClass === 'completed') return 'completed';
  if (lockClass === 'in_progress') return canInProgressContinue(world, prev) ? 'in_progress' : null;
  return null;
}

export function validateConsistencyAndLocks(world: WorldState, snapshot: Snapshot, prevSnapshot: Snapshot | null): Violation[] {
  const violations: Violation[] = [];
  for (const eventId of world.unverifiedCompletions) {
    violations.push({ code: 'LOCKED_CHANGED', eventId, message: `Cannot confirm completion of ${eventId} before a booked event has finished` });
  }
  const expectedOrderSet = new Set(world.eventOrder);
  const seenIds = new Set<string>();
  const currByEvent = new Map<string, Assignment>();

  for (const assignment of snapshot.assignments) {
    if (seenIds.has(assignment.eventId)) {
      violations.push({ code: 'CHANGELOG_INCONSISTENT', eventId: assignment.eventId, message: `Duplicate assignment entry for event "${assignment.eventId}"` });
    }
    seenIds.add(assignment.eventId);
    currByEvent.set(assignment.eventId, assignment);
    if (!expectedOrderSet.has(assignment.eventId)) {
      violations.push({ code: 'UNKNOWN_REFERENCE', eventId: assignment.eventId, message: `Assignment references unknown event "${assignment.eventId}"` });
    }
  }
  for (const expectedId of world.eventOrder) {
    if (!seenIds.has(expectedId)) {
      violations.push({ code: 'CHANGELOG_INCONSISTENT', eventId: expectedId, message: `Missing assignment entry for event "${expectedId}"` });
    }
  }

  const prevByEvent = new Map<string, Assignment>();

  if (prevSnapshot !== null) {
    for (const prev of prevSnapshot.assignments) {
      prevByEvent.set(prev.eventId, prev);
      const curr = currByEvent.get(prev.eventId);
      const expectedStatus = getFrozenExpectedStatus(world, prev);
      if (expectedStatus === null || curr === undefined) continue;

      const unchanged =
        curr.locked === true && curr.status === expectedStatus && curr.slotId === prev.slotId &&
        curr.venueId === prev.venueId && sameStringArray(curr.slotIds, prev.slotIds) &&
        sameStringSetOrderInsensitive(curr.volunteerIds, prev.volunteerIds) && (expectedStatus === 'in_progress' || sameCost(curr.cost, prev.cost)) &&
        (expectedStatus !== 'completed' || (curr.effectiveAttendance === prev.effectiveAttendance &&
          curr.effectivePriority === prev.effectivePriority));
      if (!unchanged) {
        violations.push({
          code: 'LOCKED_CHANGED', eventId: curr.eventId,
          message: `Locked event "${curr.eventId}" was modified or unlocked (expected status "${expectedStatus}")`,
        });
      }
    }
  }

  for (const curr of snapshot.assignments) {
    const event = world.events.get(curr.eventId);
    const prev = prevByEvent.get(curr.eventId);
    const approval = world.approvedRestart;
    const last = world.attempts.get(curr.eventId)?.at(-1);
    const prior = prev?.attempts?.at(-1);
    const justStopped = last?.stoppedAt && (prior?.number !== last.number || !prior.stoppedAt);
    const needsApproval = justStopped || (prev?.status === 'cancelled' && last?.stoppedAt);
    if (approval?.eventId === curr.eventId) {
      if (!prev || prev.status !== 'cancelled' || curr.status !== 'scheduled' || last?.number !== approval.attempt ||
          approval.venueId !== curr.venueId || !sameStringArray(approval.slotIds, curr.slotIds) ||
          !sameStringArray(approval.volunteerIds, curr.volunteerIds) || approval.extraCost !== curr.cost.total - prev.cost.total ||
          approval.remainingFunds !== snapshot.remainingFunds) {
        violations.push({ code: 'LOCKED_CHANGED', eventId: curr.eventId, message: `Restart differs from approved terms for ${curr.eventId}` });
      }
    } else if (needsApproval && curr.status !== 'cancelled') {
      violations.push({ code: 'LOCKED_CHANGED', eventId: curr.eventId, message: `Missing restart approval for ${curr.eventId}` });
    }
    const fields = historyFields(world, curr);
    if (curr.incurred !== fields.incurred || curr.interrupted !== fields.interrupted || curr.recovery !== fields.recovery ||
        JSON.stringify(curr.attempts) !== JSON.stringify(fields.attempts)) {
      violations.push({ code: 'COST_MISMATCH', eventId: curr.eventId, message: `History mismatch for ${curr.eventId}` });
    }
    if (event?.initialStatus === 'completed' && (curr.status !== 'completed' || !curr.locked ||
        curr.slotId !== event.scheduledSlotId || curr.venueId !== event.scheduledVenueId ||
        curr.effectiveAttendance !== event.expectedAttendance || curr.effectivePriority !== event.priority)) {
      violations.push({ code: 'LOCKED_CHANGED', eventId: curr.eventId, message: `Completed event ${curr.eventId} differs from recorded history` });
    }
    if (curr.status === 'cancelled') {
      if (curr.slotId !== null || curr.slotIds.length > 0 || curr.venueId !== null || curr.volunteerIds.length > 0 || curr.locked) {
        violations.push({ code: 'COST_MISMATCH', eventId: curr.eventId, message: `Cancelled event "${curr.eventId}" must have null slot/venue, empty lists, and locked=false` });
      }
      if (event) {
        const expectedCost = cancelledCost(world, event);
        if (!sameCost(curr.cost, expectedCost)) {
          violations.push({ code: 'COST_MISMATCH', eventId: curr.eventId, message: `Cancelled event "${curr.eventId}" cost mismatch (expected total ${expectedCost.total}, got ${curr.cost.total})` });
        }
      }
    } else if (event && curr.venueId !== null) {
      const venue = world.venues.get(curr.venueId);
      if (venue) {
        const expectedCost = bookingCost(world, event, venue, curr.volunteerIds.length);
        if (!sameCost(curr.cost, expectedCost)) {
          violations.push({ code: 'COST_MISMATCH', eventId: curr.eventId, message: `Active event "${curr.eventId}" cost mismatch (expected total ${expectedCost.total}, got ${curr.cost.total})` });
        }
      }
    }
  }

  const expectedLockedSpend = computeLockedSpend(snapshot.assignments);
  const expectedTotalSpend = computeTotalSpend(snapshot.assignments, world.operatingCosts);
  const totals = financialTotals(world, snapshot.assignments, expectedTotalSpend);
  if (
    snapshot.incurredSpend !== totals.incurredSpend || snapshot.bookedSpend !== totals.bookedSpend ||
    snapshot.commitmentDeficit !== totals.commitmentDeficit ||
    snapshot.budget !== world.budget || snapshot.fixedOverhead !== world.operatingCosts.fixedOverhead ||
    snapshot.lockedSpend !== expectedLockedSpend || snapshot.totalSpend !== expectedTotalSpend ||
    snapshot.remainingFunds !== snapshot.budget - snapshot.totalSpend
  ) {
    violations.push({
      code: 'COST_MISMATCH',
      message: `Snapshot financials drifted (expected budget=${world.budget}, overhead=${world.operatingCosts.fixedOverhead}, locked=${expectedLockedSpend}, total=${expectedTotalSpend}, remaining=${world.budget - expectedTotalSpend})`,
    });
  }

  const expectedUnassigned = computeUnassignedVolunteers(world, snapshot.assignments);
  if (!sameStringSetOrderInsensitive(snapshot.unassignedVolunteerIds, expectedUnassigned.unassignedVolunteerIds)) {
    violations.push({ code: 'CHANGELOG_INCONSISTENT', message: 'unassignedVolunteerIds does not match schedule assignments' });
  }
  for (const slot of world.slots) {
    const actual = Reflect.get(snapshot.unassignedBySlot, slot.id) ?? [];
    const expected = Reflect.get(expectedUnassigned.unassignedBySlot, slot.id) ?? [];
    if (!sameStringSetOrderInsensitive(actual, expected)) {
      violations.push({ code: 'CHANGELOG_INCONSISTENT', message: `unassignedBySlot["${slot.id}"] does not match schedule assignments` });
      break;
    }
  }

  if (snapshot.step !== world.step || snapshot.scenarioRevision !== world.scenarioRevision ||
      snapshot.rulesVersion !== world.rulesVersion) {
    violations.push({ code:'CHANGELOG_INCONSISTENT', message:'Snapshot revision or step differs from scenario' });
  }
  const logByEvent = new Map<string, Snapshot['changeLog'][number]>();
  for (const entry of snapshot.changeLog) {
    if (!currByEvent.has(entry.eventId) || entry.cause !== (prevSnapshot ? snapshot.updateSummary : 'Initial timetable')) {
      violations.push({code:'CHANGELOG_INCONSISTENT', eventId:entry.eventId, message:'Unknown event or incorrect update cause'});
    }
    if (logByEvent.has(entry.eventId)) {
      violations.push({ code: 'CHANGELOG_INCONSISTENT', eventId: entry.eventId, message: `Duplicate changeLog entry for event "${entry.eventId}"` });
    }
    if (entry.updateId !== snapshot.updateId) {
      violations.push({
        code: 'CHANGELOG_INCONSISTENT', eventId: entry.eventId,
        message: `changeLog entry updateId "${entry.updateId ?? 'null'}" does not match snapshot updateId "${snapshot.updateId ?? 'null'}"`,
      });
    }
    if (entry.reason.trim().length === 0) {
      violations.push({ code: 'CHANGELOG_INCONSISTENT', eventId: entry.eventId, message: `Empty changeLog reason for "${entry.eventId}"` });
    }
    logByEvent.set(entry.eventId, entry);
  }

  for (const curr of snapshot.assignments) {
    const entry = logByEvent.get(curr.eventId);
    const expectedTo = placementOf(curr);
    const prev = prevSnapshot !== null ? prevByEvent.get(curr.eventId) : undefined;
    if (entry) {
      if (entry.statusBefore !== (prev?.status ?? null) || entry.statusAfter !== curr.status ||
          entry.attendanceBefore !== prev?.effectiveAttendance || entry.attendanceAfter !== curr.effectiveAttendance ||
          (!prev && entry.from !== null)) {
        violations.push({code:'CHANGELOG_INCONSISTENT', eventId:curr.eventId, message:'Change history does not match event state'});
      }
      const expectedCostBefore = prev?.cost.total ?? 0;
      const expectedCostAfter = curr.cost.total;
      const expectedCostDelta = expectedCostAfter - expectedCostBefore;
      if (
        entry.costBefore !== expectedCostBefore || entry.costAfter !== expectedCostAfter ||
        entry.costDelta !== expectedCostDelta || !entry.costBreakdownAfter ||
        !sameCost(entry.costBreakdownAfter, curr.cost) ||
        (prev ? !entry.costBreakdownBefore || !sameCost(entry.costBreakdownBefore, prev.cost) : entry.costBreakdownBefore !== null)
      ) {
        violations.push({
          code: 'COST_MISMATCH',
          eventId: curr.eventId,
          message: `changeLog cost fields mismatch for "${curr.eventId}" (expected before=${expectedCostBefore}, after=${expectedCostAfter}, delta=${expectedCostDelta})`,
        });
      }
    }
    if (prevSnapshot === null) {
      const expectedAction = curr.locked ? 'locked' : curr.status === 'cancelled' ? 'cancelled' : 'scheduled';
      if (!entry || !samePlacement(entry.to, expectedTo)) {
        violations.push({ code: 'CHANGELOG_INCONSISTENT', eventId: curr.eventId, message: `Step 0 changeLog missing or mismatched entry for "${curr.eventId}"` });
      } else if (entry.action !== expectedAction) {
        violations.push({ code: 'CHANGELOG_INCONSISTENT', eventId: curr.eventId, message: `Step 0 changeLog action mismatch for "${curr.eventId}" (expected "${expectedAction}", got "${entry.action}")` });
      }
      continue;
    }
    const expectedFrom = prev !== undefined ? placementOf(prev) : null;
    const changed = eventChanged(prev, curr);
    if (changed && (!entry || !samePlacement(entry.to, expectedTo) || !samePlacement(entry.from, expectedFrom))) {
      violations.push({ code: 'CHANGELOG_INCONSISTENT', eventId: curr.eventId, message: `Materially changed event "${curr.eventId}" missing matching from/to changeLog entry` });
    } else if (changed && entry) {
      const expectedAction = classifyChangeAction(prev, curr);
      if (entry.action !== expectedAction) {
        violations.push({ code: 'CHANGELOG_INCONSISTENT', eventId: curr.eventId, message: `changeLog action mismatch for "${curr.eventId}" (expected "${expectedAction}", got "${entry.action}")` });
      }
    } else if (!changed && entry) {
      violations.push({ code: 'CHANGELOG_INCONSISTENT', eventId: curr.eventId, message: `Unchanged event "${curr.eventId}" should not appear in changeLog` });
    }
  }

  let logCostDeltaSum = 0;
  for (const entry of snapshot.changeLog) {
    const currCost = currByEvent.get(entry.eventId)?.cost.total ?? 0;
    const prevCost = prevSnapshot !== null ? (prevByEvent.get(entry.eventId)?.cost.total ?? 0) : 0;
    logCostDeltaSum += entry.costDelta ?? (currCost - prevCost);
  }
  const overheadDelta = prevSnapshot === null ? snapshot.fixedOverhead : snapshot.fixedOverhead - prevSnapshot.fixedOverhead;
  const spendDeltaActual = prevSnapshot === null ? snapshot.totalSpend : snapshot.totalSpend - prevSnapshot.totalSpend;
  if (logCostDeltaSum + overheadDelta !== spendDeltaActual) {
    violations.push({
      code: 'COST_MISMATCH',
      message: `changeLog cost deltas (${logCostDeltaSum}) + overhead delta (${overheadDelta}) do not equal spend delta (${spendDeltaActual})`,
    });
  }

  const currServedAtt = snapshot.assignments.reduce((sum, a) => sum + (a.status === 'cancelled' ? 0 : assignmentAttendance(world, a)), 0);
  const currServedPrio = snapshot.assignments.reduce((sum, a) => sum + (a.status === 'cancelled' ? 0 : assignmentPriority(world, a)), 0);
  const prevServedAtt = prevSnapshot === null ? currServedAtt : prevSnapshot.assignments.reduce((sum, a) => sum + (a.status === 'cancelled' ? 0 : assignmentAttendance(world, a)), 0);
  const prevServedPrio = prevSnapshot === null ? currServedPrio : prevSnapshot.assignments.reduce((sum, a) => sum + (a.status === 'cancelled' ? 0 : assignmentPriority(world, a)), 0);
  const expectedKept = prevSnapshot === null
    ? snapshot.assignments.filter((a) => a.status !== 'cancelled').length
    : snapshot.assignments.filter((a) => a.disposition === 'unchanged' || a.disposition === 'restaffed').length;
  const expectedCancelledNow = prevSnapshot === null
    ? snapshot.assignments.filter((a) => a.status === 'cancelled').length
    : snapshot.assignments.filter((a) => a.disposition === 'cancelled_now').length;
  const impactOk =
    snapshot.impact.overheadDelta === (prevSnapshot ? overheadDelta : 0) &&
    snapshot.impact.budgetDelta === (prevSnapshot ? snapshot.budget - prevSnapshot.budget : 0) &&
    snapshot.impact.noEffect === (!!prevSnapshot && !snapshot.changeLog.length && !overheadDelta && snapshot.budget === prevSnapshot.budget) &&
    snapshot.impact.eventsCompletedLocked === snapshot.assignments.filter((a) => a.status === 'completed').length &&
    snapshot.impact.eventsKept === expectedKept &&
    snapshot.impact.eventsMoved === (prevSnapshot === null ? 0 : snapshot.assignments.filter((a) => a.disposition === 'moved').length) &&
    snapshot.impact.eventsCancelledNow === expectedCancelledNow &&
    snapshot.impact.eventsReinstated === (prevSnapshot === null ? 0 : snapshot.assignments.filter((a) => a.disposition === 'reinstated').length) &&
    snapshot.impact.spendDelta === (prevSnapshot === null ? 0 : snapshot.totalSpend - prevSnapshot.totalSpend) &&
    snapshot.impact.attendanceServedDelta === (prevSnapshot === null ? 0 : currServedAtt - prevServedAtt) &&
    snapshot.impact.priorityScoreDelta === (prevSnapshot === null ? 0 : currServedPrio - prevServedPrio) &&
    snapshot.impact.budgetBefore === (prevSnapshot === null ? snapshot.budget : prevSnapshot.budget) &&
    snapshot.impact.budgetAfter === snapshot.budget;
  if (!impactOk) {
    violations.push({ code: 'CHANGELOG_INCONSISTENT', message: 'Snapshot impact metrics do not reconcile with snapshot state' });
  }
  return violations;
}
