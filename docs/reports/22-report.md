# Prompt 22 Report — True Interruption Causes, Post-Move View/Export Parity & 18-Figure Tamper Detection

## Status
Completed (`origin main` base: `d23fa8a`). All 6 verification gates exited `0` (`0` warnings, `0` vulnerabilities, **26/26 test files, 136/136 tests passed**), and every `.ts`/`.tsx` file in `src/`, `api/`, and modified test files is strictly `< 300` raw lines.

## 1. Failing-First TDD Baseline
Created `tests/engine/viewExportParityAndTamper.test.ts` before modifying implementation code and ran `npx vitest run tests/engine/viewExportParityAndTamper.test.ts`:
- **Result:** `1 failed (1 file)`, **`4 failed (4 tests)`** in `47ms`:
  1. Running-event interruption cause: `expected 'NO_SLOT' to be 'VENUE_CLOSED'` (`checkPreviousStillValid` rejected `prev.slotId` before checking remaining-slot causes).
  2. Post-move `ATTENDANCE_CHANGE` parity: `TypeError: buildStepWorlds is not a function`.
  3. 18-figure tamper detection: `TypeError: buildStepWorlds is not a function`.
  4. CSV separated counts & cost delta columns: `TypeError: buildStepWorlds is not a function`.

## 2. Root-Cause Fixes Implemented
- **True running-event interruption causes (`src/engine/updateChecks.ts`, `src/engine/updates.ts`):**
  - Added `formatSlotTime(slotMap, slotId)` returning `${slotId} (Day ${day} ${start}–${end})`.
  - Moved `checkPreviousStillValid(ctx, event, prev, checkRemainingOnly = false)` into `src/engine/updateChecks.ts` (149 lines). When `checkRemainingOnly === true`, checks skip the `prev.slotId < clock` guard and inspect remaining slots with physical time labels in order: venue existence/capacity (`ATTENDANCE_CHANGED`), venue closure/lock (`VENUE_CLOSED`), event/speaker unavailability or lock (`SPEAKER_CANCELLED`), and staffing/duplicate/missing/shift/overlap/maxSlots/skill failures (`VOLUNTEER_UNAVAILABLE` / `NO_STAFF`).
  - In `src/engine/updates.ts` (269 lines), deep-cloned locked `slotIds`, `volunteerIds`, and `cost`, included remaining slot windows on running speaker/manual cancellations, and passed `wasRunning` to `checkPreviousStillValid`.
- **Step-effective metadata & `buildStepWorlds` (`src/engine/types.ts`, `src/engine/updates.ts`, `src/engine/planner.ts`):**
  - Added optional `effectiveAttendance` and `effectivePriority` on `Assignment` in `src/engine/types.ts` (292 lines).
  - Extracted `advanceWorldForUpdate` shared by `processSingleUpdate` and exported `buildStepWorlds(scenario, result)` from `src/engine/updates.ts` (re-exported via `src/engine/index.ts`).
  - Stamped `effectiveAttendance` / `effectivePriority` on every Step 0..K assignment (preserving frozen values on `completed` assignments so later edits never rewrite historical snapshots), and populated `costBefore: 0, costAfter: a.cost.total, costDelta: a.cost.total` on every Step-0 `changeLog` entry in `src/engine/planner.ts` (231 lines).
- **18-figure consistency & tamper detection (`src/engine/validatorResources.ts`, `src/engine/validatorConsistency.ts`, `tests/engine/validator.test.ts`):**
  - In `src/engine/validatorResources.ts` (196 lines), used `assignment.effectiveAttendance ?? event.expectedAttendance` for `completed` assignments and live `event.expectedAttendance` for non-completed (`in_progress`/`scheduled`) assignments so a stale/tampered `effectiveAttendance` never masks a live `CAPACITY` violation (caught directly by `tests/engine/physicalTimeAndRunningRecheck.test.ts` Test 5).
  - In `src/engine/validatorConsistency.ts` (268 lines), verified `costBefore`, `costAfter`, and `costDelta` when present on `changeLog` entries, reconciled `logCostDeltaSum + overheadDelta === spendDeltaActual` at both Step 0 and Step > 0, and enforced all 10 `Impact` fields using effective attendance/priority deltas.
  - Updated `tests/engine/validator.test.ts` (294 lines) `buildSnapshot` and `snap1Valid` fixtures with Step-0/Step-1 cost fields and exact `impact` counts without weakening any assertion.
- **Unified UI, CSV, Briefing & CLI views:**
  - `src/lib/workspace/useWorkspaceSolve.ts` (64 lines): computes matched `{ solveResult, stepWorlds }` via `buildStepWorlds`.
  - `src/lib/csv.ts` (148 lines): outputs effective priority/attendance, appends `Completed Events`, `In-Progress Events`, `Scheduled Events`, and `Cancelled Events` summary rows, and appends `Cost Before (INR)`, `Cost After (INR)`, and `Cost Delta (INR)` columns to change-log CSV.
  - `src/components/timeline/UpdateStepper.tsx` (106 lines): shows separated `completed`, `running` (when `> 0`), `scheduled`, and `cancelled` counts.
  - `src/components/schedule/ScheduleTable.tsx` (288 lines): renamed `Active` filter to `Scheduled` (matching `scheduled`/`in_progress`) and displays effective priority/attendance in rows and capacity breakdown.
  - `src/components/schedule/VenueSlotGrid.tsx` (180 lines): switched `cellMap` to `Map<string, Assignment[]>` to render double-booked cells cleanly, updated legend to `Completed`, `Running`, `Moved`, `Closed`, and displayed effective attendance/priority and status labels.
  - `api/_lib/localCrisisParser.ts` (55 lines) & `src/lib/apiClient.ts` (171 lines): added optional `completedEvents`, `inProgressEvents`, and `scheduledEvents` to `BriefingInputSchema` (retaining `activeEvents`) and emitted separated counts in local briefings.
  - `scripts/check-data.ts` (67 lines): prints final sample counts as `${finCompleted} done/${finScheduled} sched/${finCancelled} cxl`.

## 3. File Line Counts (All Strictly `< 300` Raw Lines)
| File | Raw Lines |
| --- | ---: |
| `src/engine/types.ts` | 292 |
| `src/engine/updateChecks.ts` | 149 |
| `src/engine/updates.ts` | 269 |
| `src/engine/planner.ts` | 231 |
| `src/engine/validatorResources.ts` | 196 |
| `src/engine/validatorConsistency.ts` | 268 |
| `src/lib/workspace/useWorkspaceSolve.ts` | 64 |
| `src/lib/csv.ts` | 148 |
| `src/components/timeline/UpdateStepper.tsx` | 106 |
| `src/components/schedule/ScheduleTable.tsx` | 288 |
| `src/components/schedule/VenueSlotGrid.tsx` | 180 |
| `src/lib/apiClient.ts` | 171 |
| `api/_lib/localCrisisParser.ts` | 55 |
| `scripts/check-data.ts` | 67 |
| `tests/engine/validator.test.ts` | 294 |
| `tests/engine/viewExportParityAndTamper.test.ts` | 296 |

## 4. Test Refinements During Verification
- Fixed `validatorResources.ts` after `physicalTimeAndRunningRecheck.test.ts` Test 5 proved that applying `assignment.effectiveAttendance` to non-completed `in_progress` assignments let stale pre-surge attendance (`120`) mask live `event.expectedAttendance` (`190`).
- Adjusted `makeTamperScenario()` budget (`80000 -> 100000`, `U2` withdrawal `30000 -> 50000`) so `U1` (`fixedOverhead: 10000 -> 25000`) stays within budget with exact `spendDelta === 15000` before `U2` triggers move + cancellation, and pointed Test 4's change-log CSV assertion at `result.snapshots.at(1)` (where `E_MOVE` relocated).

## 5. Verification Gates
1. `npm.cmd run typecheck` — `TYPECHECK_EXIT=0`
2. `npm.cmd run lint` (`eslint . --max-warnings 0`) — `LINT_EXIT=0` (`0` errors, `0` warnings)
3. `npm.cmd test` — `TEST_EXIT=0` (**26/26 test files, 136/136 tests passed**, `3.83s`; `tests/engine/viewExportParityAndTamper.test.ts` `43ms`, `tests/engine/physicalTimeAndRunningRecheck.test.ts` `24ms`, `tests/engine/validator.test.ts` `14ms`; formatting-only line-count trim on `validator.test.ts` re-verified with `typecheck`, `lint`, and `validator.test.ts` `4/4` passed in `338ms`)
4. `npm.cmd run check-data` — `CHECK_DATA_EXIT=0`
   - `default-scenario.json`: S0 `30/30` `₹4,80,300` rem `₹19,700` `VALID` | Final(S3) `16 done/7 sched/7 cxl` `₹3,35,900` rem `₹14,100` `VALID`
   - `demo-case.json`: S0 `6/6` `₹4,63,250` rem `₹36,750` `VALID` | Final(S2) `2 done/3 sched/1 cxl` `₹3,35,750` rem `₹14,250` `VALID`
   - `cascade-recovery.json`: S0 `5/5` `₹2,84,750` rem `₹15,250` `VALID` | Final(S3) `1 done/4 sched/0 cxl` `₹2,78,250` rem `₹26,750` `VALID`
5. `npm.cmd run build` — `BUILD_EXIT=0` (`193 modules transformed`, `1.82s`, `sourcemap: false`; only the two upstream Rollup `@__PURE__` notices inside `node_modules/zod/v4/core/{regexes,util}.js`)
6. `npm.cmd audit --omit=dev` — `AUDIT_EXIT=0` (`found 0 vulnerabilities`)
7. Static checks — `RAW_OVER_300=0`, `NON_JS_IMPORTS=0`, `BAD_PATTERNS=0`, `ANY_HITS=0` across `src/` and `api/`.
