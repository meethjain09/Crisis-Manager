import { z } from 'zod';
import type { EventCategory, Scenario } from './types';

const idSchema = z.string().trim().min(1).max(64);
const timeSchema = z.string().regex(/^\d{2}:\d{2}$/, 'Expected HH:MM time format');

const EVENT_CATEGORIES: [EventCategory, ...EventCategory[]] = [
  'keynote',
  'workshop',
  'competition',
  'cultural',
  'talk',
  'other',
];

export const SlotSchema = z.object({
  id: idSchema,
  index: z.number().int().min(0),
  day: z.number().int().min(1),
  start: timeSchema,
  end: timeSchema,
  label: z.string().optional(),
});

export const VenueSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1),
  capacity: z.number().int().min(1),
  costPerSlot: z.number().int().min(0),
  closedSlotIds: z.array(idSchema),
});

export const FestEventSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1),
  category: z.enum(EVENT_CATEGORIES),
  priority: z.number().min(1).max(10),
  expectedAttendance: z.number().int().min(0),
  durationSlots: z.number().int().min(1),
  minVolunteers: z.number().int().min(0),
  requiredSkills: z.array(z.string().trim().min(1)).optional(),
  baseCost: z.number().int().min(0),
  sunkCost: z.number().int().min(0).optional(),
  speakerId: idSchema.optional(),
  scheduledSlotId: idSchema.optional(),
  scheduledVenueId: idSchema.optional(),
  allowedSlotIds: z.array(idSchema).optional(),
  initialStatus: z.literal('completed').optional(),
});

export const VolunteerSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1),
  availableSlotIds: z.array(idSchema),
  maxSlots: z.number().int().min(0).optional(),
  skills: z.array(z.string().trim().min(1)).optional(),
});

export const OperatingCostsSchema = z.object({
  volunteerCostPerSlot: z.number().int().min(0),
  fixedOverhead: z.number().int().min(0),
});

const updateBaseShape = {
  id: idSchema,
  atSlotId: idSchema.nullable(),
  description: z.string().optional(),
  completedEventIds: z.array(idSchema).optional(),
};

const SpeakerCancelSchema = z.object({
  ...updateBaseShape,
  type: z.literal('SPEAKER_CANCEL'),
  speakerId: idSchema.optional(),
  eventId: idSchema.optional(),
  slotIds: z.array(idSchema).optional(),
});

const VenueCloseSchema = z.object({
  ...updateBaseShape,
  type: z.literal('VENUE_CLOSE'),
  venueIds: z.array(idSchema).min(1),
  slotIds: z.array(idSchema).optional(),
});

const SponsorWithdrawSchema = z.object({
  ...updateBaseShape,
  type: z.literal('SPONSOR_WITHDRAW'),
  amount: z.number().int().positive().optional(),
  percent: z.number().gt(0).max(100).optional(),
  sponsorName: z.string().optional(),
});

const BudgetChangeSchema = z.object({
  ...updateBaseShape,
  type: z.literal('BUDGET_CHANGE'),
  newBudget: z.number().int().min(0).optional(),
  delta: z.number().int().optional(),
  percentDelta: z.number().min(-100).max(500).optional(),
});

const VolunteerUnavailableSchema = z.object({
  ...updateBaseShape,
  type: z.literal('VOLUNTEER_UNAVAILABLE'),
  volunteerIds: z.array(idSchema).min(1),
  slotIds: z.array(idSchema).optional(),
});

const AttendanceChangeSchema = z.object({
  ...updateBaseShape,
  type: z.literal('ATTENDANCE_CHANGE'),
  eventId: idSchema,
  expectedAttendance: z.number().int().min(0),
});

const VenueAddSchema = z.object({
  ...updateBaseShape,
  type: z.literal('VENUE_ADD'),
  venue: VenueSchema,
});

const EventCancelSchema = z.object({
  ...updateBaseShape,
  type: z.literal('EVENT_CANCEL'),
  eventId: idSchema,
});

const CostChangeSchema = z.object({
  ...updateBaseShape,
  type: z.literal('COST_CHANGE'),
  eventId: idSchema.optional(),
  venueId: idSchema.optional(),
  baseCost: z.number().int().min(0).optional(),
  costPerSlot: z.number().int().min(0).optional(),
  volunteerCostPerSlot: z.number().int().min(0).optional(),
  fixedOverhead: z.number().int().min(0).optional(),
});

const EventAddSchema = z.object({
  ...updateBaseShape,
  type: z.literal('EVENT_ADD'),
  event: FestEventSchema,
});

export const UpdateSchema = z
  .discriminatedUnion('type', [
    SpeakerCancelSchema,
    VenueCloseSchema,
    SponsorWithdrawSchema,
    BudgetChangeSchema,
    VolunteerUnavailableSchema,
    AttendanceChangeSchema,
    VenueAddSchema,
    EventCancelSchema,
    CostChangeSchema,
    EventAddSchema,
  ])
  .superRefine((update, ctx) => {
    switch (update.type) {
      case 'SPEAKER_CANCEL':
        if (update.speakerId === undefined && update.eventId === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'SPEAKER_CANCEL requires at least one of speakerId or eventId',
          });
        }
        break;
      case 'SPONSOR_WITHDRAW':
        if (update.amount === undefined && update.percent === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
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
            code: z.ZodIssueCode.custom,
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
            code: z.ZodIssueCode.custom,
            message:
              'COST_CHANGE requires at least one of baseCost, costPerSlot, volunteerCostPerSlot, or fixedOverhead',
          });
        }
        if (update.baseCost !== undefined && update.eventId === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['eventId'],
            message: 'COST_CHANGE with baseCost requires eventId',
          });
        }
        if (update.costPerSlot !== undefined && update.venueId === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['venueId'],
            message: 'COST_CHANGE with costPerSlot requires venueId',
          });
        }
        break;
      }
      default:
        break;
    }
  });

function checkUniqueIds(
  items: readonly { id: string }[],
  collection: string,
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  items.forEach((item, idx) => {
    if (seen.has(item.id)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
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
      code: z.ZodIssueCode.custom,
      path,
      message: `Unknown slotId "${slotId}"`,
    });
  }
}

export const ScenarioSchema: z.ZodType<Scenario> = z
  .object({
    name: z.string().trim().min(1),
    currency: z.literal('INR'),
    totalAttendees: z.number().int().min(0).optional(),
    budget: z.number().int().min(0),
    slots: z.array(SlotSchema).min(1),
    venues: z.array(VenueSchema).min(1),
    events: z.array(FestEventSchema).min(1),
    volunteers: z.array(VolunteerSchema),
    operatingCosts: OperatingCostsSchema,
    updates: z.array(UpdateSchema),
  })
  .superRefine((scenario, ctx) => {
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
          code: z.ZodIssueCode.custom,
          path: ['slots'],
          message: `Slot indices must be contiguous 0..${sortedSlots.length - 1}; found index ${slot.index} at position ${i}`,
        });
        break;
      }
      if (i > 0) {
        const prev = sortedSlots[i - 1];
        if (prev && slot.day < prev.day) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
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
    });
  });

export function safeParseScenarioStrict(
  input: unknown,
): z.SafeParseReturnType<unknown, Scenario> {
  return ScenarioSchema.safeParse(input);
}

export function parseScenarioStrict(input: unknown): Scenario {
  const result = ScenarioSchema.safeParse(input);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid scenario: ${details}`);
  }
  return result.data;
}
