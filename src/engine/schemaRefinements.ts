import type { z } from 'zod';
import { parseTimeMinutes } from './slots.js';
import type { Scenario, Update } from './types.js';

function checkUniqueIds(
  items: readonly { id: string }[],
  collection: string,
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  items.forEach((item, idx) => {
    if (seen.has(item.id)) {
      ctx.addIssue({
        code: 'custom',
        path: [collection, idx, 'id'],
        message: `Duplicate ${collection} id "${item.id}"`,
      });
    }
    seen.add(item.id);
  });
}

function checkSlotRef(
  slotIds: ReadonlySet<string>,
  slotId: string,
  path: (string | number)[],
  ctx: z.RefinementCtx,
): void {
  if (!slotIds.has(slotId)) {
    ctx.addIssue({
      code: 'custom',
      path,
      message: `Unknown slotId "${slotId}"`,
    });
  }
}

export function refineUpdatePayload(update: Update, ctx: z.RefinementCtx): void {
  switch (update.type) {
    case 'RESTART_APPROVE':
      if (update.completedEventIds?.length) ctx.addIssue({ code: 'custom', message: 'Restart approval cannot declare completions' });
      break;
    case 'EVENT_ADD':
      if (update.event.initialStatus === 'completed') {
        ctx.addIssue({ code: 'custom', path: ['event', 'initialStatus'], message: 'Completed history belongs in the initial timetable' });
      }
      break;
    case 'SPEAKER_CANCEL':
      if (update.speakerId === undefined && update.eventId === undefined) {
        ctx.addIssue({
          code: 'custom',
          message: 'SPEAKER_CANCEL requires at least one of speakerId or eventId',
        });
      }
      break;
    case 'SPONSOR_WITHDRAW':
      if (update.amount === undefined && update.percent === undefined) {
        ctx.addIssue({
          code: 'custom',
          message: 'SPONSOR_WITHDRAW requires at least one of amount or percent',
        });
      }
      break;
    case 'BUDGET_CHANGE':
      if (
        update.newBudget === undefined &&
        update.delta === undefined &&
        update.percentDelta === undefined
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'BUDGET_CHANGE requires at least one of newBudget, delta, or percentDelta',
        });
      }
      break;
    case 'COST_CHANGE': {
      const hasAnyCost =
        update.baseCost !== undefined ||
        update.costPerSlot !== undefined ||
        update.volunteerCostPerSlot !== undefined ||
        update.fixedOverhead !== undefined;
      if (!hasAnyCost) {
        ctx.addIssue({
          code: 'custom',
          message:
            'COST_CHANGE requires at least one of baseCost, costPerSlot, volunteerCostPerSlot, or fixedOverhead',
        });
      }
      if (update.baseCost !== undefined && update.eventId === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['eventId'],
          message: 'COST_CHANGE with baseCost requires eventId',
        });
      }
      if (update.costPerSlot !== undefined && update.venueId === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['venueId'],
          message: 'COST_CHANGE with costPerSlot requires venueId',
        });
      }
      break;
    }
    default:
      break;
  }
}

export function refineScenarioReferences(scenario: Scenario, ctx: z.RefinementCtx): void {
  checkUniqueIds(scenario.slots, 'slots', ctx);
  checkUniqueIds(scenario.venues, 'venues', ctx);
  checkUniqueIds(scenario.events, 'events', ctx);
  checkUniqueIds(scenario.volunteers, 'volunteers', ctx);
  checkUniqueIds(scenario.updates, 'updates', ctx);

  const sortedSlots = [...scenario.slots].sort((a, b) => a.index - b.index);
  let prevSlot: (typeof sortedSlots)[number] | undefined;
  for (const [i, slot] of sortedSlots.entries()) {
    if (slot.index !== i) {
      ctx.addIssue({
        code: 'custom',
        path: ['slots'],
        message: `Slot indices must be contiguous 0..${sortedSlots.length - 1}; found index ${slot.index} at position ${i}`,
      });
      break;
    }
    if (prevSlot && slot.day < prevSlot.day) {
      ctx.addIssue({
        code: 'custom',
        path: ['slots'],
        message: `Slot days must be non-decreasing; slot "${slot.id}" (day ${slot.day}) follows "${prevSlot.id}" (day ${prevSlot.day})`,
      });
      break;
    }
    if (prevSlot && slot.day === prevSlot.day) {
      const currStart = parseTimeMinutes(slot.start, false);
      const prevStart = parseTimeMinutes(prevSlot.start, false);
      if (currStart !== null && prevStart !== null && currStart < prevStart) {
        ctx.addIssue({
          code: 'custom',
          path: ['slots'],
          message: `Same-day slots must have non-decreasing start times; slot "${slot.id}" (${slot.start}) precedes "${prevSlot.id}" (${prevSlot.start})`,
        });
        break;
      }
    }
    prevSlot = slot;
  }

  const slotIdSet = new Set(scenario.slots.map((s) => s.id));
  const knownVenueIds = new Set(scenario.venues.map((v) => v.id));
  const knownEventIds = new Set(scenario.events.map((e) => e.id));
  const knownVolunteerIds = new Set(scenario.volunteers.map((v) => v.id));
  const addRefIssue = (path: (string | number)[], message: string): void => {
    ctx.addIssue({ code: 'custom', path, message });
  };

  scenario.venues.forEach((venue, vIdx) => {
    venue.closedSlotIds.forEach((sId, sIdx) =>
      checkSlotRef(slotIdSet, sId, ['venues', vIdx, 'closedSlotIds', sIdx], ctx),
    );
  });
  scenario.volunteers.forEach((vol, vIdx) => {
    vol.availableSlotIds.forEach((sId, sIdx) =>
      checkSlotRef(slotIdSet, sId, ['volunteers', vIdx, 'availableSlotIds', sIdx], ctx),
    );
  });
  scenario.events.forEach((ev, eIdx) => {
    if (ev.initialStatus === 'completed' && (ev.scheduledSlotId === undefined || ev.scheduledVenueId === undefined)) {
      addRefIssue(
        ['events', eIdx, ev.scheduledVenueId === undefined ? 'scheduledVenueId' : 'scheduledSlotId'],
        'Completed event history requires both scheduledSlotId and scheduledVenueId',
      );
    }
    if (ev.scheduledSlotId !== undefined) {
      checkSlotRef(slotIdSet, ev.scheduledSlotId, ['events', eIdx, 'scheduledSlotId'], ctx);
    }
    if (ev.scheduledVenueId !== undefined && !knownVenueIds.has(ev.scheduledVenueId)) {
      addRefIssue(['events', eIdx, 'scheduledVenueId'], `Unknown scheduledVenueId "${ev.scheduledVenueId}"`);
    }
    ev.allowedSlotIds?.forEach((sId, sIdx) =>
      checkSlotRef(slotIdSet, sId, ['events', eIdx, 'allowedSlotIds', sIdx], ctx),
    );
  });
  scenario.updates.forEach((upd, uIdx) => {
    if (upd.atSlotId !== null) {
      checkSlotRef(slotIdSet, upd.atSlotId, ['updates', uIdx, 'atSlotId'], ctx);
    }
    upd.completedEventIds?.forEach((eId, cIdx) => {
      if (!knownEventIds.has(eId)) {
        addRefIssue(['updates', uIdx, 'completedEventIds', cIdx], `Unknown eventId "${eId}" in update "${upd.id}"`);
      }
    });
    if (upd.type === 'SPEAKER_CANCEL' || upd.type === 'VENUE_CLOSE' || upd.type === 'VOLUNTEER_UNAVAILABLE') {
      upd.slotIds?.forEach((sId, sIdx) =>
        checkSlotRef(slotIdSet, sId, ['updates', uIdx, 'slotIds', sIdx], ctx),
      );
    }
    if (upd.type === 'RESTART_APPROVE') {
      if (!knownEventIds.has(upd.proposal.eventId)) addRefIssue(['updates', uIdx, 'proposal', 'eventId'], 'Unknown restart event');
    } else if (upd.type === 'VENUE_CLOSE') {
      upd.venueIds.forEach((vId, vIdx) => {
        if (!knownVenueIds.has(vId)) addRefIssue(['updates', uIdx, 'venueIds', vIdx], `Unknown venueId "${vId}" in update "${upd.id}"`);
      });
    } else if (upd.type === 'VOLUNTEER_UNAVAILABLE') {
      upd.volunteerIds.forEach((volId, vIdx) => {
        if (!knownVolunteerIds.has(volId)) addRefIssue(['updates', uIdx, 'volunteerIds', vIdx], `Unknown volunteerId "${volId}" in update "${upd.id}"`);
      });
    } else if (upd.type === 'ATTENDANCE_CHANGE' || upd.type === 'EVENT_CANCEL') {
      if (!knownEventIds.has(upd.eventId)) addRefIssue(['updates', uIdx, 'eventId'], `Unknown eventId "${upd.eventId}" in update "${upd.id}"`);
    } else if (upd.type === 'COST_CHANGE') {
      if (upd.eventId !== undefined && !knownEventIds.has(upd.eventId)) addRefIssue(['updates', uIdx, 'eventId'], `Unknown eventId "${upd.eventId}" in update "${upd.id}"`);
      if (upd.venueId !== undefined && !knownVenueIds.has(upd.venueId)) addRefIssue(['updates', uIdx, 'venueId'], `Unknown venueId "${upd.venueId}" in update "${upd.id}"`);
    } else if (upd.type === 'SPEAKER_CANCEL') {
      if (upd.eventId !== undefined && !knownEventIds.has(upd.eventId)) addRefIssue(['updates', uIdx, 'eventId'], `Unknown eventId "${upd.eventId}" in update "${upd.id}"`);
    } else if (upd.type === 'VENUE_ADD') {
      upd.venue.closedSlotIds.forEach((sId, sIdx) =>
        checkSlotRef(slotIdSet, sId, ['updates', uIdx, 'venue', 'closedSlotIds', sIdx], ctx),
      );
      if (knownVenueIds.has(upd.venue.id)) addRefIssue(['updates', uIdx, 'venue', 'id'], `Duplicate venueId "${upd.venue.id}" in VENUE_ADD`);
      else knownVenueIds.add(upd.venue.id);
    } else if (upd.type === 'EVENT_ADD') {
      if (upd.event.scheduledSlotId !== undefined) {
        checkSlotRef(slotIdSet, upd.event.scheduledSlotId, ['updates', uIdx, 'event', 'scheduledSlotId'], ctx);
      }
      upd.event.allowedSlotIds?.forEach((sId, sIdx) =>
        checkSlotRef(slotIdSet, sId, ['updates', uIdx, 'event', 'allowedSlotIds', sIdx], ctx),
      );
      if (knownEventIds.has(upd.event.id)) addRefIssue(['updates', uIdx, 'event', 'id'], `Duplicate eventId "${upd.event.id}" in EVENT_ADD`);
      if (upd.event.scheduledVenueId !== undefined && !knownVenueIds.has(upd.event.scheduledVenueId)) {
        addRefIssue(['updates', uIdx, 'event', 'scheduledVenueId'], `Unknown scheduledVenueId "${upd.event.scheduledVenueId}" in EVENT_ADD`);
      }
      knownEventIds.add(upd.event.id);
    }
  });
}
