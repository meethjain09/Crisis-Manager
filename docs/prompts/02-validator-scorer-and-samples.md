# Prompt 02 — WorldState Mutator, 19-Rule + 3-Way Consistency Validator, 100-Pt Scorer & Calibrated Samples

## Role & Rules
You are the **Writer** (code executor). Follow `PROJECT_MEMORY.md` and `docs/prompts/README.md` strictly.
- Implement **literally** what is specified below. Do **not** alter existing contracts in `src/engine/types.ts`, `src/engine/schema.ts`, `src/engine/slots.ts`, or `src/engine/cost.ts`.
- **Zero placeholders** (`// ... rest of code` forbidden), **zero `any`**, **zero `Math.random()`**, every `.ts` file **under 300 lines** (hard max 350 lines).
- Do **not** implement `planner.ts`, `staffing.ts`, `normalize.ts`, `repair.ts`, or `updates.ts` yet (those belong to P03–P04).

## Read First
- `PROJECT_MEMORY.md`
- `docs/prompts/README.md`
- `src/engine/types.ts`
- `src/engine/slots.ts`
- `src/engine/cost.ts`
- `src/engine/schema.ts`

---

## Task 1 — Package Scripts (`package.json`)

Add two scripts to `package.json` (`scripts` block, keeping all existing scripts unchanged):
```json
"build-samples": "tsx scripts/build-samples.ts",
"check-data": "tsx scripts/check-data.ts"
```

---

## Task 2 — Sequential WorldState Mutator (`src/engine/worldState.ts`, < 230 lines)

`WorldState` represents the exact effective festival environment at Step `0` or after Update `k`, so both the Validator (now) and Update Processor (P04) share one single source of truth.

### 2.1 Interface
```ts
export interface WorldState {
  step: number;                                      // 0 = initial, k = after k-th update
  clockSlotId: SlotId | null;                        // monotonic clock (never moves backward)
  budget: number;                                    // current integer INR budget (>= 0)
  slots: Slot[];                                     // sorted chronologically 0..S-1
  slotMap: Map<SlotId, Slot>;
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
}
```

### 2.2 Required Exported Functions
1. `createInitialWorldState(scenario: Scenario): WorldState`
   - `step: 0`, `clockSlotId: null`, `budget: Math.round(scenario.budget)`
   - `slots = sortSlotsChronologically(scenario.slots)`, `slotMap = buildSlotIndex(slots)`
   - Deep-clone `venues` (`closedSlotIds: [...v.closedSlotIds]`), `events` (clone `requiredSkills` and `allowedSlotIds` if present), `volunteers` (clone `availableSlotIds` and `skills` if present), and `operatingCosts`.
   - `eventOrder = scenario.events.map((e) => e.id)`
   - `explicitlyCompletedIds = new Set(scenario.events.filter((e) => e.initialStatus === 'completed').map((e) => e.id))`

2. `applyUpdateToWorldState(prev: WorldState, update: Update): WorldState`
   - Pure function: deep-clone maps/sets from `prev`; never mutate `prev`.
   - `step = prev.step + 1`
   - **Monotonic clock rule:**
     - If `update.atSlotId !== null`: look up `updSlot = slotMap.get(update.atSlotId)` (throw `Error` if unknown). If `prev.clockSlotId === null`, `clockSlotId = updSlot.id`; else let `prevClock = slotMap.get(prev.clockSlotId)!` and set `clockSlotId = updSlot.index >= prevClock.index ? updSlot.id : prevClock.id`.
     - If `update.atSlotId === null`: `clockSlotId = prev.clockSlotId`.
   - Add every ID in `update.completedEventIds ?? []` into `explicitlyCompletedIds`.
   - Helper `futureOrCurrentSlotIds`: if `clockSlotId === null`, all `slots.map((s) => s.id)`; else let `minIdx = slotMap.get(clockSlotId)!.index` and return `slots.filter((s) => s.index >= minIdx).map((s) => s.id)`.
   - Apply `update` by `update.type`:
     - `'SPEAKER_CANCEL'`:
       - If `update.slotIds === undefined`:
         - If `update.speakerId !== undefined`: `cancelledSpeakers.add(update.speakerId)`
         - If `update.eventId !== undefined`: `cancelledEventIds.add(update.eventId)`
       - Else (`update.slotIds` provided):
         - If `update.speakerId !== undefined`: insert all `update.slotIds` into `speakerUnavailableSlots` for `update.speakerId`.
         - If `update.eventId !== undefined`: insert all `update.slotIds` into `eventUnavailableSlots` for `update.eventId`.
     - `'VENUE_CLOSE'`:
       - `slotsToClose = update.slotIds ?? futureOrCurrentSlotIds`.
       - For each `venueId` in `update.venueIds`: if `venues.has(venueId)`, set `venue.closedSlotIds = Array.from(new Set([...venue.closedSlotIds, ...slotsToClose]))`.
     - `'SPONSOR_WITHDRAW'`:
       - `amountCut = update.amount !== undefined ? Math.round(update.amount) : 0`
       - `percentCut = update.percent !== undefined ? Math.round((budget * update.percent) / 100) : 0`
       - `budget = Math.max(0, budget - amountCut - percentCut)`
     - `'BUDGET_CHANGE'`:
       - If `update.newBudget !== undefined`: `budget = Math.round(update.newBudget)`
       - If `update.percentDelta !== undefined`: `budget = Math.round(budget * (1 + update.percentDelta / 100))`
       - If `update.delta !== undefined`: `budget = budget + Math.round(update.delta)`
       - `budget = Math.max(0, budget)`
     - `'VOLUNTEER_UNAVAILABLE'`:
       - `removedSet = new Set(update.slotIds ?? futureOrCurrentSlotIds)`
       - For each `volId` in `update.volunteerIds`: if `volunteers.has(volId)`, filter `vol.availableSlotIds = vol.availableSlotIds.filter((s) => !removedSet.has(s))`.
     - `'ATTENDANCE_CHANGE'`:
       - If `events.has(update.eventId)`: `events.get(update.eventId)!.expectedAttendance = Math.max(0, Math.round(update.expectedAttendance))`.
     - `'VENUE_ADD'`:
       - `venues.set(update.venue.id, { ...update.venue, closedSlotIds: [...update.venue.closedSlotIds] })`.
     - `'EVENT_CANCEL'`:
       - `cancelledEventIds.add(update.eventId)`.
     - `'COST_CHANGE'`:
       - If `update.eventId !== undefined && update.baseCost !== undefined && events.has(update.eventId)`: `events.get(update.eventId)!.baseCost = Math.round(update.baseCost)`.
       - If `update.venueId !== undefined && update.costPerSlot !== undefined && venues.has(update.venueId)`: `venues.get(update.venueId)!.costPerSlot = Math.round(update.costPerSlot)`.
       - If `update.volunteerCostPerSlot !== undefined`: `operatingCosts.volunteerCostPerSlot = Math.round(update.volunteerCostPerSlot)`.
       - If `update.fixedOverhead !== undefined`: `operatingCosts.fixedOverhead = Math.round(update.fixedOverhead)`.
     - `'EVENT_ADD'`:
       - If `!events.has(update.event.id)`: insert cloned event into `events` and push `update.event.id` onto `eventOrder`.

3. `describeUpdate(update: Update): string`
   - Returns concise human-readable summary: prefix with `${update.id}${update.atSlotId ? ` (at ${update.atSlotId})` : ' (pre-fest)'}: `, followed by `update.description` if present, else a clear summary of the mutation (e.g. `Closed venues V04, V07` or `Sponsor withdrew 30%`).

4. `computeUnassignedVolunteers(world: WorldState, assignments: readonly Pick<Assignment, 'status' | 'slotIds' | 'volunteerIds'>[]): { unassignedVolunteerIds: VolunteerId[]; unassignedBySlot: Record<SlotId, VolunteerId[]> }`
   - Active assignments: `status !== 'cancelled'`.
   - `unassignedVolunteerIds`: all volunteer IDs (in `world.volunteers` iteration order) assigned to **zero** active assignments across the entire snapshot.
   - `unassignedBySlot`: for every `slot` in `world.slots`, list all volunteer IDs (in `world.volunteers` iteration order) whose `availableSlotIds` contains `slot.id` AND who are not assigned to any active assignment occupying `slot.id`.

---

## Task 3 — Independent Constraint & 3-Way Consistency Validator (`src/engine/validator.ts` + `src/engine/validatorConsistency.ts`)

Split into two files (< 250 lines each) so every check is clean and readable.

### 3.1 `src/engine/validatorConsistency.ts` (< 200 lines)
Exports `validateConsistencyAndLocks(world: WorldState, snapshot: Snapshot, prevSnapshot: Snapshot | null): Violation[]`:

1. **Assignment Inventory Check:**
   - `snapshot.assignments.length` must equal `world.eventOrder.length`, and every `eventId` in `world.eventOrder` must appear exactly once (`UNKNOWN_REFERENCE` or `CHANGELOG_INCONSISTENT` if missing/extra/duplicate).
2. **Historical Lock Immutability (`LOCKED_CHANGED`):**
   - When `prevSnapshot !== null`: build `prevByEvent = Map(prevSnapshot.assignments.map(a => [a.eventId, a]))`.
   - Determine whether `prev` assignment is **frozen** at `world.clockSlotId`:
     - If `prev.locked === true`: frozen!
     - Else if `prev.status !== 'cancelled' && prev.slotIds.length > 0`:
       - Compute `lockClass = world.explicitlyCompletedIds.has(prev.eventId) ? 'completed' : classifyEventLockAtClock(world.slotMap, prev.slotIds, world.clockSlotId)`.
       - If `lockClass === 'completed'`: frozen!
       - If `lockClass === 'in_progress'`: frozen **unless** `world.cancelledEventIds.has(prev.eventId)` or its venue has any remaining slot (`slot.index >= clock.index`) in `venue.closedSlotIds`.
   - For every **frozen** `prev` assignment:
     - `curr.locked` MUST be `true`.
     - `curr.slotId === prev.slotId`, `curr.venueId === prev.venueId`, `curr.slotIds` identical, `curr.volunteerIds` identical, and `curr.cost` identical (`base, venue, staff, sunk, total`).
     - `curr.status` MUST be `'completed'` (if `explicitlyCompletedIds` or `classifyEventLockAtClock === 'completed'`) or `'in_progress'` (if `classifyEventLockAtClock === 'in_progress'`).
     - Any mismatch emits `{ code: 'LOCKED_CHANGED', eventId: curr.eventId, message: ... }`.
3. **Per-Assignment Cost & Cancelled Shape Parity (`COST_MISMATCH`):**
   - If `curr.status === 'cancelled'`:
     - Must have `curr.slotId === null`, `curr.slotIds.length === 0`, `curr.venueId === null`, `curr.volunteerIds.length === 0`, `curr.locked === false`.
     - If event exists in `world.events`, `curr.cost` must equal `computeCancelledEventCost(event)` field-for-field.
   - If `curr.status !== 'cancelled'`:
     - If NOT frozen from `prevSnapshot` (i.e. newly scheduled/unlocked or Step 0): if event & venue exist, `curr.cost` must equal `computeActiveEventCost(event, venue, curr.volunteerIds.length, world.operatingCosts)` field-for-field.
4. **Snapshot Financial Totals (`COST_MISMATCH`):**
   - Verify `snapshot.budget === world.budget`, `snapshot.fixedOverhead === world.operatingCosts.fixedOverhead`, `snapshot.lockedSpend === computeLockedSpend(snapshot.assignments)`, `snapshot.totalSpend === computeTotalSpend(snapshot.assignments, world.operatingCosts)`, and `snapshot.remainingFunds === snapshot.budget - snapshot.totalSpend`. Any mismatch -> `{ code: 'COST_MISMATCH', message: ... }`.
5. **Unassigned Volunteer Totals & 1:1 ChangeLog Parity (`CHANGELOG_INCONSISTENT`):**
   - Compute expected `{ unassignedVolunteerIds, unassignedBySlot } = computeUnassignedVolunteers(world, snapshot.assignments)` and verify exact array equality with `snapshot.unassignedVolunteerIds` and `snapshot.unassignedBySlot`.
   - **Step 0 (`prevSnapshot === null`):** Every assignment in `snapshot.assignments` must have an entry in `snapshot.changeLog` for its `eventId`, with `to` equal to `null` (when cancelled) or `{ slotId, venueId, volunteerIds }` (when active).
   - **Step `k >= 1` (`prevSnapshot !== null`):**
     - An event `eId` is **materially changed** iff:
       - `prev === undefined` (added via `EVENT_ADD`), OR
       - `prev.status !== curr.status`, OR
       - `prev.slotId !== curr.slotId`, OR
       - `prev.venueId !== curr.venueId`, OR
       - `[...prev.volunteerIds].sort().join(',') !== [...curr.volunteerIds].sort().join(',')`, OR
       - `prev.locked !== curr.locked`, OR
       - `prev.cost.total !== curr.cost.total`.
     - Every materially changed event MUST have an entry in `snapshot.changeLog` whose `to` matches `curr` (`null` if `curr.status === 'cancelled'`, else `{ slotId: curr.slotId, venueId: curr.venueId, volunteerIds: curr.volunteerIds }`).
     - Every unchanged event MUST NOT appear in `snapshot.changeLog`.

### 3.2 `src/engine/validator.ts` (< 250 lines)
Exports `validateSnapshot(world: WorldState, snapshot: Snapshot, prevSnapshot: Snapshot | null = null): ValidationResult`:

Runs `validateConsistencyAndLocks` PLUS all physical/operational constraint checks:
1. **Budget Cap (`OVER_BUDGET`):**
   - If `snapshot.totalSpend > world.budget`, push `{ code: 'OVER_BUDGET', message: ... }`.
2. **Determine Historical Frozen Set:**
   - Events that were already `locked: true` in `prevSnapshot` (or completed strictly before `world.clockSlotId` in `prevSnapshot` without `LOCKED_CHANGED`) are historical facts: skip retroactive `cancelledSpeakers`, `ATTENDANCE_CHANGE`, `VENUE_CLOSE`, or `VOLUNTEER_UNAVAILABLE` checks on slots strictly `< world.clockSlotId`, while STILL counting any occupied slots they have in global double-booking / `maxSlots` maps.
3. **For Every Active Assignment (`status !== 'cancelled'`):**
   - Verify `event` exists in `world.events` and `venueId !== null` exists in `world.venues` (`UNKNOWN_REFERENCE`).
   - Verify `slotId !== null` exists in `world.slotMap` (`INVALID_SLOT`).
   - **Day Crossing vs Invalid Slot Range:**
     - Check raw offsets `0 .. event.durationSlots - 1` from `startSlot.index`: if a slot at `startSlot.index + offset` exists in `world.slots` with `candidate.day !== startSlot.day`, emit `CROSSES_DAY`; otherwise if `getOccupiedSlots(world.slots, slotId, event.durationSlots)` is `null` or does not match `assignment.slotIds`, emit `INVALID_SLOT`.
   - For **unlocked** active assignments (`!isHistoricallyFrozen`):
     - `assignment.status` must be `'scheduled'` (unless `world.explicitlyCompletedIds.has(event.id)` at Step 0, in which case `locked === true` and `status === 'completed'`).
     - **No Time Travel (`PAST_SLOT_ASSIGNMENT`):** If `world.clockSlotId !== null` and `isSlotBeforeClock(world.slotMap, slotId, world.clockSlotId)`, emit `PAST_SLOT_ASSIGNMENT`.
     - **Allowed Start Slots (`NOT_ALLOWED_SLOT`):** If `event.allowedSlotIds !== undefined && !event.allowedSlotIds.includes(slotId)`, emit `NOT_ALLOWED_SLOT`.
     - **Capacity (`CAPACITY`):** If `venue.capacity < event.expectedAttendance`, emit `CAPACITY`.
     - **Venue Open (`VENUE_CLOSED`):** If any `sId` in `assignment.slotIds` is in `venue.closedSlotIds`, emit `VENUE_CLOSED`.
     - **Speaker & Event Cancellation (`SPEAKER_UNAVAILABLE`):**
       - If `world.cancelledEventIds.has(event.id)` -> emit `SPEAKER_UNAVAILABLE`.
       - If `world.eventUnavailableSlots.get(event.id)` overlaps `assignment.slotIds` -> emit `SPEAKER_UNAVAILABLE`.
       - If `event.speakerId !== undefined`:
         - If `world.cancelledSpeakers.has(event.speakerId)` -> emit `SPEAKER_UNAVAILABLE`.
         - If `world.speakerUnavailableSlots.get(event.speakerId)` overlaps `assignment.slotIds` -> emit `SPEAKER_UNAVAILABLE`.
     - **Minimum Staffing (`UNDERSTAFFED`):** If `assignment.volunteerIds.length < event.minVolunteers`, emit `UNDERSTAFFED`.
     - **Volunteer Validity & Availability (`UNKNOWN_REFERENCE`, `VOLUNTEER_DOUBLE_BOOKED`, `VOLUNTEER_UNAVAILABLE`):**
       - Duplicate volunteer ID within the same event's `volunteerIds` -> `VOLUNTEER_DOUBLE_BOOKED`.
       - Unknown volunteer ID -> `UNKNOWN_REFERENCE`.
       - Volunteer missing any `sId` of `assignment.slotIds` in `volunteer.availableSlotIds` -> `VOLUNTEER_UNAVAILABLE`.
     - **Required Skills (`SKILL_MISMATCH`):**
       - If `event.requiredSkills && event.requiredSkills.length > 0`, collect union of `vol.skills ?? []` across assigned volunteers; if any required skill is missing -> `SKILL_MISMATCH`.
4. **Cross-Event Conflict Checks Across All Active Assignments:**
   - **Venue Double-Booking (`VENUE_DOUBLE_BOOKED`):** Track `(venueId, slotId) -> firstEventId`. Second event on same `(venueId, slotId)` emits `VENUE_DOUBLE_BOOKED`.
   - **Volunteer Double-Booking (`VOLUNTEER_DOUBLE_BOOKED`):** Track `(volunteerId, slotId) -> firstEventId`. Second event on same `(volunteerId, slotId)` emits `VOLUNTEER_DOUBLE_BOOKED`.
   - **Volunteer Max Slots (`VOLUNTEER_MAX_SLOTS`):** Sum total assigned slots per volunteer across all active assignments; if `vol.maxSlots !== undefined && totalAssignedSlots > vol.maxSlots`, emit `VOLUNTEER_MAX_SLOTS`.
   - **Speaker Double-Booking (`SPEAKER_DOUBLE_BOOKED`):** For active events with `event.speakerId`, track `(speakerId, slotId) -> firstEventId`. Second event with same `(speakerId, slotId)` emits `SPEAKER_DOUBLE_BOOKED`.

Returns `{ valid: violations.length === 0, violations }`.

---

## Task 4 — 100-Point Case Rubric Scorer (`src/engine/scorer.ts`, < 190 lines)

Exports `computeRubricScore(world: WorldState, snapshot: Snapshot, step0Snapshot: Snapshot | null = null): RubricScore`:

Use `const validation = snapshot.validation;`:
- Let `violatingEventIds = new Set(validation.violations.filter((v) => v.eventId !== undefined).map((v) => v.eventId!))`.
- Let `overBudget = validation.violations.some((v) => v.code === 'OVER_BUDGET')`.
- An assignment `a` is **feasibleActive** iff `a.status !== 'cancelled' && !overBudget && !violatingEventIds.has(a.eventId)`. *(Infeasible assignments earn 0 completion credit).*
- Helper `round1 = (n: number) => Math.round(n * 10) / 10`, `clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))`.

1. **`completedEvents` (`0..30`):**
   - `totalPriority = Array.from(world.events.values()).reduce((s, e) => s + e.priority, 0)`
   - `savedPriority = feasibleActive.reduce((s, a) => s + (world.events.get(a.eventId)?.priority ?? 0), 0)`
   - `survivalRatio = totalPriority > 0 ? savedPriority / totalPriority : 1`
   - `completedEvents = round1(clamp(30 * survivalRatio, 0, 30))`

2. **`budgetEfficiency` (`0..20`):**
   - If `overBudget` or (`world.budget === 0 && snapshot.totalSpend > 0`): `0`.
   - Else if `feasibleActive.length === 0`: `0`.
   - Else:
     - For each `a` in `feasibleActive`, let `ev = world.events.get(a.eventId)!`, `venue = world.venues.get(a.venueId!)!`.
     - Find `cheapestFittingSlotCost`: minimum `v.costPerSlot` among all venues in `world.venues` with `v.capacity >= ev.expectedAttendance` (fallback to `venue.costPerSlot`).
     - `roomEconomyItem = venue.costPerSlot > 0 ? Math.min(1, cheapestFittingSlotCost / venue.costPerSlot) : 1`.
     - `staffEconomyItem = a.volunteerIds.length > 0 ? Math.min(1, ev.minVolunteers / a.volunteerIds.length) : 1`.
     - Average `roomEconomy` and `staffEconomy` across `feasibleActive`.
     - `budgetEfficiency = round1(clamp(20 * (0.5 * survivalRatio + 0.35 * roomEconomy + 0.15 * staffEconomy), 0, 20))`

3. **`resourceAllocation` (`0..20`):**
   - If `feasibleActive.length === 0`: `0`.
   - For each `a` in `feasibleActive`, let `ev = world.events.get(a.eventId)!`, `venue = world.venues.get(a.venueId!)!`.
     - Find `tightestCapacity`: minimum `v.capacity` among all venues in `world.venues` with `v.capacity >= ev.expectedAttendance` (fallback to `venue.capacity`).
     - `seatFitItem = Math.min(1, tightestCapacity / venue.capacity)`.
   - `resourceConflicts = validation.violations.some((v) => ['CAPACITY', 'VENUE_CLOSED', 'VENUE_DOUBLE_BOOKED', 'VOLUNTEER_DOUBLE_BOOKED', 'VOLUNTEER_UNAVAILABLE', 'VOLUNTEER_MAX_SLOTS', 'SKILL_MISMATCH', 'UNDERSTAFFED', 'SPEAKER_DOUBLE_BOOKED'].includes(v.code))`
   - `staffingHealth = resourceConflicts ? 0 : 1`
   - `resourceAllocation = round1(clamp(20 * (0.7 * avgSeatFit + 0.3 * staffingHealth), 0, 20))`

4. **`disruptionAdaptation` (`0..20`):**
   - If `snapshot.step === 0 || step0Snapshot === null`: `validation.valid ? 20 : 0`.
   - Else if `validation.violations.some((v) => v.code === 'LOCKED_CHANGED' || v.code === 'PAST_SLOT_ASSIGNMENT')`: `0`.
   - Else:
     - `step0Budget = Math.max(1, step0Snapshot.budget)`
     - `budgetRatio = clamp(world.budget / step0Budget, 0.25, 1)`
     - `step0Priority = Math.max(1, step0Snapshot.assignments.filter((a) => a.status !== 'cancelled').reduce((s, a) => s + (world.events.get(a.eventId)?.priority ?? 0), 0))`
     - `normalizedRecovery = clamp((savedPriority / step0Priority) / budgetRatio, 0, 1)`
     - `step0Map = new Map(step0Snapshot.assignments.map((a) => [a.eventId, a]))`
     - Count `keptPlacement` among `feasibleActive` where `step0Map.get(a.eventId)?.slotId === a.slotId && step0Map.get(a.eventId)?.venueId === a.venueId`.
     - `stability = feasibleActive.length > 0 ? keptPlacement / feasibleActive.length : 0`
     - `disruptionAdaptation = round1(clamp(20 * (0.65 * normalizedRecovery + 0.35 * stability), 0, 20))`

5. **`consistency` (`0..10`):**
   - Count violations with `code` in `['COST_MISMATCH', 'CHANGELOG_INCONSISTENT', 'UNKNOWN_REFERENCE']`.
   - `0` -> `10`, `1` -> `5`, `>= 2` -> `0`.

6. **`total`:** `clamp(Math.round(completedEvents + budgetEfficiency + resourceAllocation + disruptionAdaptation + consistency), 0, 100)`.

Re-export `worldState`, `validator`, `validatorConsistency`, and `scorer` from `src/engine/index.ts`.

---

## Task 5 — Deterministic Calibrated Sample Scenarios (`scripts/` -> `samples/`)

Keep files clean and small by creating:
- `scripts/samples/defaultScenarioData.ts` (< 220 lines)
- `scripts/samples/demoAndCascadeData.ts` (< 200 lines)
- `scripts/build-samples.ts` (< 80 lines) — validates all 3 scenarios via `parseScenarioStrict` and writes formatted 2-space JSON files into `samples/default-scenario.json`, `samples/demo-case.json`, and `samples/cascade-recovery.json`.
- `samples/README.md` — documents the exact budgets, disruptions, and expected outcomes of each sample.

### 5.1 Exact Numbers for `samples/default-scenario.json` (`defaultScenarioData.ts`)
- `name`: `"Techfest 2026 — Crisis Manager Default"`, `currency`: `"INR"`, `totalAttendees`: `5000`, `budget`: `500000`
- `operatingCosts`: `{ volunteerCostPerSlot: 200, fixedOverhead: 35000 }`
- **12 Slots (`D1S1`..`D1S6` on day 1, indices `0..5`; `D2S1`..`D2S6` on day 2, indices `6..11`):**
  Times per day: `09:00-10:30`, `10:30-12:00`, `12:00-13:30`, `14:00-15:30`, `15:30-17:00`, `17:00-18:30`.
- **10 Venues (`closedSlotIds: []` initially):**
  - `V01` Main Auditorium (`capacity: 1500, costPerSlot: 14000`)
  - `V02` Open Air Theatre (`capacity: 900, costPerSlot: 10000`)
  - `V03` Convention Hall (`capacity: 500, costPerSlot: 7500`)
  - `V04` Seminar Hall A (`capacity: 300, costPerSlot: 5000`)
  - `V05` Seminar Hall B (`capacity: 250, costPerSlot: 4500`)
  - `V06` Lecture Hall 220 (`capacity: 220, costPerSlot: 4000`)
  - `V07` Innovation Studio (`capacity: 180, costPerSlot: 3500`)
  - `V08` CS Lab Complex (`capacity: 150, costPerSlot: 3000`)
  - `V09` Room 120 (`capacity: 120, costPerSlot: 2500`)
  - `V10` Robotics Lab (`capacity: 80, costPerSlot: 2000`)
- **30 Events (`E01`..`E30`) — Use this exact calibrated table (`total baseline spend = ₹4,79,700`):**
  1. `E01`: `"Inaugural AI Keynote"`, `keynote`, prio `10`, att `1200`, dur `1`, minVol `6`, base `18000`, `speakerId: "SPK01"`, slot `"D1S1"`, venue `"V01"`
  2. `E02`: `"Algorithmic Sprint Round 1"`, `competition`, prio `6`, att `120`, dur `1`, minVol `3`, base `5000`, slot `"D1S1"`, venue `"V08"`
  3. `E03`: `"Cloud Systems Architecture"`, `talk`, prio `8`, att `420`, dur `1`, minVol `4`, base `9000`, `speakerId: "SPK02"`, slot `"D1S2"`, venue `"V03"`
  4. `E04`: `"Full-Stack Robotics Bootcamp"`, `workshop`, prio `7`, att `190`, dur `2`, minVol `3`, base `8000`, slot `"D1S2"`, venue `"V06"`
  5. `E05`: `"Micro-Drone Time Trial"`, `competition`, prio `5`, att `70`, dur `1`, minVol `2`, base `4000`, slot `"D1S2"`, venue `"V10"`
  6. `E06`: `"Zero-Trust Security Talk"`, `talk`, prio `7`, att `260`, dur `1`, minVol `3`, base `7000`, `speakerId: "SPK03"`, slot `"D1S3"`, venue `"V04"`
  7. `E07`: `"Product Design Critique"`, `workshop`, prio `5`, att `150`, dur `1`, minVol `3`, base `5500`, slot `"D1S3"`, venue `"V07"`
  8. `E08`: `"Capture The Flag Qualifiers"`, `competition`, prio `6`, att `210`, dur `1`, minVol `3`, base `6500`, slot `"D1S4"`, venue `"V05"`
  9. `E09`: `"Open-Source Maintainers Panel"`, `talk`, prio `4`, att `100`, dur `1`, minVol `2`, base `4000`, `speakerId: "SPK04"`, slot `"D1S4"`, venue `"V09"`
  10. `E10`: `"Quantum Hardware Frontiers"`, `talk`, prio `7`, att `240`, dur `1`, minVol `3`, base `9000`, `speakerId: "SPK05"`, slot `"D1S5"`, venue `"V04"`
  11. `E11`: `"Edge ML Deployment Lab"`, `workshop`, prio `6`, att `180`, dur `1`, minVol `3`, base `6000`, slot `"D1S5"`, venue `"V06"`
  12. `E12`: `"UI Engineering Challenge"`, `competition`, prio `4`, att `130`, dur `1`, minVol `2`, base `4500`, slot `"D1S5"`, venue `"V08"`
  13. `E13`: `"Fusion Band Night"`, `cultural`, prio `9`, att `800`, dur `1`, minVol `6`, base `16000`, slot `"D1S6"`, venue `"V02"`
  14. `E14`: `"Creator Networking Mixer"`, `other`, prio `3`, att `90`, dur `1`, minVol `2`, base `3500`, slot `"D1S6"`, venue `"V09"`
  15. `E15`: `"Day 2 Future of Compute Keynote"`, `keynote`, prio `9`, att `450`, dur `1`, minVol `4`, base `10000`, `speakerId: "SPK06"`, slot `"D2S1"`, venue `"V03"`
  16. `E16`: `"Distributed Databases Clinic"`, `workshop`, prio `8`, att `210`, dur `1`, minVol `3`, base `7000`, slot `"D2S1"`, venue `"V04"`
  17. `E17`: `"Embedded Firmware Golf"`, `competition`, prio `4`, att `65`, dur `1`, minVol `2`, base `3500`, slot `"D2S1"`, venue `"V10"`
  18. `E18`: `"Autonomous Mobility Fireside"`, `talk`, prio `7`, att `230`, dur `1`, minVol `3`, base `8000`, `speakerId: "SPK07"`, slot `"D2S2"`, venue `"V05"`
  19. `E19`: `"Shader Art & WebGPU Lab"`, `workshop`, prio `6`, att `140`, dur `1`, minVol `3`, base `6000`, slot `"D2S2"`, venue `"V07"`
  20. `E20`: `"Sponsor Lounge Showcase"`, `other`, prio `2`, att `95`, dur `1`, minVol `2`, base `14000`, slot `"D2S2"`, venue `"V09"`
  21. `E21`: `"Generative AI Hands-on Workshop"`, `workshop`, prio `9`, att `200`, dur `1`, minVol `4`, base `9000`, slot `"D2S3"`, venue `"V04"` *(200-person workshop; V06 [220] & V09 [120] both free at D2S3!)*
  22. `E22`: `"National collegiate Hackathon Semis"`, `competition`, prio `8`, att `460`, dur `1`, minVol `4`, base `11000`, slot `"D2S3"`, venue `"V03"`
  23. `E23`: `"Bioinformatics & AI Talk"`, `talk`, prio `6`, att `240`, dur `1`, minVol `3`, base `7500`, `speakerId: "SPK08"`, slot `"D2S3"`, venue `"V05"`
  24. `E24`: `"24h Hackathon Finale Pitch"`, `competition`, prio `8`, att `240`, dur `2`, minVol `4`, base `12000`, slot `"D2S4"`, venue `"V04"`
  25. `E25`: `"Compiler Construction Workshop"`, `workshop`, prio `5`, att `160`, dur `1`, minVol `3`, base `5500`, slot `"D2S4"`, venue `"V07"`
  26. `E26`: `"Indie Acoustic Showcase"`, `cultural`, prio `2`, att `110`, dur `1`, minVol `2`, base `15000`, slot `"D2S4"`, venue `"V08"`
  27. `E27`: `"Venture & DeepTech Panel"`, `talk`, prio `6`, att `195`, dur `1`, minVol `3`, base `6500`, `speakerId: "SPK09"`, slot `"D2S5"`, venue `"V06"`
  28. `E28`: `"Festival Merch & Raffle Hour"`, `other`, prio `1`, att `85`, dur `1`, minVol `2`, base `13000`, slot `"D2S5"`, venue `"V09"`
  29. `E29`: `"Grand Valedictory & Pronite"`, `cultural`, prio `10`, att `1450`, dur `1`, minVol `8`, base `22000`, slot `"D2S6"`, venue `"V01"`
  30. `E30`: `"Closing Lounge Mixer"`, `other`, prio `2`, att `120`, dur `1`, minVol `2`, base `12000`, slot `"D2S6"`, venue `"V08"`
- **50 Volunteers (`VOL01`..`VOL50`, deterministic shifts, zero randomness):**
  - `VOL01`..`VOL15` (15): all 12 slots (`D1S1`..`D2S6`), `maxSlots: 8`
  - `VOL16`..`VOL25` (10): Day 1 full (`D1S1`..`D1S6`), `maxSlots: 5`
  - `VOL26`..`VOL35` (10): Day 2 full (`D2S1`..`D2S6`), `maxSlots: 5`
  - `VOL36`..`VOL43` (8): Mornings both days (`D1S1..D1S3`, `D2S1..D2S3`), `maxSlots: 4`
  - `VOL44`..`VOL50` (7): Afternoons both days (`D1S4..D1S6`, `D2S4..D2S6`), `maxSlots: 4`
- **3 Ordered Updates:**
  1. `U1`: `{ id: "U1", type: "SPEAKER_CANCEL", atSlotId: "D1S5", speakerId: "SPK05", description: "Dr. Rao (SPK05) cancels afternoon Quantum Hardware talk due to flight diversion" }`
  2. `U2`: `{ id: "U2", type: "VENUE_CLOSE", atSlotId: "D2S1", venueIds: ["V04", "V07"], description: "Water main leak closes Seminar Hall A (V04) and Innovation Studio (V07) for Day 2" }`
  3. `U3`: `{ id: "U3", type: "SPONSOR_WITHDRAW", atSlotId: "D2S2", percent: 30, sponsorName: "Apex Cloud Corp", description: "Title sponsor withdraws 30% funding — festival budget drops from INR 5,00,000 to INR 3,50,000" }`

### 5.2 Exact Numbers for `samples/demo-case.json` (`demoAndCascadeData.ts`)
- `name`: `"Official Demo Case — 30% Budget Drop & 200-Seat Workshop"`, `currency`: `"INR"`, `totalAttendees`: `1500`, `budget`: `500000`
- `operatingCosts`: `{ volunteerCostPerSlot: 250, fixedOverhead: 30000 }`
- 4 Slots (`S1` `09:00-11:00` idx 0, `S2` `11:00-13:00` idx 1, `S3` `14:00-16:00` idx 2, `S4` `16:00-18:00` idx 3, all `day: 1`).
- 4 Venues: `V_MAIN` (cap `600`, cost `20000`), `V_300` (cap `300`, cost `12000`), `V_220` (cap `220`, cost `9000`), `V_120` (cap `120`, cost `4000`).
- 6 Events (`total baseline spend = ₹4,63,250`):
  - `EV1`: `"Opening Keynote"`, `keynote`, prio `10`, att `500`, dur `1`, minVol `5`, base `50000`, `speakerId: "SPK_K1"`, slot `"S1"`, venue `"V_MAIN"`
  - `EV2`: `"Robotics Demo"`, `workshop`, prio `6`, att `100`, dur `1`, minVol `2`, base `20000`, slot `"S1"`, venue `"V_120"`
  - `EV3`: `"Systems Panel"`, `talk`, prio `8`, att `420`, dur `1`, minVol `4`, base `45000`, `speakerId: "SPK_P1"`, slot `"S2"`, venue `"V_MAIN"`
  - `WS200`: `"Applied AI Workshop (200 Attendees)"`, `workshop`, prio `9`, att `200`, dur `1`, minVol `4`, base `58000`, slot `"S3"`, venue `"V_300"`
  - `EV5`: `"Coding Championship"`, `competition`, prio `9`, att `480`, dur `1`, minVol `4`, base `55000`, slot `"S3"`, venue `"V_MAIN"`
  - `EV6`: `"VIP Lounge & Merch Showcase"`, `other`, prio `2`, att `110`, dur `1`, minVol `2`, base `115000`, slot `"S4"`, venue `"V_220"`
- 12 Volunteers (`VOL01`..`VOL12`), all available `['S1', 'S2', 'S3', 'S4']`.
- 2 Ordered Updates:
  1. `U1`: `{ id: "U1", type: "SPONSOR_WITHDRAW", atSlotId: "S2", percent: 30, description: "Budget drops by 30% to INR 3.5 lakh" }`
  2. `U2`: `{ id: "U2", type: "VENUE_CLOSE", atSlotId: "S2", venueIds: ["V_300"], description: "Seminar Hall 300 closes; replacements V_120 (120) and V_220 (220) are open in S3" }`

### 5.3 `samples/cascade-recovery.json` (`demoAndCascadeData.ts`)
Create a focused 1-day, 4-slot, 4-venue, 5-event, 10-volunteer scenario (`budget: 300000`) demonstrating:
1. `U1` (`S2`): `VENUE_CLOSE` where the 220-seat room holds a 90-person talk and the 120-seat room is empty -> designed for P04's **1-hop chain swap** (90-person talk moves `220 -> 120`, freeing `220` for a 200-person workshop!).
2. `U2` (`S2`): `SPONSOR_WITHDRAW` `amount: 80000` forcing cancellation of a priority-3 event.
3. `U3` (`S3`): `BUDGET_CHANGE` `delta: 85000` (emergency alumnus grant) allowing P04's recovery pass to reinstate the cancelled upcoming event!

Run `npm run build-samples` so all three JSON files are written into `samples/`.

---

## Task 6 — Sample Verification CLI (`scripts/check-data.ts`, < 160 lines)

Loads `samples/default-scenario.json`, `samples/demo-case.json`, and `samples/cascade-recovery.json`, validates each via `parseScenarioStrict`, constructs a baseline Step-0 `Snapshot` from the timetable (assigning deterministic available volunteers for each event's `minVolunteers`), runs `validateSnapshot(world0, snapshot0, null)` and `computeRubricScore(world0, snapshot0, null)`, prints a clean summary table (events, venues, volunteers, baseline totalSpend formatted in Indian INR, remainingFunds, validation status, Step-0 rubric score), and exits with code `1` if any sample fails schema or Step-0 validation!

---

## Task 7 — Comprehensive Unit Tests (`tests/engine/`)

1. `tests/engine/worldState.test.ts`:
   - Tests monotonic clock advancement (never moves backward if a later update passes `null` or an earlier slot).
   - Tests `SPEAKER_CANCEL` (full vs partial `slotIds`), `VENUE_CLOSE` (from clock onward vs explicit `slotIds`), `SPONSOR_WITHDRAW` (`percent: 30` on `500000` -> `350000`, and fixed `amount`), `BUDGET_CHANGE`, `VOLUNTEER_UNAVAILABLE`, `ATTENDANCE_CHANGE`, `VENUE_ADD`, `EVENT_CANCEL`, `COST_CHANGE`, `EVENT_ADD`, and `computeUnassignedVolunteers`.
2. `tests/engine/validator.test.ts`:
   - Valid Step-0 snapshot passes with `valid: true`, `violations: []`.
   - Explicitly triggers and asserts **every key `ViolationCode`**:
     `CAPACITY` (200 attendees in 120-seat room!), `VENUE_CLOSED`, `VENUE_DOUBLE_BOOKED`, `VOLUNTEER_DOUBLE_BOOKED`, `VOLUNTEER_UNAVAILABLE`, `VOLUNTEER_MAX_SLOTS`, `SKILL_MISMATCH`, `UNDERSTAFFED`, `SPEAKER_DOUBLE_BOOKED`, `SPEAKER_UNAVAILABLE`, `OVER_BUDGET`, `PAST_SLOT_ASSIGNMENT` (unlocked event placed before `clockSlotId`), `CROSSES_DAY`, `NOT_ALLOWED_SLOT`, `LOCKED_CHANGED` (mutating an already-completed Day-1 event at Day 2!), `COST_MISMATCH`, and `CHANGELOG_INCONSISTENT`.
   - Verifies that an already-completed locked event from `D1S1` is **NOT** falsely flagged when its speaker cancels or its venue closes later at `D2S1`!
3. `tests/engine/scorer.test.ts`:
   - Full valid plan scores near 95–100; infeasible event earns `0` completion credit; over-budget snapshot gets `0` `completedEvents` and `0` `budgetEfficiency`; consistency violations drop `consistency` from `10 -> 5 -> 0`.

---

## Verify (All Must Exit `0`)

```bash
npm run build-samples
npm run check-data
npm run typecheck
npm run lint
npm test
npm run build
```

## Commit & Push
1. Write `docs/reports/02-report.md` (include the `npm run check-data` INR spend & score summary for all 3 samples).
2. Commit all changes (including generated `samples/*.json` and `samples/README.md`) with message:
   `feat(p02): add worldState, 19-rule consistency validator, 100-pt rubric scorer, and calibrated sample scenarios`
3. Push: `git push origin main`
4. Stop and wait for Prompt 03.
