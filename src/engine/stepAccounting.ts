import { formatInr } from './plannerBudget.js';
import { timetableBreaks } from './slots.js';
import type { CausalNote } from './repairState.js';
import type {
  Assignment,
  ChangeAction,
  ChangeLogEntry,
  FestEvent,
  Placement,
  UpdateId,
} from './types.js';
import type { WorldState } from './worldState.js';

export function placementOf(assignment: Assignment): Placement | null {
  if (assignment.status === 'cancelled') return null;
  return {
    slotId: assignment.slotId,
    slotIds: [...assignment.slotIds],
    venueId: assignment.venueId,
    volunteerIds: [...assignment.volunteerIds],
  };
}

export function sameStringSetOrderInsensitive(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  if (a.every((val, idx) => val === b.at(idx))) return true;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((val, idx) => val === sb.at(idx));
}

export function eventChanged(prev: Assignment | undefined, curr: Assignment): boolean {
  return !prev || prev.status !== curr.status || prev.locked !== curr.locked ||
    prev.venueId !== curr.venueId || prev.slotId !== curr.slotId ||
    prev.slotIds.length !== curr.slotIds.length || prev.slotIds.some((s,i) => curr.slotIds.at(i) !== s) ||
    prev.effectiveAttendance !== curr.effectiveAttendance ||
    !sameStringSetOrderInsensitive(prev.volunteerIds, curr.volunteerIds) ||
    prev.cost.total !== curr.cost.total || prev.cost.base !== curr.cost.base ||
    prev.cost.staff !== curr.cost.staff || prev.cost.sunk !== curr.cost.sunk || prev.cost.venue !== curr.cost.venue;
}

export function eventDetails(prev: Assignment | undefined, curr: Assignment, cause: string) {
  return {
    cause, statusBefore: prev?.status ?? null, statusAfter: curr.status,
    attendanceBefore: prev?.effectiveAttendance, attendanceAfter: curr.effectiveAttendance,
    costBreakdownBefore: prev ? { ...prev.cost } : null, costBreakdownAfter: { ...curr.cost },
  };
}

export function classifyChangeAction(prev: Assignment | undefined, curr: Assignment): ChangeAction {
  if (curr.locked) return 'locked';
  if (curr.status === 'cancelled') return 'cancelled';
  if (prev === undefined) return 'scheduled';
  if (prev.status === 'cancelled') return 'reinstated';
  if (prev.slotId !== curr.slotId && prev.venueId !== curr.venueId) return 'moved_slot_and_venue';
  if (prev.slotId !== curr.slotId) return 'moved_slot';
  if (prev.venueId !== curr.venueId) return 'moved_venue';
  if (!sameStringSetOrderInsensitive(prev.volunteerIds, curr.volunteerIds)) return 'restaffed';
  if (prev.effectiveAttendance !== curr.effectiveAttendance) return 'attendance_updated';
  return 'cost_updated';
}

export function buildReconciledChangeLogEntry(params: {
  updateId: UpdateId | null;
  cause: string;
  event: FestEvent;
  prev: Assignment | undefined;
  curr: Assignment;
  world: WorldState;
  note: CausalNote | undefined;
}): ChangeLogEntry {
  const { updateId, event, prev, curr, world, note } = params;
  const action = classifyChangeAction(prev, curr);
  const costBefore = prev?.cost.total ?? 0;
  const costAfter = curr.cost.total;
  const costDelta = costAfter - costBefore;
  const reasonCode = note?.reasonCode ?? (action === 'cost_updated' ? 'COST_CHANGED' :
    action === 'attendance_updated' ? 'ATTENDANCE_CHANGED' : action === 'locked' ? 'EVENT_COMPLETED_LOCKED' : 'INITIAL_PLAN');

  let reason: string;
  if (prev !== undefined && prev.status !== 'cancelled' && action === 'cancelled') {
    const netSaving = costBefore - costAfter;
    if (reasonCode === 'OVER_BUDGET') {
      reason = `Cancelled priority-${event.priority} event saving ${formatInr(netSaving)} (${formatInr(costBefore)} -> ${formatInr(costAfter)}) to stay within ${formatInr(world.budget)} budget`;
    } else {
      const base = note?.reason ?? `Cancelled ${event.id}`;
      reason = netSaving < 0
        ? `${base} (cancellation charge ${formatInr(costAfter)}, increase ${formatInr(-netSaving)})`
        : netSaving > 0 && !base.includes('saving INR')
        ? `${base} (saving ${formatInr(netSaving)})`
        : base;
    }
  } else if (prev !== undefined && reasonCode === 'ROOM_DOWNSIZED_FOR_BUDGET' && costBefore > costAfter) {
    const rejIdx = note?.reason.indexOf('; rejected smaller room') ?? -1;
    const suffix = rejIdx >= 0 && note ? note.reason.slice(rejIdx) : '';
    reason = `Downsized room from ${prev.venueId ?? 'prior'} to ${curr.venueId ?? 'new'} saving ${formatInr(costBefore - costAfter)} within ${formatInr(world.budget)} budget${suffix}`;
  } else {
    reason = note?.reason ?? params.cause;
  }

  return {
    ...eventDetails(prev, curr, params.cause),
    updateId,
    eventId: event.id,
    action,
    from: prev !== undefined ? placementOf(prev) : null,
    to: placementOf(curr),
    reasonCode,
    reason: reason + timetableBreaks(world.slotMap, curr.slotIds),
    costBefore,
    costAfter,
    costDelta,
  };
}
