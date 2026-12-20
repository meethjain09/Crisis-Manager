export type SlotId = string;
export type VenueId = string;
export type EventId = string;
export type VolunteerId = string;
export type UpdateId = string;

/** Discrete festival time slot. `index` is unique 0-based chronological order across all days. */
export interface Slot {
  id: SlotId;
  index: number;
  day: number;      // 1-based day number
  start: string;    // "HH:MM"
  end: string;      // "HH:MM"
  label?: string;
}

export interface Venue {
  id: VenueId;
  name: string;
  capacity: number;         // max attendees (>= 1)
  costPerSlot: number;      // integer INR (>= 0)
  closedSlotIds: SlotId[];  // initially unavailable slots
}

export type EventCategory = 'keynote' | 'workshop' | 'competition' | 'cultural' | 'talk' | 'other';

export interface FestEvent {
  id: EventId;
  name: string;
  category: EventCategory;
  priority: number;             // 1..10 (10 = highest priority)
  expectedAttendance: number;   // integer >= 0
  durationSlots: number;        // consecutive slots on the SAME day (>= 1)
  minVolunteers: number;        // integer >= 0
  /** If non-empty, each listed skill must be possessed by at least one assigned volunteer. */
  requiredSkills?: string[];
  baseCost: number;             // integer INR >= 0, paid only if event runs
  /** Optional non-refundable sunk cost (integer INR >= 0) retained even if cancelled; defaults to 0. */
  sunkCost?: number;
  speakerId?: string;
  scheduledSlotId?: SlotId;     // baseline timetable start slot (optional)
  scheduledVenueId?: VenueId;   // baseline timetable room (optional)
  /** If defined, start slotId MUST belong to this list (empty array = zero valid start slots). */
  allowedSlotIds?: SlotId[];
  /** Optional flag if baseline timetable already considers this event completed at Step 0. */
  initialStatus?: 'completed';
}

export interface Volunteer {
  id: VolunteerId;
  name: string;
  availableSlotIds: SlotId[];   // shift coverage
  maxSlots?: number;            // optional cap on total assigned slots across festival (>= 0)
  skills?: string[];            // optional skill tags
}

export interface OperatingCosts {
  volunteerCostPerSlot: number; // integer INR >= 0 per assigned volunteer per slot
  fixedOverhead: number;        // integer INR >= 0 always spent across the festival
}

export interface UpdateBase {
  id: UpdateId;
  /**
   * Update takes effect at the START of `atSlotId`.
   * Events finishing before `atSlotId` are `completed` (locked).
   * Multi-slot events spanning `atSlotId` are `in_progress` (locked unless emergency room/event invalidated).
   * `null` = before festival starts (Step 0 baseline revision, no past slots).
   */
  atSlotId: SlotId | null;
  description?: string;
  /** Optional explicit list of event IDs newly marked completed before this update. */
  completedEventIds?: EventId[];
}

export interface RestartProposal {
  eventId: EventId;
  attempt: number;
  revision: number;
  scheduleKey: string;
  slotIds: SlotId[];
  venueId: VenueId;
  volunteerIds: VolunteerId[];
  extraCost: number;
  remainingFunds: number;
}

export type Update =
  | (UpdateBase & { type: 'RESTART_APPROVE'; proposal: RestartProposal })
  | (UpdateBase & {
      type: 'SPEAKER_CANCEL';
      speakerId?: string;
      eventId?: EventId;
      /** Omit = speaker cancelled for entire festival; provide = unavailable only in these slots. */
      slotIds?: SlotId[];
    })
  | (UpdateBase & {
      type: 'VENUE_CLOSE';
      venueIds: VenueId[];
      /** Omit = closed from `atSlotId` (or festival start if null) onward; provide = closed in these slots. */
      slotIds?: SlotId[];
    })
  | (UpdateBase & {
      type: 'SPONSOR_WITHDRAW';
      amount?: number;          // integer INR > 0 deducted from current budget
      percent?: number;         // percentage (0 < percent <= 100) deducted from current budget
      sponsorName?: string;
    })
  | (UpdateBase & {
      type: 'BUDGET_CHANGE';
      newBudget?: number;       // integer INR >= 0
      delta?: number;           // signed integer INR
      percentDelta?: number;    // signed percentage (-100 .. +500)
    })
  | (UpdateBase & {
      type: 'VOLUNTEER_UNAVAILABLE';
      volunteerIds: VolunteerId[];
      slotIds?: SlotId[];
    })
  | (UpdateBase & {
      type: 'ATTENDANCE_CHANGE';
      eventId: EventId;
      expectedAttendance: number;
    })
  | (UpdateBase & {
      type: 'VENUE_ADD';
      venue: Venue;
    })
  | (UpdateBase & {
      type: 'EVENT_CANCEL';
      eventId: EventId;
    })
  | (UpdateBase & {
      type: 'COST_CHANGE';
      eventId?: EventId;
      venueId?: VenueId;
      baseCost?: number;
      costPerSlot?: number;
      volunteerCostPerSlot?: number;
      fixedOverhead?: number;
    })
  | (UpdateBase & {
      type: 'EVENT_ADD';
      event: FestEvent;
    });

export type UpdateType = Update['type'];

export interface Scenario {
  name: string;
  currency: 'INR';
  totalAttendees?: number;
  budget: number;               // integer INR >= 0
  slots: Slot[];
  venues: Venue[];
  events: FestEvent[];
  volunteers: Volunteer[];
  operatingCosts: OperatingCosts;
  updates: Update[];            // processed strictly in array order
}

export type EventStatus = 'completed' | 'in_progress' | 'scheduled' | 'cancelled';

export type StepDisposition = 'initial' | 'added' | 'unchanged' | 'moved' | 'restaffed' | 'locked' | 'cancelled_now' | 'cancelled_prev' | 'reinstated';

export interface CostBreakdown {
  base: number;
  venue: number;
  staff: number;
  sunk: number;
  total: number;
}

export interface EventAttempt {
  number: number;
  venueId: VenueId;
  volunteerIds: VolunteerId[];
  fixedFee: number;
  worked: { slotId: SlotId; venueRate: number; staffRate: number; end: string }[];
  stoppedAt?: SlotId;
  cause?: string;
}

export interface Assignment {
  attempts?: EventAttempt[];
  interrupted?: boolean;
  recovery?: 'ordinary' | 'approval' | 'blocked';
  incurred?: number;
  eventId: EventId;
  slotId: SlotId | null;        // start slot; null when cancelled
  slotIds: SlotId[];            // all occupied consecutive slots; [] when cancelled
  venueId: VenueId | null;      // assigned room; null when cancelled
  volunteerIds: VolunteerId[];  // assigned staff; [] when cancelled
  status: EventStatus;
  disposition: StepDisposition;
  locked: boolean;
  cost: CostBreakdown;
  effectiveAttendance?: number;
  effectivePriority?: number;
}

export type ChangeAction =
  | 'scheduled'
  | 'moved_venue'
  | 'moved_slot'
  | 'moved_slot_and_venue'
  | 'restaffed'
  | 'cancelled'
  | 'reinstated'
  | 'locked'
  | 'attendance_updated'
  | 'cost_updated';

export type ReasonCode =
  | 'INITIAL_PLAN'
  | 'TIMETABLE_INFEASIBLE'
  | 'VENUE_CLOSED'
  | 'SPEAKER_CANCELLED'
  | 'OVER_BUDGET'
  | 'ROOM_DOWNSIZED_FOR_BUDGET'
  | 'CHAIN_SWAPPED'
  | 'NO_CAPACITY'
  | 'NO_STAFF'
  | 'NO_SLOT'
  | 'BUMPED_BY_HIGHER_PRIORITY'
  | 'FUNDS_OR_ROOM_FREED'
  | 'ATTENDANCE_CHANGED'
  | 'VOLUNTEER_UNAVAILABLE'
  | 'MANUAL_CANCEL'
  | 'COST_CHANGED'
  | 'EVENT_COMPLETED_LOCKED'
  | 'EVENT_ADDED';

export interface Placement {
  slotIds?: SlotId[];
  slotId: SlotId | null;
  venueId: VenueId | null;
  volunteerIds: VolunteerId[];
}

export interface ChangeLogEntry {
  cause?: string;
  statusBefore?: EventStatus | null;
  statusAfter?: EventStatus;
  attendanceBefore?: number;
  attendanceAfter?: number;
  costBreakdownBefore?: CostBreakdown | null;
  costBreakdownAfter?: CostBreakdown;
  updateId: UpdateId | null;
  eventId: EventId;
  action: ChangeAction;
  from: Placement | null;
  to: Placement | null;
  reasonCode: ReasonCode;
  reason: string;
  costBefore?: number;
  costAfter?: number;
  costDelta?: number;
}

export interface Impact {
  overheadDelta?: number;
  budgetDelta?: number;
  noEffect?: boolean;
  budgetBefore: number;
  budgetAfter: number;
  eventsCompletedLocked: number;
  eventsKept: number;
  eventsMoved: number;
  eventsCancelledNow: number;
  eventsReinstated: number;
  spendDelta: number;
  attendanceServedDelta: number;
  priorityScoreDelta: number;
}

export type ViolationCode =
  | 'CAPACITY'
  | 'VENUE_CLOSED'
  | 'VENUE_DOUBLE_BOOKED'
  | 'VOLUNTEER_DOUBLE_BOOKED'
  | 'VOLUNTEER_UNAVAILABLE'
  | 'VOLUNTEER_MAX_SLOTS'
  | 'SKILL_MISMATCH'
  | 'UNDERSTAFFED'
  | 'SPEAKER_DOUBLE_BOOKED'
  | 'SPEAKER_UNAVAILABLE'
  | 'OVER_BUDGET'
  | 'INVALID_DRAFT'
  | 'INVALID_SLOT'
  | 'PAST_SLOT_ASSIGNMENT'
  | 'CROSSES_DAY'
  | 'NOT_ALLOWED_SLOT'
  | 'LOCKED_CHANGED'
  | 'COST_MISMATCH'
  | 'CHANGELOG_INCONSISTENT'
  | 'UNKNOWN_REFERENCE';

export interface Violation {
  code: ViolationCode;
  eventId?: EventId;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  violations: Violation[];
}

export interface BudgetSearchReport {
  method: 'exact' | 'heuristic';
  limitReached: boolean;
  outcome: 'feasible' | 'deficit' | 'unresolved';
  deficit?: number;
}

export interface Snapshot {
  scenarioRevision?: string;
  rulesVersion?: string;
  search?: BudgetSearchReport;
  restartProposals?: RestartProposal[];
  step: number;                  // 0 = starting plan, k = after k-th update
  updateId: UpdateId | null;
  updateSummary: string;
  clockSlotId: SlotId | null;
  budget: number;
  fixedOverhead: number;
  lockedSpend: number;
  incurredSpend: number;
  bookedSpend: number;
  commitmentDeficit: number;
  totalSpend: number;
  remainingFunds: number;
  assignments: Assignment[];
  unassignedVolunteerIds: VolunteerId[];
  unassignedBySlot: Record<SlotId, VolunteerId[]>;
  changeLog: ChangeLogEntry[];
  impact: Impact;
  validation: ValidationResult;
}

export interface SolveResult {
  scenarioRevision: string;
  rulesVersion: string;
  scenarioName: string;
  snapshots: Snapshot[];
  final: Snapshot;
}
