import { isSlotBeforeClock, isSlotRemainingAtClock } from './slots.js';
import type { Assignment, FestEvent, Slot, Venue, Violation } from './types.js';
import type { WorldState } from './worldState.js';

function overlapsSet(slotIds: readonly string[], blocked: ReadonlySet<string> | undefined): boolean {
  if (!blocked) return false;
  return slotIds.some((sId) => blocked.has(sId));
}

export function validateAssignmentResources(params: {
  world: WorldState;
  assignment: Assignment;
  event: FestEvent;
  venue: Venue | undefined;
  startSlot: Slot | undefined;
  isFrozen: boolean;
  isStepZero: boolean;
  violations: Violation[];
}): void {
  const { world, assignment, event, venue, startSlot, isFrozen, isStepZero, violations } = params;

  // Always check structural capacity, minimum staffing, duplicate/unknown staff, and required skills
  // on every non-cancelled assignment (including frozen completed/in_progress records).
  const effAtt = assignment.status === 'completed'
    ? (assignment.effectiveAttendance ?? event.expectedAttendance)
    : event.expectedAttendance;
  if (venue && venue.capacity < effAtt) {
    violations.push({
      code: 'CAPACITY',
      eventId: assignment.eventId,
      message: `Venue "${venue.id}" capacity ${venue.capacity} is below attendance ${effAtt} for "${event.id}"`,
    });
  }

  if (assignment.volunteerIds.length < event.minVolunteers) {
    violations.push({
      code: 'UNDERSTAFFED',
      eventId: assignment.eventId,
      message: `Event "${event.id}" has ${assignment.volunteerIds.length} volunteers (requires ${event.minVolunteers})`,
    });
  }

  const seenVols = new Set<string>();
  const skillUnion = new Set<string>();
  const knownVols: { id: string; availableSlotIds: string[] }[] = [];
  for (const volId of assignment.volunteerIds) {
    if (seenVols.has(volId)) {
      violations.push({
        code: 'VOLUNTEER_DOUBLE_BOOKED',
        eventId: assignment.eventId,
        message: `Volunteer "${volId}" assigned more than once to event "${event.id}"`,
      });
      continue;
    }
    seenVols.add(volId);
    const vol = world.volunteers.get(volId);
    if (!vol) {
      violations.push({
        code: 'UNKNOWN_REFERENCE',
        eventId: assignment.eventId,
        message: `Unknown volunteer "${volId}" assigned to "${event.id}"`,
      });
      continue;
    }
    knownVols.push(vol);
    for (const skill of vol.skills ?? []) skillUnion.add(skill);
  }

  if (event.requiredSkills && event.requiredSkills.length > 0) {
    const missingSkill = event.requiredSkills.find((skill) => !skillUnion.has(skill));
    if (missingSkill) {
      violations.push({
        code: 'SKILL_MISMATCH',
        eventId: assignment.eventId,
        message: `Event "${event.id}" missing required skill "${missingSkill}"`,
      });
    }
  }

  if (isFrozen && event.initialStatus === 'completed' && venue) {
    const original = world.initialClosures.get(venue.id) ?? [];
    if (original.some(id => world.slotOverlaps.get(id)?.some(other => assignment.slotIds.includes(other)))) {
      violations.push({ code: 'VENUE_CLOSED', eventId: event.id, message: `Recorded venue ${venue.id} was closed during ${event.id}` });
    }
  }

  if (assignment.slotId !== null && event.allowedSlotIds !== undefined && !event.allowedSlotIds.includes(assignment.slotId)) {
    violations.push({
      code: 'NOT_ALLOWED_SLOT',
      eventId: assignment.eventId,
      message: `Event "${assignment.eventId}" start slot "${assignment.slotId}" is not in allowedSlotIds`,
    });
  }

  if (!isFrozen) {
    const explicitStep0Done =
      isStepZero &&
      world.explicitlyCompletedIds.has(event.id) &&
      assignment.locked &&
      assignment.status === 'completed';

    if (!explicitStep0Done && (assignment.status !== 'scheduled' || assignment.locked)) {
      violations.push({
        code: 'LOCKED_CHANGED',
        eventId: assignment.eventId,
        message: `Upcoming event "${assignment.eventId}" must be scheduled and unlocked`,
      });
    }

    if (
      assignment.slotId !== null &&
      startSlot &&
      world.clockSlotId !== null &&
      isSlotBeforeClock(world.slotMap, assignment.slotId, world.clockSlotId)
    ) {
      violations.push({
        code: 'PAST_SLOT_ASSIGNMENT',
        eventId: assignment.eventId,
        message: `Unlocked event "${assignment.eventId}" placed in past slot "${assignment.slotId}" before clock "${world.clockSlotId}"`,
      });
    }

    if (venue) {
      const closedHit = assignment.slotIds.find((sId) => venue.closedSlotIds.includes(sId));
      if (closedHit) {
        violations.push({
          code: 'VENUE_CLOSED',
          eventId: assignment.eventId,
          message: `Venue "${venue.id}" is closed during slot "${closedHit}" for "${event.id}"`,
        });
      }
    }

    if (
      world.cancelledEventIds.has(event.id) ||
      overlapsSet(assignment.slotIds, world.eventUnavailableSlots.get(event.id)) ||
      (event.speakerId !== undefined &&
        (world.cancelledSpeakers.has(event.speakerId) ||
          overlapsSet(assignment.slotIds, world.speakerUnavailableSlots.get(event.speakerId))))
    ) {
      violations.push({
        code: 'SPEAKER_UNAVAILABLE',
        eventId: assignment.eventId,
        message: `Event "${event.id}" speaker or event is unavailable/cancelled in assigned slots`,
      });
    }

    for (const vol of knownVols) {
      const missingSlot = assignment.slotIds.find((sId) => !vol.availableSlotIds.includes(sId));
      if (missingSlot) {
        violations.push({
          code: 'VOLUNTEER_UNAVAILABLE',
          eventId: assignment.eventId,
          message: `Volunteer "${vol.id}" unavailable in slot "${missingSlot}" for "${event.id}"`,
        });
      }
    }
    return;
  }

  if (assignment.status === 'in_progress') {
    const clock = world.clockSlotId !== null ? world.slotMap.get(world.clockSlotId) : undefined;
    const remSlots = assignment.slotIds.filter((sId) => {
      const sl = world.slotMap.get(sId);
      return sl !== undefined && isSlotRemainingAtClock(sl, clock);
    });
    const closedHit = venue ? remSlots.find((sId) => venue.closedSlotIds.includes(sId)) : undefined;
    if (closedHit && venue) {
      violations.push({
        code: 'VENUE_CLOSED',
        eventId: assignment.eventId,
        message: `Running event "${event.id}" venue "${venue.id}" closed in remaining slot "${closedHit}"`,
      });
    }
    if (
      world.cancelledEventIds.has(event.id) ||
      overlapsSet(remSlots, world.eventUnavailableSlots.get(event.id)) ||
      (event.speakerId !== undefined &&
        (world.cancelledSpeakers.has(event.speakerId) ||
          overlapsSet(remSlots, world.speakerUnavailableSlots.get(event.speakerId))))
    ) {
      violations.push({
        code: 'SPEAKER_UNAVAILABLE',
        eventId: assignment.eventId,
        message: `Running event "${event.id}" speaker or event unavailable in remaining slots`,
      });
    }
    for (const vol of knownVols) {
      const miss = remSlots.find((sId) => !vol.availableSlotIds.includes(sId));
      if (miss) {
        violations.push({
          code: 'VOLUNTEER_UNAVAILABLE',
          eventId: assignment.eventId,
          message: `Running event "${event.id}" volunteer "${vol.id}" unavailable in remaining slot "${miss}"`,
        });
      }
    }
  }
}
