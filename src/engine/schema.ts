import { z } from 'zod';
import { refineScenarioReferences, refineUpdatePayload } from './schemaRefinements.js';
import { parseTimeMinutes } from './slots.js';
import type { EventCategory, Scenario } from './types.js';

const idSchema = z.string().trim().min(1).max(64);
const startTimeSchema = z.string().refine(
  (val) => parseTimeMinutes(val, false) !== null,
  'Invalid HH:MM start time (expected 00:00..23:59)',
);
const endTimeSchema = z.string().refine(
  (val) => parseTimeMinutes(val, true) !== null,
  'Invalid HH:MM end time (expected 00:01..24:00)',
);

const EVENT_CATEGORIES: [EventCategory, ...EventCategory[]] = [
  'keynote',
  'workshop',
  'competition',
  'cultural',
  'talk',
  'other',
];

export const SlotSchema = z
  .object({
    id: idSchema,
    index: z.number().int().min(0),
    day: z.number().int().min(1),
    start: startTimeSchema,
    end: endTimeSchema,
    label: z.string().optional(),
  })
  .refine(
    (slot) => {
      const s = parseTimeMinutes(slot.start, false);
      const e = parseTimeMinutes(slot.end, true);
      return s !== null && e !== null && s < e;
    },
    { message: 'Slot start time must be strictly before end time', path: ['end'] },
  );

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

const RestartApprovalSchema = z.object({
  ...updateBaseShape,
  type: z.literal('RESTART_APPROVE'),
  proposal: z.object({
    eventId: idSchema,
    attempt: z.number().int().positive(),
    revision: z.number().int().nonnegative(),
    scheduleKey: z.string().min(1),
    slotIds: z.array(idSchema).min(1),
    venueId: idSchema,
    volunteerIds: z.array(idSchema),
    extraCost: z.number().int().nonnegative(),
    remainingFunds: z.number().int().nonnegative(),
  }).strict(),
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
    RestartApprovalSchema,
  ])
  .superRefine(refineUpdatePayload);

export const DisruptionSchema = UpdateSchema.refine(u => u.type !== 'RESTART_APPROVE', 'Restarts require organizer approval');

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
  .superRefine(refineScenarioReferences);

export function safeParseScenarioStrict(input: unknown) {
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
