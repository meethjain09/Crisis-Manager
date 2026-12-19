# Prompt 21 Report — Physical Day+Time Progress, Physical Outage Propagation & Complete Running-Event Rechecks

## Status
Completed (`origin main` base: `aae5efa`). All 6 verification gates exited `0` (`0` warnings, `0` vulnerabilities, **25/25 test files, 132/132 tests passed**), and every `.ts`/`.tsx` file in `src/` and `api/` is strictly `< 300` lines.

## 1. Failing-First TDD Baseline
Created `tests/engine/physicalTimeAndRunningRecheck.test.ts` (259 lines) before modifying implementation code and ran `npx vitest run tests/engine/physicalTimeAndRunningRecheck.test.ts`:
- **Result:** `1 failed (1 file)`, **`5 failed (5 tests)`** in `49ms`:
  1. Staggered `09:00–11:00` event at `10:00`: `expected 'completed' to be 'in_progress'`.
  2. Parallel grid continuation: `getOccupiedSlots(slots, 'S1A', 2)` returned `['S1A', 'S1B']` instead of `['S1A', 'S2']`.
  3. Partial outage propagation: `VENUE_CLOSE` on `S_MID` (`10:00–11:00`) left `['S_MID']` without overlapping `S_LONG` (`09:00–11:00`).
  4. Running attendance surge: `E_RUN` stayed `'in_progress'` instead of `'cancelled'` after attendance surged `120 -> 190` in a `150`-seat room.
  5. Independent validator probes: `validateSnapshot` returned `valid: true` on tampered staggered `completed` event at `10:00`.

## 2. Root-Cause Fixes Implemented
- **Physical day+time & outage helpers (`src/engine/slots.ts`, 185 lines):**
  - Replaced `HHMM_RE` with linear `charCodeAt` `parseTimeMinutes` and cached `slotBounds(slot)` in a `WeakMap<Slot, { start: number; end: number }>`.
  - Added `isClockAtOrAfter`, `isSlotFinishedAtClock`, `isSlotRemainingAtClock`, and `expandPhysicalOutageSlots`.
  - Updated `isSlotBeforeClock` and `classifyEventLockAtClock` to compare physical `(day, start, end)` bounds (preserving `clockSlotId === null` defaults and unknown-ID errors).
  - Updated `getOccupiedSlots` to keep the `byIndex` sequential fast path when `directNext.start >= prevEnd`, falling back on parallel grids to the earliest same-day slot with `start >= prevEnd` (minimizing gap then `index`).
- **Physical time & outage propagation (`src/engine/worldState.ts`, 279 lines; `src/engine/updates.ts`, 291 lines; `src/engine/budgetExchange.ts`, 275 lines):**
  - Updated `isEventCompletedAtClock` to use `classifyEventLockAtClock(slotMap, occ, clockSlot.id) === 'completed'`.
  - Updated monotonic clock advancement in both `worldState.ts` and `updates.ts` to use `isClockAtOrAfter(updSlot, prevClock)`.
  - Routed `SPEAKER_CANCEL` (explicit `slotIds`), `VENUE_CLOSE`, and `VOLUNTEER_UNAVAILABLE` through `expandPhysicalOutageSlots(slots, slotOverlaps, clockSlot, update.slotIds)`.
  - Replaced `slot.index >= clockIdx` filtering in `budgetExchange.ts` with a shared `getUpcomingSlots(world)` helper using physical `isSlotBeforeClock`.
- **Complete running-event & historical validation (`src/engine/validatorConsistency.ts`, 216 lines; `src/engine/validatorResources.ts`, 193 lines; `src/engine/validator.ts`, 158 lines):**
  - Updated `canInProgressContinue` to filter `remSlots` via `isSlotRemainingAtClock`, require `event`, enforce `venue.capacity >= event.expectedAttendance`, reject duplicate/missing volunteers, and verify `minVolunteers` and `requiredSkills`.
  - Extracted per-assignment structural/resource checks into `validatorResources.ts`: `CAPACITY`, `UNDERSTAFFED`, duplicate/unknown volunteers, and `SKILL_MISMATCH` now run on **every** non-cancelled assignment (including frozen `completed` and `in_progress` records), keeping impossible pre-completed conflicts flagged at Step 1+ while remaining-slot checks on `in_progress` events use `isSlotRemainingAtClock`.
  - Zero hardcoding or fixture-ID branching anywhere.

## 3. File Line Counts (All Strictly `< 300` Lines)
| File | Lines |
| --- | ---: |
| `src/engine/slots.ts` | 185 |
| `src/engine/worldState.ts` | 279 |
| `src/engine/updates.ts` | 291 |
| `src/engine/budgetExchange.ts` | 275 |
| `src/engine/validatorConsistency.ts` | 216 |
| `src/engine/validatorResources.ts` | 193 |
| `src/engine/validator.ts` | 158 |
| `tests/engine/physicalTimeAndRunningRecheck.test.ts` | 259 |

## 4. Verification Gates
1. `npm.cmd run typecheck` — `TYPECHECK_EXIT=0`
2. `npm.cmd run lint` (`eslint . --max-warnings 0`) — `LINT_EXIT=0` (`0` errors, `0` warnings)
3. `npm.cmd test` — `TEST_EXIT=0` (**25/25 test files, 132/132 tests passed**, `6.01s`; isolated: `physicalTimeAndRunningRecheck.test.ts` `41ms`, `updates.test.ts` `94ms`)
4. `npm.cmd run check-data` — `CHECK_DATA_EXIT=0`
   - `default-scenario.json`: S0 `30/30` `₹4,80,300` rem `₹19,700` `VALID` | Final(S3) `23 act/7 cxl` `₹3,35,900` rem `₹14,100` `VALID`
   - `demo-case.json`: S0 `6/6` `₹4,63,250` rem `₹36,750` `VALID` | Final(S2) `5 act/1 cxl` `₹3,35,750` rem `₹14,250` `VALID`
   - `cascade-recovery.json`: S0 `5/5` `₹2,84,750` rem `₹15,250` `VALID` | Final(S3) `5 act/0 cxl` `₹2,78,250` rem `₹26,750` `VALID`
5. `npm.cmd run build` — `BUILD_EXIT=0` (`192 modules transformed`, `3.60s`, `sourcemap: false`; only the two upstream Rollup `@__PURE__` notices inside `node_modules/zod/v4/core/{regexes,util}.js`)
6. `npm.cmd audit --omit=dev` — `AUDIT_EXIT=0` (`found 0 vulnerabilities`)
7. Static checks — zero `.ts`/`.tsx` files `>= 300` lines in `src/` or `api/`, zero non-`.js` relative imports in `src/engine/` or `api/`, zero `Math.random()`, `console.*`, `dangerouslySetInnerHTML`, or `eval(`.
