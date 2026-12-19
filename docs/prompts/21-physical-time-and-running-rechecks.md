# Prompt 21 (Track 1 of 3) — Physical Day+Time Progress, Physical Outage Propagation & Complete Running-Event Rechecks

> **Role:** Pure Code Writer. Follow every specification below literally.
> **Mandatory Rules:**
> 1. Read `PROJECT_MEMORY.md` first. Never scan `node_modules/` or `dist/`.
> 2. **Write the failing regression test file (`tests/engine/physicalTimeAndRunningRecheck.test.ts`) FIRST**, confirm the new tests fail against the current `slot.index` / outage / running-capacity bugs, and only then implement the fixes.
> 3. **ESM `.js` rule:** Every relative import inside `src/engine/**` and `api/**` MUST end with `.js`.
> 4. **Zero Hardcoding & Code Gates:** Never branch on sample names, event IDs, seed values, or expected totals. Keep every `.ts`/`.tsx` file strictly `< 300` lines, zero `any`, zero `Math.random()`, zero `console.*`, zero dynamic `obj[key]` indexing (`eslint . --max-warnings 0`), and do NOT delete or weaken any existing test.

---

## Root Causes Being Resolved in Track 1 (`aff969a`)

1. **`slot.index` used instead of physical `(day, start, end)` for event completion, running status, past-slot checks, and clock advancement (`slots.ts`, `worldState.ts`, `updates.ts`, `budgetExchange.ts`):**
   - On staggered tracks (`S_LONG` `index: 0, Day 1 09:00–11:00` and `S_MID` `index: 1, Day 1 10:00–11:00`), an update at `S_MID` (`10:00`) saw `S_LONG.index (0) < S_MID.index (1)` and falsely locked `S_LONG` as **`completed` at `10:00`** (one hour before it ended!).
   - On simultaneous parallel tracks (`S1A` `index: 0, Day 1 09:00–10:00` and `S1B` `index: 1, Day 1 09:00–10:00`), an update at `S1B` (`09:00`) saw `S1A.index (0) < S1B.index (1)` and falsely locked `S1A` as **`completed` at `09:00`**!
2. **`getOccupiedSlots` self-overlaps on multi-track parallel grids (`slots.ts`):**
   - When `durationSlots > 1` on a grid with parallel tracks (`S1A` `09:00–10:00` idx 0, `S1B` `09:00–10:00` idx 1, `S2A` `10:00–11:00` idx 2), `byIndex.get(startSlot.index + 1)` picked simultaneous `S1B` instead of chronological continuation `S2A`.
3. **Outages (`VENUE_CLOSE`, `VOLUNTEER_UNAVAILABLE`, `SPEAKER_CANCEL`) do not propagate to physically overlapping slot IDs (`worldState.ts`):**
   - Closing Venue `A` in `S_MID` (`10:00–11:00`) — whether via `slotIds: ['S_MID']` or omitted `slotIds` at `atSlotId: 'S_MID'` — failed to mark physically overlapping `S_LONG` (`09:00–11:00`, `index: 0`) closed on Venue `A`.
4. **Incomplete rechecks on running (`in_progress`) and post-Step-0 conflicting historical records (`validatorConsistency.ts`, `validator.ts`):**
   - `canInProgressContinue` and `validator.ts`'s `in_progress` branch forgot to check `venue.capacity >= event.expectedAttendance` (so an `ATTENDANCE_CHANGE` surging a running event above room capacity stayed `in_progress` and certified `VALID ✓`!), duplicate volunteers, and `maxSlots`.
   - `completed-conflict` (`200` people recorded pre-completed in a `120`-seat room) was `valid: false` at Step 0, **but silently turned `valid: true` at Step 1+** because `isFrozen` skipped `CAPACITY`, `UNDERSTAFFED`, and `SKILL_MISMATCH` checks!

---

## Step 1 — Write Failing Regression Tests First (`tests/engine/physicalTimeAndRunningRecheck.test.ts`, < 290 lines)

Create `tests/engine/physicalTimeAndRunningRecheck.test.ts` testing:
1. **Staggered track at `10:00` is `in_progress`, NOT `completed`:**
   - Day 1 slots: `S_LONG` (`index: 0, day: 1, 09:00–11:00`) and `S_MID` (`index: 1, day: 1, 10:00–11:00`). Event `E_LONG` (`sunkCostOnCancel: 500`) runs in `S_LONG` in Venue `A`.
   - Case 1a: `U1` (`BUDGET_CHANGE` `delta: 0` at `S_MID`) -> `E_LONG` status MUST be `'in_progress'` (`impact.eventsCompletedLocked === 0`), NOT `'completed'`.
   - Case 1b: `U2` (`VENUE_CLOSE` `venueIds: ['A']` at `S_MID`) -> `E_LONG` MUST be interrupted (`status: 'cancelled'`, `cost.sunk === 500`, `impact.eventsCompletedLocked === 0`, `valid: true`), NEVER granted completion credit in closed Venue `A`!
2. **Simultaneous parallel starts & exact end-to-start boundaries:**
   - Slots: `S1A` (`index: 0, day: 1, 09:00–10:00`), `S1B` (`index: 1, day: 1, 09:00–10:00`), `S2` (`index: 2, day: 1, 10:00–11:00`). Two rooms `A` and `B`, two volunteers `V1` and `V2`.
   - `E_A` in `S1A / A` and `E_B` in `S1B / B`: both active in parallel (`2` scheduled at Step 0).
   - At `U1` (`atSlotId: 'S1B'`, clock `09:00`): `E_A` is still `'scheduled'` (upcoming at `09:00`, `eventsCompletedLocked === 0`), so if `A` closes at `S1B`, `E_A` relocates to `S2`!
   - At `U2` (`atSlotId: 'S2'`, clock `10:00`, exact end-to-start boundary `10:00 <= 10:00`): `E_B` (`09:00–10:00`) is `'completed'` (`eventsCompletedLocked === 1`).
   - Also verify a `durationSlots: 2` event starting at `S1A` occupies `['S1A', 'S2']` (`09:00–10:00` + `10:00–11:00`), NOT simultaneous `['S1A', 'S1B']`!
3. **Physical outage propagation across different slot IDs (while preserving unaffected work):**
   - Day 1 slots: `S_EARLY` (`0, 08:00–09:00`), `S_LONG` (`1, 09:00–11:00`), `S_MID` (`2, 10:00–11:00`), `S_LATE` (`3, 11:00–12:00`).
   - Test explicit partial outages `VENUE_CLOSE({ atSlotId: 'S_EARLY', venueIds: ['A'], slotIds: ['S_MID'] })`, `VOLUNTEER_UNAVAILABLE({ atSlotId: 'S_EARLY', volunteerIds: ['P'], slotIds: ['S_MID'] })`, and `SPEAKER_CANCEL({ atSlotId: 'S_EARLY', speakerId: 'Q', slotIds: ['S_MID'] })`:
     - Each MUST block `S_LONG` (`09:00–11:00`) on the affected resource, while preserving valid bookings on `S_EARLY` (`08:00–09:00`) and `S_LATE` (`11:00–12:00`)!
4. **Running event interrupted by `ATTENDANCE_CHANGE` exceeding capacity, plus `completed-conflict` persisting across Step 1+:**
   - 2-slot event `E_RUN` (`S1` `09:00–10:00`, `S2` `10:00–11:00`) in `150`-seat Room `A` (`attendance: 120`). `U1` at `S2` (`delta: 0`) -> `E_RUN` is `in_progress`. `U2` at `S2` (`ATTENDANCE_CHANGE` `expectedAttendance: 190`) -> `E_RUN` MUST be interrupted (`status: 'cancelled'`, `valid: true`), never left `in_progress` in `150`-seat Room `A`!
   - Pre-completed historical conflict (`initialStatus: 'completed'`, `attendance: 200` in `120`-seat Room `A` at `S1`) followed by `U1` (`BUDGET_CHANGE` `delta: 0` at `S2`) -> `snapshots[0].validation.valid === false` AND `snapshots[1].validation.valid === false` (both contain `CAPACITY`)!
5. **Independent validator rejection of deliberately inconsistent local snapshot copies:**
   - Take a valid solved multi-step result, clone local copies of `snapshot`, and assert `validateSnapshot(world, tampered, prevSnap).valid === false` for each of:
     - (a) Staggered `09:00–11:00` event tampered to `status: 'completed'` at `10:00` clock (`LOCKED_CHANGED`).
     - (b) Running `in_progress` event tampered to stay in `150`-seat room after attendance surged to `190` (`CAPACITY`).
     - (c) Scheduled event tampered into `S_LONG` (`09:00–11:00`) when Venue `A` was closed on `S_MID` (`10:00–11:00`) (`VENUE_CLOSED`).
     - (d) Unlocked event placed in a slot starting at `09:00` when clock is `10:00` (`PAST_SLOT_ASSIGNMENT`).

---

## Step 2 — Physical Time & Outage Helpers in `src/engine/slots.ts` (< 230 lines)

Update `src/engine/slots.ts`:
1. Add exact physical time helpers (using `parseTimeMinutes(start, false)` and `parseTimeMinutes(end, true)`):
   - `slotBounds(slot: Slot): { start: number; end: number }` returning `{ start: parseTimeMinutes(slot.start, false) ?? 0, end: parseTimeMinutes(slot.end, true) ?? 0 }`.
   - `export function isClockAtOrAfter(candidate: Slot, prevClock: Slot): boolean`:
     - If `candidate.day !== prevClock.day`, return `candidate.day > prevClock.day`.
     - Let `cStart = slotBounds(candidate).start`, `pStart = slotBounds(prevClock).start`.
     - If `cStart !== pStart`, return `cStart > pStart`.
     - Return `candidate.index >= prevClock.index`.
   - `export function isSlotFinishedAtClock(slot: Slot, clock: Slot): boolean`:
     - Return `slot.day < clock.day || (slot.day === clock.day && slotBounds(slot).end <= slotBounds(clock).start)`.
   - `export function isSlotRemainingAtClock(slot: Slot, clock: Slot | undefined): boolean`:
     - Return `clock === undefined ? true : !isSlotFinishedAtClock(slot, clock)`.
2. Update `isSlotBeforeClock(slotMap, slotId, clockSlotId)`:
   - Keep `clockSlotId === null -> false` and keep throwing `Error` on unknown `slotId` or `clockSlotId`.
   - Return `slot.day < clock.day || (slot.day === clock.day && slotBounds(slot).start < slotBounds(clock).start)`.
3. Update `classifyEventLockAtClock(slotMap, occupiedSlotIds, clockSlotId)`:
   - Keep `clockSlotId === null || occupiedSlotIds.length === 0 -> 'upcoming'` and validate `clockSlot` + EVERY `sId` in `occupiedSlotIds` exists in `slotMap` (throw `Error` if unknown).
   - Compute earliest `(minDay, minStart)` and latest `(maxDay, maxEnd)` across all slots in `occupiedSlotIds`, and `(cDay, cStart) = (clockSlot.day, slotBounds(clockSlot).start)`.
   - Let `allFinished = maxDay < cDay || (maxDay === cDay && maxEnd <= cStart)`. If `allFinished`, return `'completed'`.
   - Let `startedBefore = minDay < cDay || (minDay === cDay && minStart < cStart)`. If `startedBefore`, return `'in_progress'`.
   - Return `'upcoming'`.
4. Update `getOccupiedSlots(slots, startSlotId, durationSlots)`:
   - Keep validation (`durationSlots >= 1` integer, `startSlot` exists).
   - Build `occupied: Slot[] = [startSlot]`. For `step = 1; step < durationSlots; step++`:
     - Let `prev = occupied.at(-1)!`, `prevEnd = slotBounds(prev).end`.
     - First check `directNext = byIndex.get(prev.index + 1)`: if `directNext && directNext.day === startSlot.day && slotBounds(directNext).start >= prevEnd`, push `directNext` and `continue`! *(100% fast-path parity on standard sequential grids.)*
     - Otherwise, among all `s` in `slots` on `startSlot.day` with `slotBounds(s).start >= prevEnd`, pick the one minimizing `(slotBounds(s).start - prevEnd)` then `s.index`. If none exists, return `null`. Push it.
   - Return `occupied.map((s) => s.id)`.
5. Add `export function expandPhysicalOutageSlots(slots: readonly Slot[], slotOverlaps: ReadonlyMap<SlotId, readonly SlotId[]>, clockSlot: Slot | undefined, explicitSlotIds: readonly SlotId[] | undefined): SlotId[]`:
   - If `explicitSlotIds === undefined`:
     - Return `slots.filter((s) => isSlotRemainingAtClock(s, clockSlot)).map((s) => s.id)`.
   - Otherwise:
     - Expand every `sId` in `explicitSlotIds` through `slotOverlaps.get(sId) ?? [sId]` into a `Set<SlotId>`, then return `slots.filter((s) => expanded.has(s.id) && isSlotRemainingAtClock(s, clockSlot)).map((s) => s.id)`.

---

## Step 3 — Wire Physical Time & Outage Propagation Across Engine (`worldState.ts`, `updates.ts`, `budgetExchange.ts`)

1. **`src/engine/worldState.ts` (< 290 lines):**
   - Import `classifyEventLockAtClock`, `expandPhysicalOutageSlots`, and `isClockAtOrAfter` from `./slots.js`.
   - In `isEventCompletedAtClock` (L96–100): replace `(slotMap.get(lastId)?.index ?? Infinity) < clockSlot.index` with `occ !== null && classifyEventLockAtClock(slotMap, occ, clockSlot.id) === 'completed'`.
   - In `applyUpdateToWorldState`:
     - Clock update (L130): `clockSlotId = prevClock === undefined || isClockAtOrAfter(updSlot, prevClock) ? updSlot.id : prevClock.id;`.
     - Replace `futureOrCurrentSlotIds` + `SPEAKER_CANCEL` / `VENUE_CLOSE` / `VOLUNTEER_UNAVAILABLE` slot expansion with `expandPhysicalOutageSlots(slots, slotOverlaps, clockSlot, update.slotIds)`:
       - `SPEAKER_CANCEL` (when `update.slotIds !== undefined`): `const affected = expandPhysicalOutageSlots(slots, slotOverlaps, clockSlot, update.slotIds);` -> add `affected` to `speakerUnavailableSlots` / `eventUnavailableSlots`.
       - `VENUE_CLOSE`: `const slotsToClose = expandPhysicalOutageSlots(slots, slotOverlaps, clockSlot, update.slotIds);` -> merge into `venue.closedSlotIds`.
       - `VOLUNTEER_UNAVAILABLE`: `const removedSet = new Set(expandPhysicalOutageSlots(slots, slotOverlaps, clockSlot, update.slotIds));` -> filter `vol.availableSlotIds`.
2. **`src/engine/updates.ts` (< 295 lines):**
   - Import `isClockAtOrAfter` from `./slots.js`.
   - Line 95: replace `updSlot.index >= prevClock.index` with `isClockAtOrAfter(updSlot, prevClock)`.
3. **`src/engine/budgetExchange.ts` (< 280 lines):**
   - Import `isSlotBeforeClock` from `./slots.js`.
   - In `runCrossSlotRelocationForBudget`, `refillCancelledWithinBudget`, and `runOneForTwoExchange`, replace the `clockIdx` + `slots.filter((s) => s.index >= clockIdx)` lines with a single helper `getUpcomingSlots(world: WorldState): Slot[]` returning `world.clockSlotId === null ? world.slots : world.slots.filter((s) => !isSlotBeforeClock(world.slotMap, s.id, world.clockSlotId))`.

---

## Step 4 — Complete Running-Event & Historical Validation (`validatorConsistency.ts`, `validatorResources.ts`, `validator.ts`)

1. **`src/engine/validatorConsistency.ts` (< 230 lines):**
   - Import `isSlotRemainingAtClock` from `./slots.js`.
   - In `canInProgressContinue(world, prev)`:
     - Compute `remSlots = prev.slotIds.filter((sId) => { const sl = world.slotMap.get(sId); return sl !== undefined && isSlotRemainingAtClock(sl, clock); });`.
     - Check `!event || world.cancelledEventIds.has(prev.eventId) -> false`.
     - Check `!venue || venue.capacity < event.expectedAttendance || remSlots.some((sId) => venue.closedSlotIds.includes(sId)) -> false`! *(Catches attendance surges above venue capacity on running events!)*
     - Keep speaker checks on `remSlots`.
     - Check `prev.volunteerIds.length < event.minVolunteers -> false`.
     - Track `seenVols = new Set<string>()` and `skillUnion = new Set<string>()`: if duplicate `volId`, missing `vol`, or `remSlots.some((sId) => !vol.availableSlotIds.includes(sId))`, return `false`.
     - Return `!(event.requiredSkills?.some((sk) => !skillUnion.has(sk)))`.
2. **Create `src/engine/validatorResources.ts` (< 180 lines) & keep `src/engine/validator.ts` (< 180 lines):**
   - Move per-assignment structural/resource checks cleanly so both files stay well below 200 lines:
     - **Always checked on EVERY non-cancelled assignment** (whether `scheduled`, `in_progress`, or `completed` — so impossible historical records like `completed-conflict` stay flagged at Step 1+ too!):
       - `CAPACITY`: `if (venue && venue.capacity < event.expectedAttendance)` -> push `CAPACITY`. *(Note: `worldState.ts` already freezes `event.expectedAttendance` for `completed` events, so valid completed events stay valid while impossible pre-completed records remain flagged!)*
       - `UNDERSTAFFED`: `if (assignment.volunteerIds.length < event.minVolunteers)` -> push `UNDERSTAFFED`.
       - Volunteer duplicate (`VOLUNTEER_DOUBLE_BOOKED`), unknown volunteer (`UNKNOWN_REFERENCE`), and `SKILL_MISMATCH` (`event.requiredSkills`).
     - **Checked ONLY when `!isFrozen` (`scheduled` / Step-0 unlocked):**
       - `LOCKED_CHANGED` if `!explicitStep0Done && assignment.status !== 'scheduled'`.
       - `PAST_SLOT_ASSIGNMENT` using physical `isSlotBeforeClock`.
       - `NOT_ALLOWED_SLOT`.
       - `VENUE_CLOSED`, `SPEAKER_UNAVAILABLE`, `VOLUNTEER_UNAVAILABLE` across all `assignment.slotIds`.
     - **Checked when `isFrozen && assignment.status === 'in_progress'`:**
       - Compute `remSlots` via `isSlotRemainingAtClock(sl, clock)`.
       - Check `VENUE_CLOSED`, `SPEAKER_UNAVAILABLE`, and `VOLUNTEER_UNAVAILABLE` across `remSlots`.
     - Keep `VENUE_DOUBLE_BOOKED`, `SPEAKER_DOUBLE_BOOKED`, `VOLUNTEER_DOUBLE_BOOKED` (across `world.slotOverlaps`), and `VOLUNTEER_MAX_SLOTS` across all active assignments.

---

## Verification Gates (All Must Exit 0)

1. `npm.cmd run typecheck`
2. `npm.cmd run lint` (`--max-warnings 0`)
3. `npm.cmd test` (all 24 existing test files + new `tests/engine/physicalTimeAndRunningRecheck.test.ts` pass)
4. `npm.cmd run check-data`
5. `npm.cmd run build`
6. `npm.cmd audit --omit=dev` (0 vulnerabilities)
7. Check line counts: every `.ts`/`.tsx` file in `src/` and `api/` must be `< 300` lines.

## Report & Commit

1. Write `docs/reports/21-report.md` summarizing the failing-first TDD output, root-cause fixes, file line counts, and gate results.
2. Commit with message `fix(engine): enforce physical day-time event progress, overlap outage propagation, and full running-event rechecks` and push to `origin main`.
3. Stop after pushing.
