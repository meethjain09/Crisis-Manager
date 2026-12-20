import { computeTotalSpend } from './cost.js';
import { bookingCost, cancelledCost } from './ledger.js';
import { bookResource, isResourceFree, releaseResource } from './plannerBudget.js';
import { getOccupiedSlots, isSlotBeforeClock } from './slots.js';
import { allocateVolunteersForEvent, commitVolunteers, releaseVolunteers, type VolunteerUsage } from './staffing.js';
import type {
  Assignment,
  CostBreakdown,
  EventId,
  FestEvent,
  ReasonCode,
  Slot,
  SlotId,
  Snapshot,
  Venue,
  VenueId,
  VolunteerId,
} from './types.js';
import type { WorldState } from './worldState.js';

export interface CausalNote {
  reasonCode: ReasonCode;
  reason: string;
}

export interface StepContext {
  world: WorldState;
  prevSnapshot: Snapshot;
  prevByEvent: Map<EventId, Assignment>;
  assignmentsByEvent: Map<EventId, Assignment>;
  causalNotes: Map<EventId, CausalNote>;
  venueBusy: Map<string, EventId>;
  speakerBusy: Map<string, EventId>;
  volUsage: VolunteerUsage;
  brokenEventIds: EventId[];
  hardCancelledIds: Set<EventId>;
}

export interface RepairCandidate {
  slot: Slot;
  slotIds: SlotId[];
  venue: Venue;
  volunteerIds: VolunteerId[];
  cost: CostBreakdown;
}

export function currentStepSpend(ctx: StepContext): number {
  return computeTotalSpend(Array.from(ctx.assignmentsByEvent.values()), ctx.world.operatingCosts);
}

export function bookActiveAssignment(
  ctx: StepContext,
  event: FestEvent,
  candidate: RepairCandidate,
  status: 'scheduled' | 'in_progress' | 'completed',
  locked: boolean,
  note?: CausalNote,
): void {
  bookResource(ctx.venueBusy, candidate.venue.id, candidate.slotIds, event.id);
  if (event.speakerId !== undefined) {
    bookResource(ctx.speakerBusy, event.speakerId, candidate.slotIds, event.id);
  }
  commitVolunteers(ctx.volUsage, candidate.slotIds, candidate.volunteerIds);
  ctx.assignmentsByEvent.set(event.id, {
    eventId: event.id,
    slotId: candidate.slot.id,
    slotIds: [...candidate.slotIds],
    venueId: candidate.venue.id,
    volunteerIds: [...candidate.volunteerIds],
    status,
    disposition: locked ? 'locked' : 'unchanged',
    locked,
    cost: candidate.cost,
  });
  if (note !== undefined) {
    ctx.causalNotes.set(event.id, note);
  }
}

export function unbookAssignment(ctx: StepContext, event: FestEvent): Assignment | undefined {
  const current = ctx.assignmentsByEvent.get(event.id);
  if (!current) return undefined;
  if (current.status !== 'cancelled') {
    if (current.venueId !== null) {
      releaseResource(ctx.venueBusy, current.venueId, current.slotIds);
    }
    if (event.speakerId !== undefined) {
      releaseResource(ctx.speakerBusy, event.speakerId, current.slotIds);
    }
    releaseVolunteers(ctx.volUsage, current.slotIds, current.volunteerIds);
  }
  ctx.assignmentsByEvent.delete(event.id);
  return current;
}

export function setCancelledAssignment(
  ctx: StepContext,
  event: FestEvent,
  note: CausalNote,
  disposition: 'cancelled_now' | 'cancelled_prev' = 'cancelled_now',
): void {
  unbookAssignment(ctx, event);
  ctx.assignmentsByEvent.set(event.id, {
    eventId: event.id,
    slotId: null,
    slotIds: [],
    venueId: null,
    volunteerIds: [],
    status: 'cancelled',
    disposition,
    locked: false,
    cost: cancelledCost(ctx.world, event),
  });
  ctx.causalNotes.set(event.id, note);
}

export function tryCandidateAt(
  ctx: Pick<StepContext, 'world' | 'venueBusy' | 'speakerBusy' | 'volUsage'>,
  event: FestEvent,
  startSlotId: SlotId,
  venueId: VenueId,
  preferredVols?: readonly VolunteerId[],
): RepairCandidate | null {
  if (ctx.world.clockSlotId !== null && isSlotBeforeClock(ctx.world.slotMap, startSlotId, ctx.world.clockSlotId)) {
    return null;
  }
  if (event.allowedSlotIds !== undefined && !event.allowedSlotIds.includes(startSlotId)) {
    return null;
  }
  const slot = ctx.world.slotMap.get(startSlotId);
  if (!slot) return null;
  const slotIds = getOccupiedSlots(ctx.world.slots, startSlotId, event.durationSlots);
  if (slotIds === null) return null;

  const venue = ctx.world.venues.get(venueId);
  if (!venue || venue.capacity < event.expectedAttendance) return null;
  if (slotIds.some((sId) => venue.closedSlotIds.includes(sId))) return null;
  if (!isResourceFree(ctx.venueBusy, venue.id, slotIds, ctx.world.slotOverlaps)) return null;

  if (ctx.world.cancelledEventIds.has(event.id)) return null;
  const evBlocked = ctx.world.eventUnavailableSlots.get(event.id);
  if (evBlocked && slotIds.some((sId) => evBlocked.has(sId))) return null;

  if (event.speakerId !== undefined) {
    if (ctx.world.cancelledSpeakers.has(event.speakerId)) return null;
    const spkBlocked = ctx.world.speakerUnavailableSlots.get(event.speakerId);
    if (spkBlocked && slotIds.some((sId) => spkBlocked.has(sId))) return null;
    if (!isResourceFree(ctx.speakerBusy, event.speakerId, slotIds, ctx.world.slotOverlaps)) return null;
  }

  const volunteerIds = allocateVolunteersForEvent(ctx.world, event, slotIds, ctx.volUsage, preferredVols);
  if (volunteerIds === null) return null;
  const cost = bookingCost(ctx.world, event, venue, volunteerIds.length);
  return { slot, slotIds, venue, volunteerIds, cost };
}

export function listRejectedSmallRoomsNote(
  ctx: StepContext,
  event: FestEvent,
  slotIds: readonly SlotId[],
): string {
  const rejected: string[] = [];
  for (const venue of ctx.world.venues.values()) {
    if (venue.capacity >= event.expectedAttendance) continue;
    const open = slotIds.every((sId) => !venue.closedSlotIds.includes(sId));
    if (open && isResourceFree(ctx.venueBusy, venue.id, slotIds, ctx.world.slotOverlaps)) {
      rejected.push(`${venue.id} (cap ${venue.capacity})`);
    }
  }
  if (rejected.length === 0) return '';
  return `; rejected smaller room(s) ${rejected.join(', ')} (< ${event.expectedAttendance} attendees)`;
}
