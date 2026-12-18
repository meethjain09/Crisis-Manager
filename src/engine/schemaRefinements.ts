import type { z } from 'zod';
import type { Scenario, Update } from './types';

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
  for (let i = 0; i < sortedSlots.length; i++) {
    const slot = sortedSlots[i];
    if (!slot) continue;
    if (slot.index !== i) {
      ctx.addIssue({
        code: 'custom',
        path: ['slots'],
        message: `Slot indices must be contiguous 0..${sortedSlots.length - 1}; found index ${slot.index} at position ${i}`,
      });
      break;
    }
    if (i > 0) {
      const prev = sortedSlots[i - 1];
      if (prev && slot.day < prev.day) {
        ctx.addIssue({
          code: 'custom',
          path: ['slots'],
          message: `Slot days must be non-decreasing; slot "${slot.id}" (day ${slot.day}) follows "${prev.id}" (day ${prev.day})`,
        });
        break;
      }
    }
  }

  const slotIdSet = new Set(scenario.slots.map((s) => s.id));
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
    if (ev.scheduledSlotId !== undefined) {
      checkSlotRef(slotIdSet, ev.scheduledSlotId, ['events', eIdx, 'scheduledSlotId'], ctx);
    }
    ev.allowedSlotIds?.forEach((sId, sIdx) =>
      checkSlotRef(slotIdSet, sId, ['events', eIdx, 'allowedSlotIds', sIdx], ctx),
    );
  });
  scenario.updates.forEach((upd, uIdx) => {
    if (upd.atSlotId !== null) {
      checkSlotRef(slotIdSet, upd.atSlotId, ['updates', uIdx, 'atSlotId'], ctx);
    }
    if (
      upd.type === 'SPEAKER_CANCEL' ||
      upd.type === 'VENUE_CLOSE' ||
      upd.type === 'VOLUNTEER_UNAVAILABLE'
    ) {
      upd.slotIds?.forEach((sId, sIdx) =>
        checkSlotRef(slotIdSet, sId, ['updates', uIdx, 'slotIds', sIdx], ctx),
      );
    } else if (upd.type === 'VENUE_ADD') {
      upd.venue.closedSlotIds.forEach((sId, sIdx) =>
        checkSlotRef(slotIdSet, sId, ['updates', uIdx, 'venue', 'closedSlotIds', sIdx], ctx),
      );
    } else if (upd.type === 'EVENT_ADD') {
      if (upd.event.scheduledSlotId !== undefined) {
        checkSlotRef(
          slotIdSet,
          upd.event.scheduledSlotId,
          ['updates', uIdx, 'event', 'scheduledSlotId'],
          ctx,
        );
      }
      upd.event.allowedSlotIds?.forEach((sId, sIdx) =>
        checkSlotRef(slotIdSet, sId, ['updates', uIdx, 'event', 'allowedSlotIds', sIdx], ctx),
      );
    }
  });
}
