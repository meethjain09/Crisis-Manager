import { buildSlotIndex, buildSlotOverlapMap, classifyEventLockAtClock, expandPhysicalOutageSlots, getOccupiedSlots, isClockAtOrAfter, isSlotBeforeClock, sortSlotsChronologically } from './slots.js';
import type { Assignment, EventAttempt, EventId, FestEvent, OperatingCosts, RestartProposal, Scenario, Slot, SlotId, Update, Venue, VenueId, Volunteer, VolunteerId } from './types.js';

import { RULES_VERSION, initialRevision, nextRevision } from './revision.js';

export interface WorldState {
  scenarioRevision: string;
  rulesVersion: string;
  step: number;                                      // 0 = initial, k = after k-th update
  clockSlotId: SlotId | null;                        // monotonic clock (never moves backward)
  budget: number;                                    // current integer INR budget (>= 0)
  slots: Slot[];                                     // sorted chronologically 0..S-1
  slotMap: Map<SlotId, Slot>;
  slotOverlaps: Map<SlotId, SlotId[]>;               // physically overlapping slot IDs per slot
  venues: Map<VenueId, Venue>;                       // deep-cloned Venue records
  events: Map<EventId, FestEvent>;                   // deep-cloned FestEvent records
  eventOrder: EventId[];                             // deterministic event output ordering
  volunteers: Map<VolunteerId, Volunteer>;           // deep-cloned Volunteer records
  operatingCosts: OperatingCosts;                    // cloned OperatingCosts
  cancelledSpeakers: Set<string>;                    // full-festival speaker cancellations
  speakerUnavailableSlots: Map<string, Set<SlotId>>; // partial-slot speaker unavailability
  cancelledEventIds: Set<EventId>;                   // EVENT_CANCEL or SPEAKER_CANCEL(eventId, no slotIds)
  eventUnavailableSlots: Map<EventId, Set<SlotId>>;  // SPEAKER_CANCEL(eventId, with slotIds)
  explicitlyCompletedIds: Set<EventId>;              // initialStatus === 'completed' or completedEventIds
  unverifiedCompletions: EventId[];
  initialClosures: ReadonlyMap<VenueId, readonly SlotId[]>;
  approvedRestart?: RestartProposal;
  attempts: Map<EventId, EventAttempt[]>;
  deposits: Map<EventId, number>;
  interruptedShifts: Map<VolunteerId, Map<SlotId, SlotId>>; // worked slot -> clock when released
}

function cloneVenue(venue: Venue): Venue {
  return { ...venue, closedSlotIds: [...venue.closedSlotIds] };
}

function expandVenueClosures(venue: Venue, slots: readonly Slot[], slotOverlaps: ReadonlyMap<SlotId, readonly SlotId[]>): Venue {
  return { ...venue, closedSlotIds: expandPhysicalOutageSlots(slots, slotOverlaps, undefined, venue.closedSlotIds) };
}

function cloneEvent(event: FestEvent): FestEvent {
  return {
    ...event,
    ...(event.requiredSkills !== undefined ? { requiredSkills: [...event.requiredSkills] } : {}),
    ...(event.allowedSlotIds !== undefined ? { allowedSlotIds: [...event.allowedSlotIds] } : {}),
  };
}

function cloneVolunteer(vol: Volunteer): Volunteer {
  return {
    ...vol,
    availableSlotIds: [...vol.availableSlotIds],
    ...(vol.skills !== undefined ? { skills: [...vol.skills] } : {}),
  };
}

function cloneSetMap(source: ReadonlyMap<string, Set<SlotId>>): Map<string, Set<SlotId>> {
  const copy = new Map<string, Set<SlotId>>();
  for (const [key, set] of source.entries()) copy.set(key, new Set(set));
  return copy;
}

function addSlotsToMap(target: Map<string, Set<SlotId>>, key: string, slotIds: readonly SlotId[]): void {
  const existing = target.get(key) ?? new Set<SlotId>();
  for (const sId of slotIds) existing.add(sId);
  target.set(key, existing);
}

export function createInitialWorldState(scenario: Scenario): WorldState {
  const slots = sortSlotsChronologically(scenario.slots).map(slot => ({ ...slot }));
  const slotMap = buildSlotIndex(slots);
  const slotOverlaps = buildSlotOverlapMap(slots);
  const venues = new Map<VenueId, Venue>(scenario.venues.map((v) => [v.id, expandVenueClosures(v, slots, slotOverlaps)]));
  const events = new Map<EventId, FestEvent>(scenario.events.map((e) => [e.id, cloneEvent(e)]));
  const volunteers = new Map<VolunteerId, Volunteer>(scenario.volunteers.map((v) => [v.id, cloneVolunteer(v)]));
  const explicitlyCompletedIds = new Set<EventId>(
    scenario.events.filter((e) => e.initialStatus === 'completed').map((e) => e.id),
  );
  return {
    scenarioRevision: initialRevision(scenario), rulesVersion: RULES_VERSION,
    step: 0, clockSlotId: null, budget: Math.round(scenario.budget),
    slots, slotMap, slotOverlaps, venues, events, eventOrder: scenario.events.map((e) => e.id),
    volunteers, operatingCosts: { ...scenario.operatingCosts },
    cancelledSpeakers: new Set(), speakerUnavailableSlots: new Map(),
    cancelledEventIds: new Set(), eventUnavailableSlots: new Map(), explicitlyCompletedIds,
    unverifiedCompletions: [],
    attempts: new Map(), deposits: new Map(),
    interruptedShifts: new Map(),
    initialClosures: new Map(scenario.venues.map(v => [v.id, [...v.closedSlotIds]])),
  };
}

function isEventCompletedAtClock(
  worldSlots: readonly Slot[],
  slotMap: ReadonlyMap<SlotId, Slot>,
  explicitlyCompleted: ReadonlySet<EventId>,
  ev: FestEvent,
  clockSlot: Slot | undefined,
  actualCompletedIds?: ReadonlySet<EventId>,
): boolean {
  if (explicitlyCompleted.has(ev.id) || (actualCompletedIds instanceof Set && actualCompletedIds.has(ev.id))) return true;
  if (!(actualCompletedIds instanceof Set) && clockSlot !== undefined && ev.scheduledSlotId !== undefined) {
    const occ = getOccupiedSlots(worldSlots, ev.scheduledSlotId, ev.durationSlots);
    if (occ !== null && classifyEventLockAtClock(slotMap, occ, clockSlot.id) === 'completed') return true;
  }
  return false;
}

export function applyUpdateToWorldState(
  prev: WorldState,
  update: Update,
  /** Optional override set; `number` is tolerated & ignored for direct `Array.prototype.reduce` calls. */
  actualCompletedIds?: ReadonlySet<EventId> | number,
): WorldState {
  const completedOverride = actualCompletedIds instanceof Set ? actualCompletedIds : undefined;
  const slots = prev.slots.map((s) => ({ ...s }));
  const slotMap = buildSlotIndex(slots);
  const slotOverlaps = new Map<SlotId, SlotId[]>(Array.from(prev.slotOverlaps.entries(), ([k, v]) => [k, [...v]]));
  const venues = new Map<VenueId, Venue>(Array.from(prev.venues.entries(), ([id, v]) => [id, cloneVenue(v)]));
  const events = new Map<EventId, FestEvent>(Array.from(prev.events.entries(), ([id, e]) => [id, cloneEvent(e)]));
  const volunteers = new Map<VolunteerId, Volunteer>(Array.from(prev.volunteers.entries(), ([id, v]) => [id, cloneVolunteer(v)]));
  const eventOrder = [...prev.eventOrder];
  const operatingCosts: OperatingCosts = { ...prev.operatingCosts };
  const cancelledSpeakers = new Set(prev.cancelledSpeakers);
  const speakerUnavailableSlots = cloneSetMap(prev.speakerUnavailableSlots);
  const cancelledEventIds = new Set(prev.cancelledEventIds);
  const eventUnavailableSlots = cloneSetMap(prev.eventUnavailableSlots);
  const explicitlyCompletedIds = new Set(prev.explicitlyCompletedIds);

  let clockSlotId = prev.clockSlotId;
  if (update.type !== 'RESTART_APPROVE' && update.atSlotId !== null) {
    const updSlot = slotMap.get(update.atSlotId);
    if (!updSlot) throw new Error(`Unknown update atSlotId "${update.atSlotId}"`);
    const prevClock = prev.clockSlotId !== null ? slotMap.get(prev.clockSlotId) : undefined;
    clockSlotId = prevClock === undefined || isClockAtOrAfter(updSlot, prevClock) ? updSlot.id : prevClock.id;
  }
  const clockSlot = clockSlotId !== null ? slotMap.get(clockSlotId) : undefined;
  const unverifiedCompletions: EventId[] = [];
  for (const id of update.completedEventIds ?? []) {
    // A standalone world reduction records directives. A solve has actual booking evidence.
    if (!completedOverride || completedOverride.has(id)) {
      explicitlyCompletedIds.add(id);
    } else {
      unverifiedCompletions.push(id);
    }
  }
  let budget = prev.budget;

  switch (update.type) {
    case 'SPEAKER_CANCEL':
      if (update.slotIds === undefined) {
        if (update.speakerId !== undefined) cancelledSpeakers.add(update.speakerId);
        if (update.eventId !== undefined) cancelledEventIds.add(update.eventId);
      } else {
        const affected = expandPhysicalOutageSlots(slots, slotOverlaps, clockSlot, update.slotIds);
        if (update.speakerId !== undefined) addSlotsToMap(speakerUnavailableSlots, update.speakerId, affected);
        if (update.eventId !== undefined) addSlotsToMap(eventUnavailableSlots, update.eventId, affected);
      }
      break;
    case 'VENUE_CLOSE': {
      const slotsToClose = expandPhysicalOutageSlots(slots, slotOverlaps, clockSlot, update.slotIds);
      for (const venueId of update.venueIds) {
        const venue = venues.get(venueId);
        if (venue) venue.closedSlotIds = Array.from(new Set([...venue.closedSlotIds, ...slotsToClose]));
      }
      break;
    }
    case 'SPONSOR_WITHDRAW':
    case 'BUDGET_CHANGE':
      budget = Math.max(0, revisedBudget(budget, update));
      break;
    case 'VOLUNTEER_UNAVAILABLE': {
      const removedSet = new Set(expandPhysicalOutageSlots(slots, slotOverlaps, clockSlot, update.slotIds));
      for (const volId of update.volunteerIds) {
        const vol = volunteers.get(volId);
        if (vol) vol.availableSlotIds = vol.availableSlotIds.filter((s) => !removedSet.has(s));
      }
      break;
    }
    case 'ATTENDANCE_CHANGE': {
      const ev = events.get(update.eventId);
      if (ev && !isEventCompletedAtClock(slots, slotMap, explicitlyCompletedIds, ev, clockSlot, completedOverride)) {
        ev.expectedAttendance = Math.max(0, Math.round(update.expectedAttendance));
      }
      break;
    }
    case 'VENUE_ADD':
      venues.set(update.venue.id, expandVenueClosures(update.venue, slots, slotOverlaps));
      break;
    case 'EVENT_CANCEL':
      cancelledEventIds.add(update.eventId);
      break;
    case 'COST_CHANGE':
      if (update.eventId !== undefined && update.baseCost !== undefined) {
        const ev = events.get(update.eventId);
        if (ev && !isEventCompletedAtClock(slots, slotMap, explicitlyCompletedIds, ev, clockSlot, completedOverride)) {
          ev.baseCost = Math.round(update.baseCost);
        }
      }
      if (update.venueId !== undefined && update.costPerSlot !== undefined) {
        const venue = venues.get(update.venueId);
        if (venue) venue.costPerSlot = Math.round(update.costPerSlot);
      }
      if (update.volunteerCostPerSlot !== undefined) operatingCosts.volunteerCostPerSlot = Math.round(update.volunteerCostPerSlot);
      if (update.fixedOverhead !== undefined) operatingCosts.fixedOverhead = Math.round(update.fixedOverhead);
      break;
    case 'EVENT_ADD':
      if (!events.has(update.event.id)) {
        events.set(update.event.id, cloneEvent(update.event));
        eventOrder.push(update.event.id);
      }
      break;
  }

  return {
    scenarioRevision: nextRevision(prev.scenarioRevision, update), rulesVersion: prev.rulesVersion,
    step: prev.step + 1, clockSlotId, budget, slots, slotMap, slotOverlaps, venues, events, eventOrder,
    volunteers, operatingCosts, cancelledSpeakers, speakerUnavailableSlots,
    cancelledEventIds, eventUnavailableSlots, explicitlyCompletedIds, unverifiedCompletions,
    initialClosures: prev.initialClosures,
    attempts: new Map(prev.attempts), deposits: new Map(prev.deposits),
    interruptedShifts: new Map(Array.from(prev.interruptedShifts, ([id, shifts]) => [id, new Map(shifts)])),
  };
}

// Round each percentage result to whole rupees before applying the signed
// amount. A sponsor percentage is a rounded cut from the previous cap.
function revisedBudget(before: number, update: Extract<Update, { type: 'BUDGET_CHANGE' | 'SPONSOR_WITHDRAW' }>): number {
  if (update.type === 'SPONSOR_WITHDRAW') return before - Math.round(before * (update.percent ?? 0) / 100) - (update.amount ?? 0);
  const base = update.newBudget ?? before;
  return Math.round(base * (100 + (update.percentDelta ?? 0)) / 100) + (update.delta ?? 0);
}

function withdrawalText(update: Extract<Update, { type: 'SPONSOR_WITHDRAW' }>) {
  const cuts = [];
  if (update.percent !== undefined) cuts.push(`${update.percent}%`);
  if (update.amount !== undefined) cuts.push(`INR ${update.amount}`);
  return `Sponsor withdrew ${cuts.join(' and ')}`;
}

export function describeUpdate(update: Update, effectiveClockSlotId?: SlotId | null, budgetBefore?: number): string {
  const clockLabel =
    effectiveClockSlotId !== undefined && effectiveClockSlotId !== null && effectiveClockSlotId !== update.atSlotId
      ? ` (effective at ${effectiveClockSlotId}, requested ${update.atSlotId ?? 'pre-fest'})`
      : update.atSlotId
        ? ` (at ${update.atSlotId})`
        : ' (pre-fest)';
  const prefix = `${update.id}${clockLabel}: ${update.description ? update.description + ' · ' : ''}`;
  if (budgetBefore !== undefined && (update.type === 'SPONSOR_WITHDRAW' || update.type === 'BUDGET_CHANGE')) {
    const raw = revisedBudget(budgetBefore, update);
    const label = update.type === 'BUDGET_CHANGE' ? 'Budget updated' : withdrawalText(update);
    return `${prefix}${label} · Final cap INR ${Math.max(0, raw).toLocaleString('en-IN')}${raw < 0 ? ' (zero floor)' : ''}`;
  }
  switch (update.type) {
    case 'SPEAKER_CANCEL':
      return `${prefix}Speaker cancelled (${update.speakerId ?? update.eventId ?? 'unknown'})`;
    case 'VENUE_CLOSE':
      return `${prefix}Closed venues ${update.venueIds.join(', ')}`;
    case 'SPONSOR_WITHDRAW':
      return prefix + withdrawalText(update);
    case 'BUDGET_CHANGE':
      if (update.newBudget !== undefined && update.delta !== undefined) return `${prefix}Budget set to INR ${update.newBudget} then changed by INR ${update.delta}`;
      if (update.newBudget !== undefined) return `${prefix}Budget set to INR ${update.newBudget}`;
      if (update.percentDelta !== undefined) return `${prefix}Budget changed by ${update.percentDelta}%`;
      return `${prefix}Budget changed by INR ${update.delta ?? 0}`;
    case 'VOLUNTEER_UNAVAILABLE':
      return `${prefix}Volunteers unavailable: ${update.volunteerIds.join(', ')}`;
    case 'ATTENDANCE_CHANGE':
      return `${prefix}Attendance for ${update.eventId} set to ${update.expectedAttendance}`;
    case 'VENUE_ADD':
      return `${prefix}Added venue ${update.venue.id} (capacity ${update.venue.capacity})`;
    case 'EVENT_CANCEL':
      return `${prefix}Cancelled event ${update.eventId}`;
    case 'COST_CHANGE': {
      const changes: string[] = [];
      if (update.fixedOverhead !== undefined) changes.push(`fixed overhead set to INR ${update.fixedOverhead.toLocaleString('en-IN')}`);
      if (update.volunteerCostPerSlot !== undefined) changes.push(`volunteer cost/slot set to INR ${update.volunteerCostPerSlot.toLocaleString('en-IN')}`);
      if (update.costPerSlot !== undefined) changes.push(`venue ${update.venueId ?? ''} cost/slot set to INR ${update.costPerSlot.toLocaleString('en-IN')}`.trim());
      if (update.baseCost !== undefined) changes.push(`event ${update.eventId ?? ''} base cost set to INR ${update.baseCost.toLocaleString('en-IN')}`.trim());
      return `${prefix}${changes.join('; ') || 'Updated costs'}`;
    }
    case 'RESTART_APPROVE':
      return `${prefix}Organizer approved a full restart of ${update.proposal.eventId}`;
    case 'EVENT_ADD':
      return `${prefix}Added event ${update.event.id}`;
  }
}

export function computeUnassignedVolunteers(
  world: WorldState,
  assignments: readonly Pick<Assignment, 'status' | 'slotIds' | 'volunteerIds'>[],
): { unassignedVolunteerIds: VolunteerId[]; unassignedBySlot: Record<SlotId, VolunteerId[]> } {
  const assignedAny = new Set<VolunteerId>();
  const busyBySlot = new Map<SlotId, Set<VolunteerId>>();
  const assignedSlots = new Map<VolunteerId, number>();
  for (const [id, shifts] of world.interruptedShifts) {
    assignedAny.add(id);
    assignedSlots.set(id, shifts.size);
  }
  for (const assignment of assignments) {
    if (assignment.status === 'cancelled') continue;
    for (const vId of assignment.volunteerIds) {
      assignedAny.add(vId);
      assignedSlots.set(vId, (assignedSlots.get(vId) ?? 0) + assignment.slotIds.length);
    }
    for (const sId of assignment.slotIds) {
      const busy = busyBySlot.get(sId) ?? new Set<VolunteerId>();
      for (const vId of assignment.volunteerIds) busy.add(vId);
      busyBySlot.set(sId, busy);
    }
  }
  const unassignedVolunteerIds: VolunteerId[] = [];
  for (const volId of world.volunteers.keys()) {
    if (!assignedAny.has(volId)) unassignedVolunteerIds.push(volId);
  }
  const unassignedBySlot: Record<SlotId, VolunteerId[]> = {};
  const idleLists = new Map<SlotId, VolunteerId[]>();
  for (const slot of world.slots) {
    const list: VolunteerId[] = [];
    idleLists.set(slot.id, list);
    Reflect.set(unassignedBySlot, slot.id, list);
  }
  for (const vol of world.volunteers.values()) {
    if (vol.maxSlots !== undefined && (assignedSlots.get(vol.id) ?? 0) >= vol.maxSlots) continue;
    for (const sId of new Set(vol.availableSlotIds)) {
      const list = idleLists.get(sId);
      if (!list) continue;
      const overlapIds = world.slotOverlaps.get(sId);
      const prior = world.interruptedShifts.get(vol.id);
      if (prior && overlapIds?.some(id => {
        const released = prior.get(id);
        return released !== undefined && isSlotBeforeClock(world.slotMap, sId, released);
      })) continue;
      const isBusy = !overlapIds || overlapIds.length === 1
        ? (busyBySlot.get(overlapIds ? overlapIds.at(0) ?? sId : sId)?.has(vol.id) ?? false)
        : overlapIds.some((oId) => busyBySlot.get(oId)?.has(vol.id));
      if (!isBusy) list.push(vol.id);
    }
  }
  return { unassignedVolunteerIds, unassignedBySlot };
}
