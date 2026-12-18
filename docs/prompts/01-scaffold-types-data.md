# Prompt 01 — Scaffold, domain types, sample data

## Role
You are the Writer on a 48-hour hackathon team. The Orchestrator has fixed the architecture. Your job in this prompt:
set up the project, write the **domain type contract** exactly as specified, cost helpers, and realistic sample data.
**Do NOT write the planner, validator or UI yet.**

## Read first
- `PROJECT_MEMORY.md` (problem, decisions, folder layout)
- `docs/prompts/README.md` (your operating rules + report template)

## Tasks

### 1. Scaffold (repo root, not a subfolder)
- Vite + React 19 + TypeScript (`npm create vite@latest . -- --template react-ts` or equivalent, keep root files).
- Tailwind CSS v4 via `@tailwindcss/vite` plugin; `src/index.css` contains `@import "tailwindcss";`.
- Vitest (node environment for engine tests). Test files live in `tests/**/*.test.ts`.
- `tsx` as dev dependency for running TS scripts.
- `tsconfig` strict mode on, plus `noUncheckedIndexedAccess: true`, `noImplicitReturns: true`.
- `package.json` scripts: `dev`, `build`, `preview`, `test` (`vitest run`), `typecheck` (`tsc -b --noEmit` or equivalent that checks app + tests), `lint`, `check-data` (`tsx scripts/check-data.ts`).
- `.gitignore` covers `node_modules`, `dist`, `.env*` except `.env.example`, `.vercel`.
- `.env.example` with `GEMINI_API_KEY=` and `NVIDIA_NIM_API_KEY=` (empty values, comment: server-side only, optional).
- Replace the Vite demo `App.tsx` with a minimal placeholder: page title "Crisis Manager — Festival Disruption Planner" and a one-line description. Remove demo assets/CSS.

### 2. Domain types — `src/engine/types.ts`
Write EXACTLY this contract (you may add JSDoc comments; do not rename or remove fields):

```ts
export type SlotId = string;
export type VenueId = string;
export type EventId = string;
export type VolunteerId = string;
export type UpdateId = string;

/** Discrete time slot. `index` is the global chronological order (0-based, unique). */
export interface Slot {
  id: SlotId;
  index: number;
  day: number;      // 1-based
  start: string;    // "HH:MM"
  end: string;      // "HH:MM"
}

export interface Venue {
  id: VenueId;
  name: string;
  capacity: number;        // max people
  costPerSlot: number;     // INR, integer
  closedSlotIds: SlotId[]; // slots where venue is unavailable
}

export type EventCategory = 'keynote' | 'workshop' | 'competition' | 'cultural' | 'talk' | 'other';

export interface FestEvent {
  id: EventId;
  name: string;
  category: EventCategory;
  priority: number;            // 1..10, 10 = most important
  expectedAttendance: number;
  durationSlots: number;       // consecutive slots on the SAME day
  minVolunteers: number;
  baseCost: number;            // INR: speaker fee, materials, etc. Paid only if the event runs
  speakerId?: string;
  scheduledSlotId?: SlotId;    // from the published timetable (start slot), optional
  scheduledVenueId?: VenueId;  // from the published timetable, optional
  allowedSlotIds?: SlotId[];   // if present, event may only START in these slots
}

export interface Volunteer {
  id: VolunteerId;
  name: string;
  availableSlotIds: SlotId[];  // shift coverage
  maxSlots?: number;           // optional cap on total assigned slots
}

export interface OperatingCosts {
  volunteerCostPerSlot: number; // INR per volunteer per slot (meals/stipend)
  fixedOverhead: number;        // INR, always spent (security, sound, etc.)
}

interface UpdateBase {
  id: UpdateId;
  /** Update takes effect at the START of this slot. Events starting before it are frozen. null = before festival. */
  atSlotId: SlotId | null;
  description?: string;
}

export type Update = UpdateBase & (
  | { type: 'SPEAKER_CANCEL'; eventId?: EventId; speakerId?: string }
  | { type: 'VENUE_CLOSE'; venueIds: VenueId[]; slotIds?: SlotId[] } // no slotIds = closed for rest of festival
  | { type: 'SPONSOR_WITHDRAW'; amount: number; sponsorName?: string }
  | { type: 'BUDGET_CHANGE'; newBudget?: number; delta?: number }
  | { type: 'VOLUNTEER_UNAVAILABLE'; volunteerIds: VolunteerId[]; slotIds?: SlotId[] }
  | { type: 'ATTENDANCE_CHANGE'; eventId: EventId; expectedAttendance: number }
  | { type: 'VENUE_ADD'; venue: Venue }
  | { type: 'EVENT_CANCEL'; eventId: EventId }
  | { type: 'COST_CHANGE'; eventId?: EventId; venueId?: VenueId; baseCost?: number; costPerSlot?: number }
);
export type UpdateType = Update['type'];

export interface Scenario {
  name: string;
  currency: 'INR';
  budget: number;              // total funds available for the whole festival
  slots: Slot[];
  venues: Venue[];
  events: FestEvent[];
  volunteers: Volunteer[];
  operatingCosts: OperatingCosts;
  updates: Update[];           // processed strictly in array order
}

export type EventStatus = 'scheduled' | 'in_progress' | 'completed' | 'cancelled';

export interface CostBreakdown {
  base: number;
  venue: number;
  staff: number;
  total: number;
}

export interface Assignment {
  eventId: EventId;
  slotId: SlotId | null;       // start slot; null when cancelled/unplaced
  slotIds: SlotId[];           // all occupied slots (length = durationSlots), [] when cancelled
  venueId: VenueId | null;
  volunteerIds: VolunteerId[];
  status: EventStatus;
  locked: boolean;             // true if started before current clock (cannot change)
  cost: CostBreakdown;         // all zeros when cancelled
}

export type ChangeAction =
  | 'scheduled' | 'moved_venue' | 'moved_slot' | 'moved_slot_and_venue'
  | 'restaffed' | 'cancelled' | 'reinstated' | 'locked';

export type ReasonCode =
  | 'INITIAL_PLAN' | 'TIMETABLE_INFEASIBLE' | 'VENUE_CLOSED' | 'SPEAKER_CANCELLED'
  | 'OVER_BUDGET' | 'NO_CAPACITY' | 'NO_STAFF' | 'NO_SLOT' | 'BUMPED_BY_HIGHER_PRIORITY'
  | 'FUNDS_FREED' | 'ATTENDANCE_CHANGED' | 'VOLUNTEER_UNAVAILABLE' | 'MANUAL_CANCEL'
  | 'COST_CHANGED' | 'EVENT_STARTED';

export interface Placement { slotId: SlotId | null; venueId: VenueId | null }

export interface ChangeLogEntry {
  updateId: UpdateId | null;   // null for initial plan
  eventId: EventId;
  action: ChangeAction;
  from: Placement | null;
  to: Placement | null;
  reasonCode: ReasonCode;
  reason: string;              // human-readable, specific (names rooms, capacities, amounts)
}

export interface Impact {
  eventsKept: number;
  eventsMoved: number;
  eventsCancelled: number;
  eventsReinstated: number;
  spendDelta: number;
  attendanceServedDelta: number;
  priorityScoreDelta: number;
}

export type ViolationCode =
  | 'CAPACITY' | 'VENUE_CLOSED' | 'VENUE_DOUBLE_BOOKED' | 'VOLUNTEER_DOUBLE_BOOKED'
  | 'VOLUNTEER_UNAVAILABLE' | 'VOLUNTEER_MAX_SLOTS' | 'UNDERSTAFFED' | 'OVER_BUDGET'
  | 'INVALID_SLOT' | 'CROSSES_DAY' | 'NOT_ALLOWED_SLOT' | 'LOCKED_CHANGED'
  | 'COST_MISMATCH' | 'SPEAKER_UNAVAILABLE' | 'UNKNOWN_REFERENCE';

export interface Violation { code: ViolationCode; eventId?: EventId; message: string }
export interface ValidationResult { valid: boolean; violations: Violation[] }

export interface Snapshot {
  step: number;                // 0 = initial plan, k = after k-th update
  updateId: UpdateId | null;
  updateSummary: string;
  clockSlotId: SlotId | null;
  budget: number;
  totalSpend: number;          // fixedOverhead + sum of non-cancelled assignment costs
  remainingFunds: number;      // budget - totalSpend (never negative in a valid plan)
  assignments: Assignment[];   // one per event, same order as scenario.events
  unassignedVolunteerIds: VolunteerId[]; // volunteers on no non-cancelled event
  changeLog: ChangeLogEntry[]; // changes made in THIS step only
  impact: Impact;              // vs previous snapshot (zeros for step 0)
  validation: ValidationResult;
}

export interface SolveResult {
  scenarioName: string;
  snapshots: Snapshot[];
  final: Snapshot;
}
```

### 3. Cost + slot helpers — `src/engine/cost.ts` and `src/engine/slots.ts`
- `slots.ts`: `buildSlotIndex(slots)` → `Map<SlotId, Slot>`; `getOccupiedSlots(slots, startSlotId, durationSlots): SlotId[] | null` (returns null if it would run past the end or cross into another day — slots are consecutive only if same `day` and consecutive `index`).
- `cost.ts`: `computeEventCost(event, venue, volunteerCount, operatingCosts): CostBreakdown` where
  `base = event.baseCost`, `venue = venue.costPerSlot * event.durationSlots`,
  `staff = volunteerCount * operatingCosts.volunteerCostPerSlot * event.durationSlots`, `total = sum`.
  `ZERO_COST` constant. All integer INR (use `Math.round` defensively).
- `src/engine/index.ts` re-exports types and helpers.

### 4. Sample data — `samples/default-scenario.json` (hand-curated, realistic Indian college fest)
- Name: "Techfest 2026 — Crisis Manager Default". Budget **500000**.
- **2 days × 6 slots = 12 slots**: each day 09:00–10:30, 10:30–12:00, 12:00–13:30, 14:00–15:30, 15:30–17:00, 17:00–18:30. IDs `D1S1`…`D2S6`.
- **10 venues** `V01`…`V10`, capacities exactly: 1500 (Main Auditorium), 800 (Open Air Theatre), 500 (Convention Hall), 300 (Seminar Hall A), 250 (Seminar Hall B), **220 (Lecture Hall 220)**, 200 (Design Studio), 150 (CS Lab Complex), **120 (Room 120)**, 80 (Robotics Lab). Cost per slot scales with capacity (roughly 2,000–15,000 INR).
- **30 events** `E01`…`E30` with a published timetable (`scheduledSlotId`, `scheduledVenueId`) that is feasible: mix of keynotes, workshops, competitions, cultural, talks; priorities 1–10; durations 1–2 slots; minVolunteers 2–8; baseCost 3,000–40,000; every keynote/talk has a `speakerId`. Total distinct attendance across events should feel like a 5,000-person fest (big keynote ~1,200, cultural night ~1,400 in Main Auditorium/OAT).
- One event MUST be **"E12 — Generative AI Hands-on Workshop", category workshop, expectedAttendance 200, scheduled in V04 (Seminar Hall A, 300 seats)**, on Day 2, with **V06 (220) and V09 (120) both free** at its slot in the timetable.
- **50 volunteers** `VOL01`…`VOL50` with realistic shifts: mixes of Day1 full, Day2 full, mornings only (S1–S3), afternoons only (S4–S6), both days. Some with `maxSlots`.
- `operatingCosts`: volunteerCostPerSlot **150**, fixedOverhead **40000**.
- **Calibration:** total cost of the full published timetable (fixedOverhead + every event at its timetable venue with exactly `minVolunteers` staff) must be between **4,30,000 and 4,90,000** (feasible at 5L, infeasible at 3.5L, forcing hard choices). Staffing must be feasible: in every slot, the sum of `minVolunteers` of events running then ≤ volunteers available in that slot (with ≥20% slack).
- `updates` (in this order):
  1. `U1` at `D1S4`: SPEAKER_CANCEL for one Day-1 afternoon/evening talk with a speakerId.
  2. `U2` at `D2S1`: VENUE_CLOSE for `V04` and one other venue (choose one hosting a Day-2 event), no slotIds (closed for rest of fest). Description e.g. "Water leakage in academic block".
  3. `U3` at `D2S2`: SPONSOR_WITHDRAW amount **150000** (budget 5L → 3.5L), sponsorName fictional.
  Make sure E12 is scheduled at or after `D2S3` so it is still upcoming when U2 and U3 apply.

### 5. Sample data — `samples/demo-case.json` (small, focused, the official demo case)
- Budget 500000; 1 day, 4 slots; 4 venues: `HALL300` (300, will close), `R120` (120), `L220` (220), `AUD` (600).
- 5 events including `WS200` (workshop, attendance 200, priority 8, scheduled in HALL300 at slot 3). L220 and R120 free at slot 3.
- 15 volunteers, enough to staff everything.
- Calibrate costs so that: full plan fits 500000; after budget drops to 350000, keeping WS200 in L220 is affordable **only if** at least one low-priority (≤3) event is cancelled. Include at least one low-priority event with a high baseCost.
- Do NOT add extra fields to the JSON. Write the expected outcome (WS200 → L220, which event gets cut, why R120 is rejected) in `samples/README.md`.
- Updates: `U1` at slot 2: SPONSOR_WITHDRAW 150000; `U2` at slot 2: VENUE_CLOSE `HALL300`.

### 6. Data check script — `scripts/check-data.ts`
Loads both samples, and prints + asserts (exit code 1 on failure):
- counts (slots, venues, events, volunteers), unique IDs, all references valid (scheduled slot/venue, allowedSlotIds, update targets)
- each timetable placement: capacity ≥ attendance, fits in day, no venue double-booking
- per-slot staffing demand vs available volunteers
- total timetable cost vs budget (print it in INR with Indian grouping, e.g. ₹4,62,300)

### 7. Tests — `tests/cost.test.ts`, `tests/slots.test.ts`
- cost breakdown math, zero cost, rounding
- `getOccupiedSlots`: normal, 2-slot event, crossing day returns null, past end returns null
- samples load and satisfy the type (import JSON, cast through a small runtime check of required keys)

## Constraints
- TypeScript strict, no `any` (use `unknown` + narrowing).
- Engine files must not import React or browser APIs.
- Keep files small and focused; complete code, no placeholders.

## Verify (all must pass, paste summaries in report)
```
npm run typecheck
npm run lint
npm test
npm run check-data
npm run build
```

## Commit
`chore(p01): scaffold vite+react+ts, domain types, cost helpers, sample scenarios` → push.
Then write `docs/reports/01-report.md` (include the computed timetable cost of both samples and which venue you chose for U2) and push again (or include in the same commit).
