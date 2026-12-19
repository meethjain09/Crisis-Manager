# Prompt 22 (Track 2 of 3) — True Interruption Causes, Post-Move View/Export Parity & 18-Figure Tamper Detection

> **Role:** Pure Code Writer. Follow every specification below literally.
> **Mandatory Rules:**
> 1. Read `PROJECT_MEMORY.md` first. Never scan `node_modules/` or `dist/`.
> 2. **Write the failing regression test file (`tests/engine/viewExportParityAndTamper.test.ts`) FIRST**, confirm the new tests fail against the current bugs before editing implementation code, then implement the fixes.
> 3. **ESM `.js` rule:** Every relative import inside `src/engine/**` and `api/**` MUST end with `.js`.
> 4. **Zero Hardcoding & Code Gates:** Never branch on sample names, event IDs, seed values, or expected totals. Keep every `.ts`/`.tsx` file strictly `< 300` lines, zero `any`, zero `Math.random()`, zero `console.*`, zero dynamic `obj[key]` indexing (`eslint . --max-warnings 0`), and do NOT delete or weaken any existing test assertion.

---

## Root Causes Being Resolved in Track 2 (`914003d`)

1. **`checkPreviousStillValid` masks EVERY running-event interruption cause (`src/engine/updates.ts` L16–18):**
   - For every `wasRunning` (`in_progress`) event, `prev.slotId` (its start slot) started before `clockSlotId`, so `isSlotBeforeClock(slotMap, prev.slotId, clockSlotId)` returned `{ reasonCode: 'NO_SLOT', reason: 'Previous slot S1 is before clock S2' }` BEFORE checking `venue.capacity`, `venue.closedSlotIds`, `speakerUnavailableSlots`, or `vol.availableSlotIds`!
2. **Post-move `ATTENDANCE_CHANGE` / `COST_CHANGE` desynchronizes UI & CSV from Solver JSON (`useWorkspaceSolve.ts`, `csv.ts`, `ScheduleTable.tsx`, `VenueSlotGrid.tsx`):**
   - `useWorkspaceSolve.ts` rebuilt `activeWorld` by calling `applyUpdateToWorldState(world, update)` **without** passing `completedBeforeUpdate` from `solveResult.snapshots[k - 1]`. When an event moved `S1 -> S3` at `U1` and received `ATTENDANCE_CHANGE(180)` at `U2` (clock `S2`), `solveScenario` updated it to `180` while `activeWorld` fell back to `ev.scheduledSlotId` (`S1 < S2`) and still rendered/exported `100`!
   - `Assignment` also did not record its step-effective `effectiveAttendance` / `effectivePriority`, and `updates.ts` L130 reused `prev.slotIds` / `prev.volunteerIds` array references.
3. **Counts still conflated as `locked` / `active` in Timeline, Table Filter, Venue Grid, CSV, Briefings & CLI (`UpdateStepper.tsx`, `ScheduleTable.tsx`, `VenueSlotGrid.tsx`, `csv.ts`, `apiClient.ts`, `api/_lib/localCrisisParser.ts`, `scripts/check-data.ts`):**
   - Separate `completed`, `in_progress` (when > 0), `scheduled`, and `cancelled` counts everywhere.
4. **Incomplete single-figure tamper detection in `validatorConsistency.ts` & missing Step-0 `costBefore/costAfter/costDelta` in `planner.ts`:**
   - Mutating `costBefore`, `costAfter`, `costDelta`, `eventsCompletedLocked`, `eventsKept`, `attendanceServedDelta`, or `priorityScoreDelta` (or overhead-adjusted `spendDelta`) was not rejected by `validateSnapshot`.

---

## Step 1 — Write Failing Regression Tests First (`tests/engine/viewExportParityAndTamper.test.ts`, < 290 lines)

Create `tests/engine/viewExportParityAndTamper.test.ts` testing:
1. **True interruption cause with affected resource & physical day/time:**
   - 2-slot event `E_RUN` (`S1` `Day 1 09:00–10:00`, `S2` `Day 1 10:00–11:00`) in Room `R1` (`cap 150`), Volunteer `P1`, Speaker `SPK1`, `attendance: 120`. After `U1` (`delta: 0` at `S2`), test 4 separate `U2` disruptions at `S2`:
     - (a) `VENUE_CLOSE(['R1'])` -> `changeLog` entry has `reasonCode === 'VENUE_CLOSED'`, `reason` mentions `R1`, `S2`, and `10:00` (NEVER `'Previous slot S1 is before clock S2'`!).
     - (b) `VOLUNTEER_UNAVAILABLE(['P1'])` -> `reasonCode === 'VOLUNTEER_UNAVAILABLE'`, `reason` mentions `P1`, `S2`, and `10:00`.
     - (c) `SPEAKER_CANCEL({ speakerId: 'SPK1', slotIds: ['S2'] })` -> `reasonCode === 'SPEAKER_CANCELLED'`, `reason` mentions `SPK1`, `S2`, and `10:00`.
     - (d) `ATTENDANCE_CHANGE({ eventId: 'E_RUN', expectedAttendance: 190 })` -> `reasonCode === 'ATTENDANCE_CHANGED'`, `reason` mentions `190`, `R1`, `150`, and `S2`.
2. **Post-move `ATTENDANCE_CHANGE` parity across Solver JSON, `buildStepWorlds`, and `exportScheduleToCsv` (and earlier snapshots never rewritten):**
   - Event `E_MOVE` starts with `scheduledSlotId: 'S1'`, `scheduledVenueId: 'R_CLOSED'`, `expectedAttendance: 100`.
   - `U1` (`VENUE_CLOSE(['R_CLOSED'])` at `S1`): `E_MOVE` relocates to `S3 / R_OPEN` (`cap 200`).
   - `U2` (`ATTENDANCE_CHANGE({ eventId: 'E_MOVE', expectedAttendance: 180 })` at `S2`):
     - Assert `result.snapshots[0]` and `result.snapshots[1]` STILL have `effectiveAttendance === 100` and `exportScheduleToCsv(stepWorlds[1], result.snapshots[1])` shows `100` (later edits never rewrite earlier snapshots!).
     - Assert `stepWorlds[2].events.get('E_MOVE')?.expectedAttendance === 180`, `result.final.assignments[0].effectiveAttendance === 180`, `result.final.impact.attendanceServedDelta === 80`, and `exportScheduleToCsv(stepWorlds[2], result.final)` shows `180`!
   - Also test the reverse: event starts with `scheduledSlotId: 'S3'`, moves to `S1` at Step 0, completes before `S2`, then `U2` at `S2` sends `ATTENDANCE_CHANGE(500)` -> `stepWorlds[2]` AND CSV keep `100` (never rewritten to `500`!).
3. **18-Figure Single-Mutation Tamper Detection + Overhead Delta Reconciliation:**
   - Solve a 2-update scenario containing a `COST_CHANGE({ fixedOverhead: 25000 })` (overhead increase) and a `SPONSOR_WITHDRAW` (cancellation + move).
   - Verify `validateSnapshot(world, snap, prevSnap).valid === true` on the untampered snapshot, AND verify `validateSnapshot(world, tampered, prevSnap).valid === false` when mutating **each single figure independently** (18 probes):
     `totalSpend`, `remainingFunds`, `lockedSpend`, `fixedOverhead`, `budget`, `changeLog[0].costBefore`, `changeLog[0].costAfter`, `changeLog[0].costDelta`, `impact.eventsCompletedLocked`, `impact.eventsKept`, `impact.eventsMoved`, `impact.eventsCancelledNow`, `impact.eventsReinstated`, `impact.spendDelta`, `impact.attendanceServedDelta`, `impact.priorityScoreDelta`, `unassignedVolunteerIds`, and `unassignedBySlot`.
4. **CSV Export Columns & Separated Counts:**
   - Verify `exportScheduleToCsv` includes `SUMMARY,Completed Events`, `SUMMARY,Scheduled Events`, and `SUMMARY,Cancelled Events`.
   - Verify `exportChangeLogToCsv` includes `Cost Before (INR),Cost After (INR),Cost Delta (INR)` columns matching `entry.costBefore/costAfter/costDelta`.

---

## Step 2 — Extract `updateChecks.ts`, Stamp Step-Effective Metadata & Export `buildStepWorlds`

1. **`src/engine/types.ts`:**
   - Add optional `effectiveAttendance?: number;` and `effectivePriority?: number;` to `Assignment`.
2. **Create `src/engine/updateChecks.ts` (< 120 lines):**
   - Move `checkPreviousStillValid(ctx, event, prev, checkRemainingOnly = false)` here.
   - Helper `formatSlotTime(slotMap, slotId)`: returns `${slotId} (Day ${s.day} ${s.start}–${s.end})` (or `slotId` if missing).
   - When `checkRemainingOnly === false`: keep the `isSlotBeforeClock(ctx.world.slotMap, prev.slotId, ctx.world.clockSlotId)` check and `allowedSlotIds` check.
   - Compute `checkSlots = checkRemainingOnly ? prev.slotIds.filter((sId) => { const sl = ctx.world.slotMap.get(sId); return sl !== undefined && isSlotRemainingAtClock(sl, clock); }) : prev.slotIds` (fallback to `prev.slotIds` if empty).
   - Check in order, embedding `formatSlotTime` for the failing slot:
     1. Venue existence & `venue.capacity < event.expectedAttendance` -> `{ reasonCode: 'ATTENDANCE_CHANGED', reason: \`Attendance rose to ${event.expectedAttendance}, exceeding venue ${venue.id} capacity ${venue.capacity} during ${formatSlotTime(ctx.world.slotMap, checkSlots.at(0) ?? prev.slotId)}\` }`
     2. Venue closed in `checkSlots` -> `{ reasonCode: 'VENUE_CLOSED', reason: \`Venue ${venue.id} closed during ${formatSlotTime(ctx.world.slotMap, closedHit)}\` }`
     3. Venue busy in `checkSlots` (`!isResourceFree(...)`) -> `{ reasonCode: 'VENUE_CLOSED', reason: \`Venue ${venue.id} occupied by a locked event during ${formatSlotTime(ctx.world.slotMap, checkSlots.at(0) ?? prev.slotId)}\` }`
     4. Event / speaker unavailable or double-booked in `checkSlots` -> `{ reasonCode: 'SPEAKER_CANCELLED', reason: \`Speaker ${event.speakerId ?? event.id} unavailable during ${formatSlotTime(ctx.world.slotMap, hitSlot)}\` }`
     5. Understaffed, duplicate volunteer, missing volunteer, volunteer unavailable in `checkSlots` (`Volunteer ${volId} unavailable during ${formatSlotTime(ctx.world.slotMap, missingSlot)}`), volunteer busy in locked event, exceeds `maxSlots`, or missing required skill.
3. **`src/engine/updates.ts` (< 270 lines) & `src/engine/planner.ts` (< 240 lines) & `src/engine/index.ts`:**
   - In `updates.ts`:
     - Import `checkPreviousStillValid` from `./updateChecks.js`.
     - In Step A (L130): deep-clone `slotIds: [...prev.slotIds]`, `volunteerIds: [...prev.volunteerIds]`, `cost: { ...prev.cost }`.
     - In Step B (L148 & L169):
       - For `wasRunning` speaker/event cancel (L148): include remaining slot window(s) in `reason`.
       - Call `checkPreviousStillValid(ctx, event, prev, wasRunning)` so running interruptions report the TRUE `reasonCode`, resource, and time!
     - In Step D (L203–221): stamp `curr.effectiveAttendance = ev.expectedAttendance` and `curr.effectivePriority = ev.priority` on every `Assignment` (and for `completed` events frozen from `prev`, keep `prev.effectiveAttendance ?? ev.expectedAttendance` and `prev.effectivePriority ?? ev.priority`).
     - Export `export function buildStepWorlds(scenario: Scenario, result: SolveResult): WorldState[]`:
       - Starts with `w0 = createInitialWorldState(scenario)`.
       - For each `idx` from `0` to `scenario.updates.length - 1`: derive `completedBeforeUpdate` from `result.snapshots.at(idx)` (`status === 'completed'`, `explicitlyCompletedIds`, or `classifyEventLockAtClock(..., nextClockSlotId) === 'completed'`), then push `applyUpdateToWorldState(prevWorld, update, completedBeforeUpdate)`.
       - Returns `[w0, w1, ..., wK]`.
   - In `planner.ts`:
     - Stamp `effectiveAttendance: ev.expectedAttendance`, `effectivePriority: ev.priority` on every Step-0 assignment, and add `costBefore: 0, costAfter: a.cost.total, costDelta: a.cost.total` on every Step-0 `changeLog` entry.
   - Re-export `buildStepWorlds` from `src/engine/index.ts` (already `export * from './updates.js'`).

---

## Step 3 — 18-Figure Consistency Validation (`validatorConsistency.ts`, `validatorResources.ts`, `tests/engine/validator.test.ts`)

1. **`src/engine/validatorResources.ts` (< 200 lines):**
   - Line 24: `const effAtt = assignment.effectiveAttendance ?? event.expectedAttendance;` and check `if (venue && venue.capacity < effAtt)`.
2. **`src/engine/validatorConsistency.ts` (< 280 lines):**
   - Helper `assignmentAttendance(world, a)` = `a.effectiveAttendance ?? world.events.get(a.eventId)?.expectedAttendance ?? 0`, and `assignmentPriority(world, a)` = `a.effectivePriority ?? world.events.get(a.eventId)?.priority ?? 0`.
   - In the `changeLog` verification loop:
     - For every `entry` matching `curr` (with `prev = prevSnapshot !== null ? prevByEvent.get(curr.eventId) : undefined`):
       - Let `expectedCostBefore = prev?.cost.total ?? 0`, `expectedCostAfter = curr.cost.total`, `expectedCostDelta = expectedCostAfter - expectedCostBefore`.
       - Check each provided numeric cost field strictly: if `(entry.costBefore !== undefined && entry.costBefore !== expectedCostBefore) || (entry.costAfter !== undefined && entry.costAfter !== expectedCostAfter) || (entry.costDelta !== undefined && entry.costDelta !== expectedCostDelta)`, push `COST_MISMATCH`! *(Note: `planner.ts` and `updates.ts` ALWAYS populate all three fields on every Step 0..K snapshot, while allowing external callers such as synthetic proposal snapshots that omit optional `costDelta` to still pass structural checks.)*
   - Reconcile total change-log deltas with `totalSpend` and `fixedOverhead`:
     - Compute `logCostDeltaSum` using `entry.costDelta ?? ((currByEvent.get(entry.eventId)?.cost.total ?? 0) - (prevSnapshot !== null ? (prevByEvent.get(entry.eventId)?.cost.total ?? 0) : 0))` across `snapshot.changeLog`.
     - If `prevSnapshot === null`: require `logCostDeltaSum + snapshot.fixedOverhead === snapshot.totalSpend` (push `COST_MISMATCH` if not).
     - Else: require `logCostDeltaSum + (snapshot.fixedOverhead - prevSnapshot.fixedOverhead) === snapshot.totalSpend - prevSnapshot.totalSpend` (push `COST_MISMATCH` if not).
   - Strengthen `impactOk` to check **every single `StepImpact` field** at BOTH Step 0 and Step > 0:
     - `eventsCompletedLocked === snapshot.assignments.filter((a) => a.status === 'completed').length`
     - `eventsKept === (prevSnapshot === null ? snapshot.assignments.filter((a) => a.status !== 'cancelled').length : snapshot.assignments.filter((a) => a.disposition === 'unchanged' || a.disposition === 'restaffed').length)`
     - `eventsMoved === (prevSnapshot === null ? 0 : snapshot.assignments.filter((a) => a.disposition === 'moved').length)`
     - `eventsCancelledNow === (prevSnapshot === null ? snapshot.assignments.filter((a) => a.status === 'cancelled').length : snapshot.assignments.filter((a) => a.disposition === 'cancelled_now').length)`
     - `eventsReinstated === (prevSnapshot === null ? 0 : snapshot.assignments.filter((a) => a.disposition === 'reinstated').length)`
     - `spendDelta === (prevSnapshot === null ? 0 : snapshot.totalSpend - prevSnapshot.totalSpend)`
     - `attendanceServedDelta === (prevSnapshot === null ? 0 : currServedAtt - prevServedAtt)`
     - `priorityScoreDelta === (prevSnapshot === null ? 0 : currServedPrio - prevServedPrio)`
     - `budgetBefore === (prevSnapshot === null ? snapshot.budget : prevSnapshot.budget)` and `budgetAfter === snapshot.budget`.
3. **`tests/engine/validator.test.ts`:**
   - Update `buildSnapshot` helper (L82–90) to populate `costBefore: 0, costAfter: a.cost.total, costDelta: a.cost.total`, and update `snap1Valid` fixture (L251–263) to supply `costBefore: e1Cost.total, costAfter: e1Cost.total, costDelta: 0` plus `impact: { ... eventsCompletedLocked: 1, eventsKept: 1 }` so the existing strict `.toEqual({ valid: true, violations: [] })` assertion tests the strengthened validator cleanly without weakening any assertion!

---

## Step 4 — Unify UI Views, CSV Exports, Briefings & CLI (`useWorkspaceSolve.ts`, `csv.ts`, `UpdateStepper.tsx`, `ScheduleTable.tsx`, `VenueSlotGrid.tsx`, `apiClient.ts`, `api/_lib/localCrisisParser.ts`, `scripts/check-data.ts`)

1. **`src/lib/workspace/useWorkspaceSolve.ts` (< 75 lines):**
   - Replace the manual `applyUpdateToWorldState` loop in `activeWorld` with `buildStepWorlds(target, solveResult)` so `activeWorld` ALWAYS uses the actual step placements from `solveResult.snapshots`!
2. **`src/lib/csv.ts` (< 160 lines):**
   - In `exportScheduleToCsv(world, snapshot)`:
     - Use `assignment.effectivePriority ?? event?.priority ?? ''` and `assignment.effectiveAttendance ?? event?.expectedAttendance ?? ''`.
     - After the existing `SUMMARY` rows (`Unassigned Volunteers (Full Fest)`), append:
       - `summaryRow('Completed Events', completedCount)`
       - `summaryRow('In-Progress Events', inProgressCount)`
       - `summaryRow('Scheduled Events', scheduledCount)`
       - `summaryRow('Cancelled Events', cancelledCount)`
   - In `exportChangeLogToCsv(snapshot)`:
     - Append `'Cost Before (INR)'`, `'Cost After (INR)'`, `'Cost Delta (INR)'` to `CHANGELOG_HEADERS` and output `entry.costBefore ?? ''`, `entry.costAfter ?? ''`, `entry.costDelta ?? ''` in each row.
3. **`src/components/timeline/UpdateStepper.tsx` (< 115 lines):**
   - Compute `completedCount`, `inProgressCount`, `scheduledCount`, `cancelledCount` from `current?.assignments`.
   - Replace `Clock: ${current.clockSlotId} · ${lockedCount} locked` with `Clock: ${current.clockSlotId} · ${completedCount} completed · ${inProgressCount > 0 ? `${inProgressCount} running · ` : ''}${scheduledCount} scheduled · ${cancelledCount} cancelled`.
4. **`src/components/schedule/ScheduleTable.tsx` (< 295 lines):**
   - Update `FILTER_OPTIONS` to `{ id: 'all', label: 'All' }`, `{ id: 'changed', label: 'Changed' }`, `{ id: 'completed', label: 'Completed' }`, `{ id: 'scheduled', label: 'Scheduled' }`, `{ id: 'cancelled', label: 'Cancelled' }` (matching `assignment.status === 'scheduled' || assignment.status === 'in_progress'` on `'scheduled'`).
   - Display `const att = a.effectiveAttendance ?? event.expectedAttendance;` and `const prio = a.effectivePriority ?? event.priority;` in both the row subtitle and expanded Capacity Utilization section.
5. **`src/components/schedule/VenueSlotGrid.tsx` (< 195 lines):**
   - Store `Map<string, Assignment[]>` in `cellMap` so double-booked cells render all overlapping assignments instead of silently overwriting.
   - Update legend to `Completed`, `Running`, `Moved`, `Closed`; render `Completed` / `Running` / `Scheduled` badge text (not `Locked`) and `a.effectiveAttendance ?? event.expectedAttendance` seats.
6. **`api/_lib/localCrisisParser.ts`, `src/lib/apiClient.ts`, `scripts/check-data.ts`:**
   - Add optional `completedEvents`, `inProgressEvents`, `scheduledEvents` to `BriefingInputSchema` (keeping `activeEvents` required for backward compatibility), populate them in `requestCrisisBriefing`, and format local briefing prose with separate `completed`, `scheduled`, and `cancelled` counts when provided.
   - Update `scripts/check-data.ts` final summary line to print `${finCompleted} done/${finScheduled} sched/${finCancelled} cxl`.

---

## Verification Gates (All Must Exit 0)

1. `npm.cmd run typecheck`
2. `npm.cmd run lint` (`--max-warnings 0`)
3. `npm.cmd test` (all 25 existing test files + new `tests/engine/viewExportParityAndTamper.test.ts` pass)
4. `npm.cmd run check-data`
5. `npm.cmd run build`
6. `npm.cmd audit --omit=dev` (0 vulnerabilities)
7. Check line counts: every `.ts`/`.tsx` file in `src/` and `api/` must be `< 300` lines.

## Report & Commit

1. Write `docs/reports/22-report.md` summarizing the failing-first TDD output, root-cause fixes, file line counts, and gate results.
2. Commit with message `fix(engine,ui,csv): report true interruption causes, unify post-move view/export state, and enforce 18-figure consistency checks` and push to `origin main`.
3. Stop after pushing.
