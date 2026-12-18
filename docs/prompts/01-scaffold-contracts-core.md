# Prompt 01 — Scaffold, Strict Tooling, Domain Contracts, Schemas, Slot & Cost Math

## Role & Rules
You are the **Writer** (code executor). Follow `PROJECT_MEMORY.md` and `docs/prompts/README.md` strictly.
- **Do NOT** run interactive `npm create vite` (the repository is non-empty and interactive scaffolding can overwrite `PROJECT_MEMORY.md` / `docs/`). Create config files directly as specified below and run `npm install`.
- **Do NOT** implement the validator, planner, update processor, sample JSONs, API routes, or full UI yet (those belong to P02–P08).
- **Zero placeholders** (`// ... rest of code` forbidden), **zero `any`**, **zero `Math.random()`**, every `.ts` / `.tsx` file **under 300 lines**.

## Read First
- `PROJECT_MEMORY.md`
- `docs/prompts/README.md`

---

## Task 1 — Project Scaffold & Strict Config Files (Repo Root)

### 1.1 `package.json`
Create `package.json` with these exact scripts and dependencies, then run `npm install`:

```json
{
  "name": "crisis-manager",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview",
    "typecheck": "tsc --noEmit",
    "lint": "eslint . --max-warnings 0",
    "test": "vitest run"
  },
  "dependencies": {
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "zod": "^3.24.2"
  },
  "devDependencies": {
    "@eslint/js": "^9.21.0",
    "@tailwindcss/vite": "^4.0.9",
    "@types/node": "^22.13.5",
    "@types/react": "^19.0.10",
    "@types/react-dom": "^19.0.4",
    "@vitejs/plugin-react": "^4.3.4",
    "eslint": "^9.21.0",
    "eslint-plugin-react-hooks": "^5.1.0",
    "eslint-plugin-react-refresh": "^0.4.19",
    "globals": "^15.15.0",
    "tailwindcss": "^4.0.9",
    "tsx": "^4.19.3",
    "typescript": "^5.7.3",
    "typescript-eslint": "^8.25.0",
    "vite": "^6.2.0",
    "vitest": "^3.0.7"
  }
}
```

### 1.2 `tsconfig.json`
Check `src`, `tests`, `scripts`, and `api` under strict rules:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "useDefineForClassFields": true,
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "skipLibCheck": true,
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "moduleDetection": "force",
    "noEmit": true,
    "jsx": "react-jsx",
    "types": ["node", "vite/client"],
    "strict": true,
    "noImplicitAny": true,
    "strictNullChecks": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitReturns": true,
    "noFallthroughCasesInSwitch": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "forceConsistentCasingInFileNames": true
  },
  "include": ["src", "tests", "scripts", "api", "vite.config.ts"]
}
```

### 1.3 `vite.config.ts`
Use `vitest/config` (`defineConfig`) with `@vitejs/plugin-react` and `@tailwindcss/vite`:
- `build: { sourcemap: false }`
- `test: { environment: 'node', include: ['tests/**/*.test.{ts,tsx}'] }`

### 1.4 `eslint.config.js`
Flat ESLint 9 config:
- `ignores: ['dist', 'node_modules', 'coverage']`
- Extend `js.configs.recommended` and `...tseslint.configs.recommended`
- Enable `react-hooks` recommended rules and `react-refresh/only-export-components` (warn off or allow constant export) on `**/*.{ts,tsx}`
- Rules:
  - `'@typescript-eslint/no-explicit-any': 'error'`
  - `'@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }]`

### 1.5 `.gitignore` and `.env.example`
- `.gitignore`:
  ```gitignore
  node_modules/
  dist/
  coverage/
  .vercel/
  .env
  .env.*
  !.env.example
  *.log
  ```
- `.env.example`:
  ```dotenv
  # Optional server-side AI keys (NEVER prefix with VITE_).
  # The deterministic Crisis Manager solver works 100% offline without these keys.
  GEMINI_API_KEY=
  NVIDIA_NIM_API_KEY=
  ```

### 1.6 `index.html`, `src/index.css`, `src/main.tsx`, `src/App.tsx`
- `index.html`: `<html lang="en">`, `<meta charset="UTF-8" />`, `<meta name="viewport" content="width=device-width, initial-scale=1.0" />`, `<meta name="referrer" content="strict-origin-when-cross-origin" />`, `<title>Crisis Manager — Festival Disruption Planner</title>`.
- `src/index.css`: Enable Tailwind v4 **class-based Dark Mode** right now so `.dark` on `<html>` works cleanly in P06:
  ```css
  @import "tailwindcss";
  @custom-variant dark (&:where(.dark, .dark *));
  ```
- `src/App.tsx`: Clean minimal shell (`<main id="main-content" className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-50 p-8">`) displaying `<h1>Crisis Manager</h1>` and `<p>Deterministic college festival disruption planner — engine foundation ready.</p>`.
- `src/main.tsx`: Standard React 19 `createRoot` mount importing `./index.css` and `./App.tsx`.

---

## Task 2 — Canonical Domain Contract (`src/engine/types.ts`)

Write `src/engine/types.ts` with **EXACTLY** the types and field names below (do not rename, omit, or weaken any field):

```ts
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

export type EventCategory =
  | 'keynote'
  | 'workshop'
  | 'competition'
  | 'cultural'
  | 'talk'
  | 'other';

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

export type Update =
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

export type StepDisposition =
  | 'initial'
  | 'unchanged'
  | 'moved'
  | 'restaffed'
  | 'locked'
  | 'cancelled_now'
  | 'cancelled_prev'
  | 'reinstated';

export interface CostBreakdown {
  base: number;
  venue: number;
  staff: number;
  sunk: number;
  total: number;
}

export interface Assignment {
  eventId: EventId;
  slotId: SlotId | null;        // start slot; null when cancelled
  slotIds: SlotId[];            // all occupied consecutive slots; [] when cancelled
  venueId: VenueId | null;      // assigned room; null when cancelled
  volunteerIds: VolunteerId[];  // assigned staff; [] when cancelled
  status: EventStatus;
  disposition: StepDisposition;
  locked: boolean;
  cost: CostBreakdown;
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
  slotId: SlotId | null;
  venueId: VenueId | null;
  volunteerIds: VolunteerId[];
}

export interface ChangeLogEntry {
  updateId: UpdateId | null;
  eventId: EventId;
  action: ChangeAction;
  from: Placement | null;
  to: Placement | null;
  reasonCode: ReasonCode;
  reason: string;
}

export interface Impact {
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

export interface RubricScore {
  completedEvents: number;       // 0..30
  budgetEfficiency: number;      // 0..20
  resourceAllocation: number;    // 0..20
  disruptionAdaptation: number;  // 0..20
  consistency: number;           // 0..10
  total: number;                 // 0..100
}

export interface Snapshot {
  step: number;                  // 0 = starting plan, k = after k-th update
  updateId: UpdateId | null;
  updateSummary: string;
  clockSlotId: SlotId | null;
  budget: number;
  fixedOverhead: number;
  lockedSpend: number;
  totalSpend: number;
  remainingFunds: number;
  assignments: Assignment[];
  unassignedVolunteerIds: VolunteerId[];
  unassignedBySlot: Record<SlotId, VolunteerId[]>;
  changeLog: ChangeLogEntry[];
  impact: Impact;
  validation: ValidationResult;
  score: RubricScore;
}

export interface SolveResult {
  scenarioName: string;
  snapshots: Snapshot[];
  final: Snapshot;
}
```

---

## Task 3 — Strict Zod Validation Schemas (`src/engine/schema.ts`)

Write `src/engine/schema.ts` (< 250 lines) exporting:
- `SlotSchema`, `VenueSchema`, `FestEventSchema`, `VolunteerSchema`, `OperatingCostsSchema`, `UpdateSchema`, `ScenarioSchema`
- `parseScenarioStrict(input: unknown): Scenario` (throws a clear `Error` listing field path + message if invalid)
- `safeParseScenarioStrict(input: unknown)` (returns Zod `SafeParseReturnType<unknown, Scenario>`)

Required validations inside `schema.ts`:
1. All IDs (`id`, `venueId`, `slotId`, `eventId`, `volunteerId`) are non-empty trimmed strings (`min(1), max(64)`).
2. `Slot`: `index` integer `>= 0`; `day` integer `>= 1`; `start` and `end` match `/^\d{2}:\d{2}$/`.
3. `Venue`: `capacity` integer `>= 1`; `costPerSlot` integer `>= 0`.
4. `FestEvent`: `priority` number `>= 1 && <= 10`; `expectedAttendance` integer `>= 0`; `durationSlots` integer `>= 1`; `minVolunteers` integer `>= 0`; `baseCost` integer `>= 0`; `sunkCost` optional integer `>= 0`.
5. `Volunteer`: `maxSlots` optional integer `>= 0`.
6. `OperatingCosts`: `volunteerCostPerSlot` integer `>= 0`; `fixedOverhead` integer `>= 0`.
7. `UpdateSchema`:
   - `SPEAKER_CANCEL`: must provide at least one of `speakerId` or `eventId`.
   - `VENUE_CLOSE`: `venueIds` non-empty (`min(1)`).
   - `SPONSOR_WITHDRAW`: must provide at least one of `amount` (integer `> 0`) or `percent` (`> 0 && <= 100`).
   - `BUDGET_CHANGE`: must provide at least one of `newBudget` (integer `>= 0`), `delta` (integer), or `percentDelta` (`>= -100 && <= 500`).
   - `VOLUNTEER_UNAVAILABLE`: `volunteerIds` non-empty (`min(1)`).
   - `COST_CHANGE`: must provide at least one cost numeric field (`baseCost`, `costPerSlot`, `volunteerCostPerSlot`, or `fixedOverhead`), and if `baseCost` is set then `eventId` is required; if `costPerSlot` is set then `venueId` is required.
8. `ScenarioSchema` `.superRefine`:
   - `slots.length >= 1`, `venues.length >= 1`, `events.length >= 1`.
   - Unique IDs within `slots`, `venues`, `events`, `volunteers`, and `updates` (no duplicate IDs in any collection).
   - When `slots` are sorted by `index`, `index` values form a contiguous sequence `0, 1, ..., slots.length - 1` and `day` is non-decreasing (`slot[i].day >= slot[i-1].day`).
   - Notice: Do **NOT** reject an event whose `scheduledSlotId` or `scheduledVenueId` is over-capacity or over-budget inside `ScenarioSchema` — remember Step 0 (`planner.ts`) is responsible for repairing infeasible baseline timetables! Only verify structural & type validity + that referenced `SlotId`s in `Venue.closedSlotIds`, `Volunteer.availableSlotIds`, `FestEvent.scheduledSlotId`, `FestEvent.allowedSlotIds`, and `Update.atSlotId` exist in `Scenario.slots` (or are `null`/`undefined`).

---

## Task 4 — Slot & Clock Helpers (`src/engine/slots.ts`)

Write `src/engine/slots.ts` (< 120 lines) with zero side effects:

1. `sortSlotsChronologically(slots: readonly Slot[]): Slot[]`
   - Returns a new array sorted by `a.index - b.index`.
2. `buildSlotIndex(slots: readonly Slot[]): Map<SlotId, Slot>`
   - Maps `slot.id -> slot`.
3. `getOccupiedSlots(slots: readonly Slot[], startSlotId: SlotId, durationSlots: number): SlotId[] | null`
   - Returns `null` if `!Number.isInteger(durationSlots) || durationSlots < 1`.
   - Finds `startSlot` by `startSlotId`; returns `null` if missing.
   - Builds an index lookup `Map<number, Slot>` (`slot.index -> slot`).
   - For `offset = 0` to `durationSlots - 1`: looks up slot at `startSlot.index + offset`. If missing OR `candidate.day !== startSlot.day`, returns `null`.
   - Returns the ordered `SlotId[]` of length `durationSlots`.
4. `isSlotBeforeClock(slotMap: ReadonlyMap<SlotId, Slot>, slotId: SlotId, clockSlotId: SlotId | null): boolean`
   - If `clockSlotId === null`, returns `false`.
   - Looks up both slots; throws `Error` if either ID is unknown; returns `slot.index < clock.index`.
5. `classifyEventLockAtClock(slotMap: ReadonlyMap<SlotId, Slot>, occupiedSlotIds: readonly SlotId[], clockSlotId: SlotId | null): 'upcoming' | 'in_progress' | 'completed'`
   - If `clockSlotId === null || occupiedSlotIds.length === 0`, returns `'upcoming'`.
   - Looks up `firstSlot = occupiedSlotIds[0]`, `lastSlot = occupiedSlotIds[occupiedSlotIds.length - 1]`, and `clockSlot = clockSlotId` (throws if any slot ID is unknown).
   - If `lastSlot.index < clockSlot.index` -> `'completed'`.
   - If `firstSlot.index < clockSlot.index && clockSlot.index <= lastSlot.index` -> `'in_progress'`.
   - Otherwise (`firstSlot.index >= clockSlot.index`) -> `'upcoming'`.

---

## Task 5 — Integer INR Cost Helpers (`src/engine/cost.ts` & `src/engine/index.ts`)

Write `src/engine/cost.ts` (< 100 lines):

1. `ZERO_COST: Readonly<CostBreakdown> = Object.freeze({ base: 0, venue: 0, staff: 0, sunk: 0, total: 0 })`
2. `computeActiveEventCost(event: Pick<FestEvent, 'baseCost' | 'durationSlots'>, venue: Pick<Venue, 'costPerSlot'>, volunteerCount: number, operatingCosts: Pick<OperatingCosts, 'volunteerCostPerSlot'>): CostBreakdown`
   - Uses `Math.round` defensively on every component:
     - `base = Math.round(event.baseCost)`
     - `venueCost = Math.round(venue.costPerSlot * event.durationSlots)`
     - `staff = Math.round(volunteerCount * operatingCosts.volunteerCostPerSlot * event.durationSlots)`
     - `sunk = 0`
     - `total = base + venueCost + staff`
3. `computeCancelledEventCost(event: Pick<FestEvent, 'sunkCost'>): CostBreakdown`
   - `const sunk = Math.round(event.sunkCost ?? 0);`
   - If `sunk === 0`, return `{ ...ZERO_COST }`; else `{ base: 0, venue: 0, staff: 0, sunk, total: sunk }`.
4. `computeTotalSpend(assignments: readonly Pick<Assignment, 'cost'>[], operatingCosts: Pick<OperatingCosts, 'fixedOverhead'>): number`
   - Returns `Math.round(operatingCosts.fixedOverhead) + assignments.reduce((sum, a) => sum + Math.round(a.cost.total), 0)`.
5. `computeLockedSpend(assignments: readonly Pick<Assignment, 'locked' | 'cost'>[]): number`
   - Returns sum of `Math.round(a.cost.total)` across all assignments with `a.locked === true`.

Create `src/engine/index.ts` re-exporting everything from `./types`, `./schema`, `./slots`, and `./cost`.

---

## Task 6 — Unit Tests (`tests/engine/`)

Create three focused test files:
1. `tests/engine/slots.test.ts`:
   - `getOccupiedSlots`: single-slot event, valid 2-slot same-day event, crossing Day 1 -> Day 2 returns `null`, running past final slot returns `null`, invalid `durationSlots` (`0`, `-1`, `1.5`) or unknown `startSlotId` returns `null`.
   - `isSlotBeforeClock` & `classifyEventLockAtClock`: `clockSlotId = null` -> all `'upcoming'`; finished before clock -> `'completed'`; 2-slot event starting at `D1S2` (`[D1S2, D1S3]`) when clock is `D1S3` -> `'in_progress'`; starting at `D1S3` when clock is `D1S3` -> `'upcoming'`.
2. `tests/engine/cost.test.ts`:
   - `computeActiveEventCost` exact integer math for 1-slot and 2-slot events.
   - `computeCancelledEventCost` returns all zeros when `sunkCost` omitted, and retains `sunk` + `total` when `sunkCost` is specified.
   - `computeTotalSpend` includes `fixedOverhead` + active + sunk costs; `computeLockedSpend` sums only `locked: true` assignments.
3. `tests/engine/schema.test.ts`:
   - Accepts a valid minimal `Scenario` with updates (`SPEAKER_CANCEL`, `VENUE_CLOSE`, `SPONSOR_WITHDRAW` by `percent: 30` and by `amount`).
   - Rejects duplicate event/venue/slot IDs.
   - Rejects non-contiguous slot indices (`0, 2`) or decreasing day order (`day 2` before `day 1`).
   - Rejects `SPEAKER_CANCEL` missing both `speakerId` and `eventId`, and `SPONSOR_WITHDRAW` missing both `amount` and `percent`.
   - Rejects unknown `SlotId` referenced in `Update.atSlotId` or `Volunteer.availableSlotIds`.

---

## Verify (All Must Exit `0`)

Run every command below and paste the summaries into `docs/reports/01-report.md`:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

## Commit & Push
1. Write `docs/reports/01-report.md` following `docs/prompts/README.md`.
2. Commit all changes with message:
   `feat(p01): scaffold strict vite+ts+tailwind, domain contracts, zod schemas, slot and cost helpers`
3. Push: `git push origin main`
4. Stop and wait for Prompt 02.
