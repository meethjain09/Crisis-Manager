import { isResourceFree } from './plannerBudget.js';
import type { CausalNote, StepContext } from './repairState.js';
import { isSlotBeforeClock, isSlotRemainingAtClock } from './slots.js';
import type { Assignment, FestEvent, Slot, SlotId } from './types.js';

export function formatSlotTime(slotMap: ReadonlyMap<SlotId, Slot>, slotId: SlotId): string {
  const s = slotMap.get(slotId);
  return s ? `${slotId} (Day ${s.day} ${s.start}–${s.end})` : slotId;
}

export function checkPreviousStillValid(
  ctx: StepContext,
  event: FestEvent,
  prev: Assignment,
  checkRemainingOnly = false,
): CausalNote | null {
  if (prev.slotId === null || prev.venueId === null) {
    return { reasonCode: 'NO_SLOT', reason: 'Missing previous slot or venue' };
  }
  if (!checkRemainingOnly) {
    if (ctx.world.clockSlotId !== null && isSlotBeforeClock(ctx.world.slotMap, prev.slotId, ctx.world.clockSlotId)) {
      return { reasonCode: 'NO_SLOT', reason: `Previous slot ${prev.slotId} is before clock ${ctx.world.clockSlotId}` };
    }
    if (event.allowedSlotIds !== undefined && !event.allowedSlotIds.includes(prev.slotId)) {
      return { reasonCode: 'NO_SLOT', reason: `Previous slot ${prev.slotId} is no longer in allowedSlotIds` };
    }
  }

  const clock = ctx.world.clockSlotId !== null ? ctx.world.slotMap.get(ctx.world.clockSlotId) : undefined;
  const remaining = checkRemainingOnly
    ? prev.slotIds.filter((sId) => {
        const sl = ctx.world.slotMap.get(sId);
        return sl !== undefined && isSlotRemainingAtClock(sl, clock);
      })
    : prev.slotIds;
  const checkSlots = remaining.length > 0 ? remaining : prev.slotIds;
  const firstSlot = checkSlots.at(0) ?? prev.slotId;

  const venue = ctx.world.venues.get(prev.venueId);
  if (!venue) {
    return {
      reasonCode: 'VENUE_CLOSED',
      reason: `Venue ${prev.venueId} no longer exists during ${formatSlotTime(ctx.world.slotMap, firstSlot)}`,
    };
  }
  if (venue.capacity < event.expectedAttendance) {
    return {
      reasonCode: 'ATTENDANCE_CHANGED',
      reason: `Attendance rose to ${event.expectedAttendance}, exceeding venue ${venue.id} capacity ${venue.capacity} during ${formatSlotTime(ctx.world.slotMap, firstSlot)}`,
    };
  }
  const closedHit = checkSlots.find((sId) => venue.closedSlotIds.includes(sId));
  if (closedHit !== undefined) {
    return {
      reasonCode: 'VENUE_CLOSED',
      reason: `Venue ${venue.id} closed during ${formatSlotTime(ctx.world.slotMap, closedHit)}`,
    };
  }
  if (!isResourceFree(ctx.venueBusy, venue.id, checkSlots, ctx.world.slotOverlaps)) {
    return {
      reasonCode: 'VENUE_CLOSED',
      reason: `Venue ${venue.id} occupied by a locked event during ${formatSlotTime(ctx.world.slotMap, firstSlot)}`,
    };
  }

  const evBlocked = ctx.world.eventUnavailableSlots.get(event.id);
  const evHit = evBlocked ? checkSlots.find((sId) => evBlocked.has(sId)) : undefined;
  if (evHit !== undefined) {
    return {
      reasonCode: 'SPEAKER_CANCELLED',
      reason: `Speaker ${event.speakerId ?? event.id} unavailable during ${formatSlotTime(ctx.world.slotMap, evHit)}`,
    };
  }
  if (event.speakerId !== undefined) {
    const spkBlocked = ctx.world.speakerUnavailableSlots.get(event.speakerId);
    const spkHit = spkBlocked ? checkSlots.find((sId) => spkBlocked.has(sId)) : undefined;
    if (spkHit !== undefined) {
      return {
        reasonCode: 'SPEAKER_CANCELLED',
        reason: `Speaker ${event.speakerId} unavailable during ${formatSlotTime(ctx.world.slotMap, spkHit)}`,
      };
    }
    if (!isResourceFree(ctx.speakerBusy, event.speakerId, checkSlots, ctx.world.slotOverlaps)) {
      return {
        reasonCode: 'SPEAKER_CANCELLED',
        reason: `Speaker ${event.speakerId} occupied by a locked event during ${formatSlotTime(ctx.world.slotMap, firstSlot)}`,
      };
    }
  }

  if (prev.volunteerIds.length < event.minVolunteers) {
    return {
      reasonCode: 'VOLUNTEER_UNAVAILABLE',
      reason: `Staff count ${prev.volunteerIds.length} below required ${event.minVolunteers} during ${formatSlotTime(ctx.world.slotMap, firstSlot)}`,
    };
  }

  const skillUnion = new Set<string>();
  const seenVols = new Set<string>();
  for (const volId of prev.volunteerIds) {
    if (seenVols.has(volId)) {
      return {
        reasonCode: 'VOLUNTEER_UNAVAILABLE',
        reason: `Duplicate volunteer ${volId} during ${formatSlotTime(ctx.world.slotMap, firstSlot)}`,
      };
    }
    seenVols.add(volId);
    const vol = ctx.world.volunteers.get(volId);
    if (!vol) {
      return {
        reasonCode: 'VOLUNTEER_UNAVAILABLE',
        reason: `Volunteer ${volId} no longer exists during ${formatSlotTime(ctx.world.slotMap, firstSlot)}`,
      };
    }
    const missingSlot = checkSlots.find((sId) => !vol.availableSlotIds.includes(sId));
    if (missingSlot !== undefined) {
      return {
        reasonCode: 'VOLUNTEER_UNAVAILABLE',
        reason: `Volunteer ${volId} unavailable during ${formatSlotTime(ctx.world.slotMap, missingSlot)}`,
      };
    }
    const busyHit = checkSlots.find((sId) =>
      (ctx.world.slotOverlaps.get(sId) ?? [sId]).some((oId) => ctx.volUsage.busyBySlot.get(oId)?.has(volId)),
    );
    if (busyHit !== undefined) {
      return {
        reasonCode: 'VOLUNTEER_UNAVAILABLE',
        reason: `Volunteer ${volId} busy in locked event during ${formatSlotTime(ctx.world.slotMap, busyHit)}`,
      };
    }
    const used = ctx.volUsage.assignedSlotCount.get(volId) ?? 0;
    if (vol.maxSlots !== undefined && used + prev.slotIds.length > vol.maxSlots) {
      return {
        reasonCode: 'VOLUNTEER_UNAVAILABLE',
        reason: `Volunteer ${volId} exceeds maxSlots (${vol.maxSlots}) during ${formatSlotTime(ctx.world.slotMap, firstSlot)}`,
      };
    }
    for (const sk of vol.skills ?? []) skillUnion.add(sk);
  }

  const missingSkill = event.requiredSkills?.find((sk) => !skillUnion.has(sk));
  if (missingSkill !== undefined) {
    return {
      reasonCode: 'NO_STAFF',
      reason: `Assigned staff missing skill "${missingSkill}" during ${formatSlotTime(ctx.world.slotMap, firstSlot)}`,
    };
  }
  return null;
}
