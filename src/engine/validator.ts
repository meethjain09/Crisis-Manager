import { bookingKey } from './plannerBudget.js';
import { getOccupiedSlots, isSlotBeforeClock } from './slots.js';
import { getFrozenExpectedStatus, validateConsistencyAndLocks } from './validatorConsistency.js';
import type { WorldState } from './worldState.js';
import type { Assignment, Snapshot, ValidationResult, Violation, ViolationCode } from './types.js';

function recordOverlapCheck(
  ownerMap: Map<string, string>,
  overlaps: ReadonlyMap<string, readonly string[]>,
  resourceId: string,
  slotId: string,
  eventId: string,
  code: ViolationCode,
  label: string,
  violations: Violation[],
): void {
  const checkSlots = overlaps.get(slotId) ?? [slotId];
  for (const overId of checkSlots) {
    const existing = ownerMap.get(bookingKey(resourceId, overId));
    if (existing && existing !== eventId) {
      violations.push({
        code,
        eventId,
        message: `${label} "${resourceId}" double-booked in "${slotId}" (overlaps "${overId}") by "${existing}" and "${eventId}"`,
      });
      break;
    }
  }
  const ownKey = bookingKey(resourceId, slotId);
  if (!ownerMap.has(ownKey)) ownerMap.set(ownKey, eventId);
}

function overlapsSet(slotIds: readonly string[], blocked: ReadonlySet<string> | undefined): boolean {
  if (!blocked) return false;
  return slotIds.some((sId) => blocked.has(sId));
}

export function validateSnapshot(
  world: WorldState,
  snapshot: Snapshot,
  prevSnapshot: Snapshot | null = null,
): ValidationResult {
  const violations: Violation[] = validateConsistencyAndLocks(world, snapshot, prevSnapshot);

  if (snapshot.totalSpend > world.budget) {
    violations.push({
      code: 'OVER_BUDGET',
      message: `Total spend INR ${snapshot.totalSpend} exceeds budget INR ${world.budget}`,
    });
  }

  const prevByEvent = new Map<string, Assignment>();
  const historicallyFrozen = new Set<string>();
  if (prevSnapshot !== null) {
    for (const prev of prevSnapshot.assignments) {
      prevByEvent.set(prev.eventId, prev);
      if (getFrozenExpectedStatus(world, prev) !== null) {
        historicallyFrozen.add(prev.eventId);
      }
    }
  }

  const byIndex = new Map(world.slots.map((s) => [s.index, s]));
  const venueSlotOwner = new Map<string, string>();
  const volunteerSlotOwner = new Map<string, string>();
  const speakerSlotOwner = new Map<string, string>();
  const volunteerTotalSlots = new Map<string, number>();

  for (const assignment of snapshot.assignments) {
    if (assignment.status === 'cancelled') continue;

    const event = world.events.get(assignment.eventId);
    if (!event) {
      violations.push({
        code: 'UNKNOWN_REFERENCE',
        eventId: assignment.eventId,
        message: `Unknown event "${assignment.eventId}"`,
      });
      continue;
    }

    if (assignment.venueId === null || !world.venues.has(assignment.venueId)) {
      violations.push({
        code: 'UNKNOWN_REFERENCE',
        eventId: assignment.eventId,
        message: `Unknown venue "${assignment.venueId ?? 'null'}" for event "${assignment.eventId}"`,
      });
    }

    const startSlot = assignment.slotId !== null ? world.slotMap.get(assignment.slotId) : undefined;
    if (assignment.slotId === null || !startSlot) {
      violations.push({
        code: 'INVALID_SLOT',
        eventId: assignment.eventId,
        message: `Invalid start slot "${assignment.slotId ?? 'null'}" for event "${assignment.eventId}"`,
      });
    } else {
      let crossedDay = false;
      for (let offset = 0; offset < event.durationSlots; offset++) {
        const candidate = byIndex.get(startSlot.index + offset);
        if (candidate && candidate.day !== startSlot.day) {
          crossedDay = true;
          violations.push({
            code: 'CROSSES_DAY',
            eventId: assignment.eventId,
            message: `Event "${assignment.eventId}" crosses day boundary from ${startSlot.id} (day ${startSlot.day}) into ${candidate.id} (day ${candidate.day})`,
          });
          break;
        }
      }
      if (!crossedDay) {
        const expectedOccupied = getOccupiedSlots(world.slots, assignment.slotId, event.durationSlots);
        const matchesOccupied =
          expectedOccupied !== null &&
          expectedOccupied.length === assignment.slotIds.length &&
          expectedOccupied.every((sId, idx) => sId === assignment.slotIds.at(idx));
        if (!matchesOccupied) {
          violations.push({
            code: 'INVALID_SLOT',
            eventId: assignment.eventId,
            message: `Event "${assignment.eventId}" has invalid occupied slots [${assignment.slotIds.join(', ')}]`,
          });
        }
      }
    }

    const isFrozen = historicallyFrozen.has(assignment.eventId);
    const venue = assignment.venueId !== null ? world.venues.get(assignment.venueId) : undefined;

    if (!isFrozen) {
      const explicitStep0Done =
        prevSnapshot === null &&
        world.explicitlyCompletedIds.has(event.id) &&
        assignment.locked &&
        assignment.status === 'completed';

      if (!explicitStep0Done && assignment.status !== 'scheduled') {
        violations.push({
          code: 'LOCKED_CHANGED',
          eventId: assignment.eventId,
          message: `Unlocked event "${assignment.eventId}" must have status "scheduled" (got "${assignment.status}")`,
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

      if (
        assignment.slotId !== null &&
        event.allowedSlotIds !== undefined &&
        !event.allowedSlotIds.includes(assignment.slotId)
      ) {
        violations.push({
          code: 'NOT_ALLOWED_SLOT',
          eventId: assignment.eventId,
          message: `Event "${assignment.eventId}" start slot "${assignment.slotId}" is not in allowedSlotIds`,
        });
      }

      if (venue && venue.capacity < event.expectedAttendance) {
        violations.push({
          code: 'CAPACITY',
          eventId: assignment.eventId,
          message: `Venue "${venue.id}" capacity ${venue.capacity} is below attendance ${event.expectedAttendance} for "${event.id}"`,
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

      if (assignment.volunteerIds.length < event.minVolunteers) {
        violations.push({
          code: 'UNDERSTAFFED',
          eventId: assignment.eventId,
          message: `Event "${event.id}" has ${assignment.volunteerIds.length} volunteers (requires ${event.minVolunteers})`,
        });
      }

      const seenVols = new Set<string>();
      const skillUnion = new Set<string>();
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

        const missingSlot = assignment.slotIds.find((sId) => !vol.availableSlotIds.includes(sId));
        if (missingSlot) {
          violations.push({
            code: 'VOLUNTEER_UNAVAILABLE',
            eventId: assignment.eventId,
            message: `Volunteer "${volId}" unavailable in slot "${missingSlot}" for "${event.id}"`,
          });
        }
        for (const skill of vol.skills ?? []) {
          skillUnion.add(skill);
        }
      }

      if (event.requiredSkills && event.requiredSkills.length > 0) {
        const missingSkill = event.requiredSkills.find((skill) => !skillUnion.has(skill));
        if (missingSkill) {
          violations.push({ code: 'SKILL_MISMATCH', eventId: assignment.eventId, message: `Event "${event.id}" missing required skill "${missingSkill}"` });
        }
      }
    } else if (assignment.status === 'in_progress') {
      const clock = world.clockSlotId !== null ? world.slotMap.get(world.clockSlotId) : undefined;
      const remSlots = assignment.slotIds.filter((sId) => { const sl = world.slotMap.get(sId); return !clock || (sl !== undefined && sl.index >= clock.index); });
      const closedHit = venue ? remSlots.find((sId) => venue.closedSlotIds.includes(sId)) : undefined;
      if (closedHit && venue) violations.push({ code: 'VENUE_CLOSED', eventId: assignment.eventId, message: `Running event "${event.id}" venue "${venue.id}" closed in remaining slot "${closedHit}"` });
      if (world.cancelledEventIds.has(event.id) || overlapsSet(remSlots, world.eventUnavailableSlots.get(event.id)) || (event.speakerId !== undefined && (world.cancelledSpeakers.has(event.speakerId) || overlapsSet(remSlots, world.speakerUnavailableSlots.get(event.speakerId))))) {
        violations.push({ code: 'SPEAKER_UNAVAILABLE', eventId: assignment.eventId, message: `Running event "${event.id}" speaker or event unavailable in remaining slots` });
      }
      for (const volId of assignment.volunteerIds) {
        const vol = world.volunteers.get(volId);
        const miss = vol ? remSlots.find((sId) => !vol.availableSlotIds.includes(sId)) : remSlots.at(0);
        if (miss) violations.push({ code: 'VOLUNTEER_UNAVAILABLE', eventId: assignment.eventId, message: `Running event "${event.id}" volunteer "${volId}" unavailable in remaining slot "${miss}"` });
      }
    }

    for (const sId of assignment.slotIds) {
      if (assignment.venueId !== null) {
        recordOverlapCheck(venueSlotOwner, world.slotOverlaps, assignment.venueId, sId, assignment.eventId, 'VENUE_DOUBLE_BOOKED', 'Venue', violations);
      }
      if (event.speakerId !== undefined) {
        recordOverlapCheck(speakerSlotOwner, world.slotOverlaps, event.speakerId, sId, assignment.eventId, 'SPEAKER_DOUBLE_BOOKED', 'Speaker', violations);
      }
      for (const volId of assignment.volunteerIds) {
        recordOverlapCheck(volunteerSlotOwner, world.slotOverlaps, volId, sId, assignment.eventId, 'VOLUNTEER_DOUBLE_BOOKED', 'Volunteer', violations);
        volunteerTotalSlots.set(volId, (volunteerTotalSlots.get(volId) ?? 0) + 1);
      }
    }
  }

  for (const [volId, count] of volunteerTotalSlots.entries()) {
    const vol = world.volunteers.get(volId);
    if (vol?.maxSlots !== undefined && count > vol.maxSlots) {
      violations.push({
        code: 'VOLUNTEER_MAX_SLOTS',
        message: `Volunteer "${volId}" assigned ${count} slots (maxSlots ${vol.maxSlots})`,
      });
    }
  }

  return { valid: violations.length === 0, violations };
}
