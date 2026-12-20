import { bookingKey } from './plannerBudget.js';
import { getOccupiedSlots } from './slots.js';
import { getFrozenExpectedStatus, validateConsistencyAndLocks } from './validatorConsistency.js';
import { validateAssignmentResources } from './validatorResources.js';
import type { WorldState } from './worldState.js';
import type { Snapshot, ValidationResult, Violation, ViolationCode } from './types.js';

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

  const historicallyFrozen = new Set<string>();
  if (prevSnapshot !== null) {
    for (const prev of prevSnapshot.assignments) {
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
  for (const [id, shifts] of world.interruptedShifts) volunteerTotalSlots.set(id, shifts.size);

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

    const venue = assignment.venueId !== null ? world.venues.get(assignment.venueId) : undefined;
    validateAssignmentResources({
      world,
      assignment,
      event,
      venue,
      startSlot,
      isFrozen: historicallyFrozen.has(assignment.eventId),
      isStepZero: prevSnapshot === null,
      violations,
    });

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
