# Prompt 18 Report — Running-Event Interruption, Historical Immutability, Snapshot-Delta Accounting & Recovery Optimization

## Status
Completed (`origin main` base: `25b4522`). All 6 verification gates exited `0` (`0` warnings, `0` vulnerabilities, **22/22 test files, 116/116 tests passed**), and every `.ts`/`.tsx` file in `src/` and `api/` is strictly `< 300` lines.

## 1. Failing-First TDD Baseline
Created `tests/engine/locksAccountingAndRecovery.test.ts` (272 lines) before modifying any engine file and ran `npx vitest run tests/engine/locksAccountingAndRecovery.test.ts`:
- **Result:** `1 failed (1 file)`, **`6 failed (6 tests)`** in `90ms`:
  1. `running-closure` / `running-staff` / `running-speaker` vs zero-op: `venue step1 completedLocked: expected 1 to be +0` (`in_progress` was counted as completed locked).
  2. `completed-conflict`: `expected 'scheduled' to be 'completed'` (planner relocated a pre-completed conflict out of room `A`).
  3. `late-attendance` & late `COST_CHANGE`: `expected 500 to be 200` (`applyUpdateToWorldState` mutated completed event history).
  4. `add-event` & `shift-limit-idle`: `expected 'reinstated' to be 'added'`.
  5. U2->U3 `INR 1,26,800` reconciliation & 4/4 consistency probes: `costBefore: expected undefined to be defined`.
  6. `scarce-staff`, `prune-refill`, `prune-vs-reslot`, 1-for-2 exchange: `expected 1 to be 2` (scarce `'AV'` volunteer burned on general event).

## 2. Root-Cause Fixes Implemented
- **Shared types & historical `WorldState` guards (`src/engine/types.ts`, `src/engine/worldState.ts`):**
  - Added `'added'` to `StepDisposition` and optional `costBefore`, `costAfter`, `costDelta` to `ChangeLogEntry`.
  - Added `isEventCompletedAtClock` and optional `actualCompletedIds` on `applyUpdateToWorldState`, freezing `expectedAttendance` (`ATTENDANCE_CHANGE`) and `baseCost` (`COST_CHANGE`) for completed events.
  - Updated `describeUpdate(update, effectiveClockSlotId?)` to report `(effective at ..., requested ...)` when clamped monotonically.
  - Updated `computeUnassignedVolunteers` to exclude volunteers overlapping busy slots and volunteers at `assignedSlots >= vol.maxSlots`.
- **Running-event continuation & 4-probe validator (`src/engine/validatorConsistency.ts`, `src/engine/validator.ts`):**
  - Removed the `prev.locked` shortcut for `in_progress` in `getFrozenExpectedStatus`; added `canInProgressContinue` rechecking all 4 continuation requirements (event/eventUnavailable, venue/closedSlotIds, speaker/speakerUnavailable, volunteers/minVolunteers/availableSlotIds/requiredSkills) on `remSlots` (`index >= clock.index`).
  - Added remaining-slot checks (`VENUE_CLOSED`, `SPEAKER_UNAVAILABLE`, `VOLUNTEER_UNAVAILABLE`) for frozen `in_progress` assignments in `validator.ts`.
  - Updated `validateConsistencyAndLocks` to use order-insensitive set comparison on `unassignedVolunteerIds` / `unassignedBySlot`, reject empty `changeLog[].reason`, verify `changeLog[].action` against `classifyChangeAction` (and Step 0 expected action), and reconcile `snapshot.impact` (`budgetBefore`, `budgetAfter`, `spendDelta`, `eventsMoved`, `eventsCancelledNow`, `eventsReinstated`).
- **Snapshot-delta accounting & interrupted work (`src/engine/stepAccounting.ts`, `src/engine/updates.ts`):**
  - Extracted `placementOf`, `sameStringSetOrderInsensitive`, `classifyChangeAction`, and `buildReconciledChangeLogEntry` into `src/engine/stepAccounting.ts`.
  - Derived cancellation savings strictly from consecutive published snapshots `(costBefore, costAfter)` so `default-scenario.json` U2->U3 reconciles `E26` (`18,400`), `E30` (`15,400`), and all cancelled entries to **`INR 1,26,800`**.
  - Preserved `; rejected smaller room(s)...` explainability suffixes on `ROOM_DOWNSIZED_FOR_BUDGET` entries (caught by `tests/engine/demoCase.test.ts` Test 1).
  - Updated `updates.ts` to pass `completedBeforeUpdate` to `applyUpdateToWorldState`, hard-cancel uncontinuable `in_progress` events as `Interrupted running event <id>: ...`, assign `disposition = 'added'` on `EVENT_ADD`, pass `nextWorld.clockSlotId` to `describeUpdate`, and count `a.status === 'completed'` only in `eventsCompletedLocked`.
- **Historical Step-0 lock, scarce-skill staffing & budget recovery (`src/engine/staffing.ts`, `src/engine/plannerSwaps.ts`, `src/engine/planner.ts`, `src/engine/budgetExchange.ts`, `src/engine/plannerBudget.ts`, `src/engine/repairBudget.ts`):**
  - Added `buildSkillSupply` / `volunteerScarcity` scoring in `compareVolunteers` (fast-pathing zero-skill rosters without allocating `Map`/`Set`) and exported `trySkillVolunteerSwap` (always restoring `VolunteerUsage` cleanly).
  - Extracted `checkResourcesAt`, `canPlaceAt`, `applySkillSwapAt`, and `tryInitialOneHopSwap` into `src/engine/plannerSwaps.ts` so `planner.ts` stays lean (223 lines).
  - Preserved `initialStatus === 'completed'` baseline conflicts locked in their declared slot/venue (`status: 'completed'`, `disposition: 'locked'`, `locked: true`, `reasonCode: 'TIMETABLE_INFEASIBLE'`) so `validateSnapshot` flags `CAPACITY` / `VENUE_CLOSED` / `UNDERSTAFFED`.
  - Created `src/engine/budgetExchange.ts` unifying `runSameSlotDownsize`, `runCrossSlotRelocationForBudget`, `runValuePerRupeePrune`, `refillCancelledWithinBudget`, and priority-non-decreasing `runOneForTwoExchange` (`r1.priority + r2.priority >= dropEv.priority`, capped at `world.events.size` iterations) across both Step 0 (`plannerBudget.ts`) and Step k (`repairBudget.ts`).
  - Fixed a TS narrowing bug (`oldVenueId === null`), unused `VenueId` import, and ESLint `security/detect-object-injection` bracket indexing in the new test file.

## 3. Performance Optimization
Initial full-suite run showed `tests/engine/updates.test.ts` Test 1 exceeding `< 100ms` under 22 concurrent Vitest workers (`377.7ms`) because `budgetExchange.ts` called `allocateVolunteersForEvent` per `(slot, venue)` and re-scanned `r1` across every `(dropEv, r1, r2)` triple. Fixed without weakening any threshold:
- Added exact `minEventNetCost` lower-bound pruning (respecting `computeActiveEventCost` and `sunkCost`) and per-`dropEv` `c1Cache` in `runOneForTwoExchange`.
- Hoisted `allocateVolunteersForEvent` once per slot (instead of once per venue) and pre-filtered `futureSlots`, `allowedSlotIds`, and `fitVenues` by capacity and cost.
- Fast-pathed `buildSkillSupply` when volunteers have 0 or 1 skills.
- **Result:** `tests/engine/updates.test.ts` dropped from `539ms` -> **`69ms` total** under full 22-worker load (`~7.8x` speedup; `cold` standalone `35.9ms` -> faster, `warm` `10.7ms` prior to hoisting), `locksAccountingAndRecovery.test.ts` dropped `542ms` -> **`108ms`**, `fuzzDeterminism.test.ts` dropped `1108ms` -> **`630ms`**.

## 4. File Line Counts (All Strictly `< 300` Lines)
| File | Lines |
| --- | ---: |
| `src/engine/types.ts` | 290 |
| `src/engine/worldState.ts` | 294 |
| `src/engine/validatorConsistency.ts` | 213 |
| `src/engine/validator.ts` | 293 |
| `src/engine/stepAccounting.ts` | 87 |
| `src/engine/updates.ts` | 291 |
| `src/engine/staffing.ts` | 228 |
| `src/engine/plannerSwaps.ts` | 159 |
| `src/engine/planner.ts` | 223 |
| `src/engine/budgetExchange.ts` | 233 |
| `src/engine/plannerBudget.ts` | 157 |
| `src/engine/repairBudget.ts` | 91 |
| `tests/engine/locksAccountingAndRecovery.test.ts` | 272 |

## 5. Verification Gates
1. `npm.cmd run typecheck` — `TYPECHECK_EXIT=0`
2. `npm.cmd run lint` (`eslint . --max-warnings 0`) — `LINT_EXIT=0` (`0` errors, `0` warnings)
3. `npm.cmd test` — `TEST_EXIT=0` (`22 passed (22)`, `116 passed (116)`, `5.39s`)
4. `npm.cmd run check-data` — `CHECK_DATA_EXIT=0`
   - `default-scenario.json`: S0 `30/30` `₹4,80,300` rem `₹19,700` `VALID` | Final(S3) `23 act/7 cxl` `₹3,35,900` rem `₹14,100` `VALID`
   - `demo-case.json`: S0 `6/6` `₹4,63,250` rem `₹36,750` `VALID` | Final(S2) `5 act/1 cxl` `₹3,35,750` rem `₹14,250` `VALID`
   - `cascade-recovery.json`: S0 `5/5` `₹2,84,750` rem `₹15,250` `VALID` | Final(S3) `5 act/0 cxl` `₹2,78,250` rem `₹26,750` `VALID`
5. `npm.cmd run build` — `BUILD_EXIT=0` (`187 modules transformed`, built in `3.65s`, `sourcemap: false`; only the two upstream Rollup `@__PURE__` notices inside `node_modules/zod/v4/core/{regexes,util}.js`)
6. `npm.cmd audit --omit=dev` — `AUDIT_EXIT=0` (`found 0 vulnerabilities`)
7. Static checks — zero files `>= 300` lines in `src/` or `api/`, zero non-`.js` relative imports in `src/engine/` or `api/`, zero `Math.random()`, `console.*`, `dangerouslySetInnerHTML`, or `eval(`.
