# Report 17 — Import Fidelity, Sequential Reference Validation & Physical Time-Overlap Enforcement

## Failing-First Regression Tests (TDD Proof)
Created `tests/engine/importAndTimeFidelity.test.ts` (257 lines, 8 tests) and ran `npx vitest run tests/engine/importAndTimeFidelity.test.ts` before modifying engine code — all **8/8 tests failed** reproducing the exact bugs:
1. `csv-120`: returned capacity `200` instead of `120`.
2. Conflicting duplicate flat CSV venue rows were silently accepted.
3. `csv-fifth-slot`: produced `4` distinct `(day, start)` pairs instead of `5`.
4. `csv-shift`: returned `['S1', 'S2']` instead of `['S2']` when volunteer name was blank.
5. `json-invalid-cost`: silently accepted `'TBD'` instead of throwing `SCHEMA_INVALID`.
6. `unknown-room`: silently accepted `VENUE_CLOSE(['A1'])` when only `'A'` existed.
7. `time-reversed`: `parseScenarioStrict` did not throw on `09:00–08:30`, `10:00–10:00`, or `25:00–26:00`.
8. `time-overlap`: scheduled `2` active events across physically overlapping slots (`09:00–10:30` vs `10:00–11:00`).

## Files Created / Modified
- `tests/engine/importAndTimeFidelity.test.ts` (257 lines) — 8 TDD regression tests covering all Track 1 defects (all now passing).
- `src/engine/slots.ts` (146 lines) — added `parseTimeMinutes(hhmm, allowEndOfDay24)`, `doSlotsOverlap(a, b)` (strict `[start, end)` intersection so adjacent slots do not conflict), and `buildSlotOverlapMap(slots)`.
- `src/engine/schema.ts` (206 lines) — validated `start` (`00:00..23:59`), `end` (`00:01..24:00`), and `start < end` refinement on `SlotSchema`.
- `src/engine/schemaRefinements.ts` (221 lines) — enforced non-decreasing same-day slot start times, baseline `scheduledVenueId`, and sequential `updates` entity validation (`completedEventIds`, `VENUE_CLOSE`, `VOLUNTEER_UNAVAILABLE`, `ATTENDANCE_CHANGE`, `EVENT_CANCEL`, `COST_CHANGE`, `SPEAKER_CANCEL.eventId`, `VENUE_ADD`, `EVENT_ADD`).
- `src/engine/normalizeStrict.ts` (113 lines) — extracted `isBlankInput`, `asNumber`, `parsePercent`, `parseInrAmount`, `parseStrictInrField`, `parseStrictNumberField`, and `parseStrictPercentField` (throwing `ScenarioInputError('SCHEMA_INVALID', ...)` on non-empty unparseable values and emitting warnings on defaulted omitted values).
- `src/engine/normalizeHelpers.ts` (232 lines) — re-exported strict helpers from `./normalizeStrict.js` and replaced silent `?? 0` fallbacks across venues, events, and updates.
- `src/engine/normalize.ts` (163 lines) — switched root, slot, volunteer, and operating-cost numeric parsing to strict helpers; added advisory warnings for unmatched `SPEAKER_CANCEL` `speakerId` and backdated update `atSlotId`.
- `src/engine/csvFlatFormat.ts` (223 lines) — stopped inflating room capacity (`defaults.defaultVenueCapacity` only, never `Math.max(att, ...)`), rejected conflicting duplicate venue/slot definitions, enforced strict event/budget numeric parsing, rolled 5th+ synthesized slots cleanly onto subsequent days (4 slots/day), supported optional `day`/`slot_start`/`slot_end`, and transparently labeled/disclosed synthesized volunteers and defaults.
- `src/engine/csvImport.ts` (279 lines) — fixed `VOLUNTEER` shift parsing (`col4` read independently of blank `col3`, warning on blank shift) and added strict `csvInt`/`csvNumber` parsing across `META`, `SLOT`, `VENUE`, `VOLUNTEER`, `EVENT`, and `UPDATE` rows.
- `src/engine/worldState.ts` (275 lines) — added `slotOverlaps: Map<SlotId, SlotId[]>` populated via `buildSlotOverlapMap(slots)` in both `createInitialWorldState` and `applyUpdateToWorldState`.
- `src/engine/plannerBudget.ts` (153 lines) — extended `isResourceFree` with optional `slotOverlaps` and `ignoreEventId`.
- `src/engine/planner.ts` (228 lines), `src/engine/repairState.ts` (171 lines), `src/engine/repair.ts` (280 lines), `src/engine/repairBudget.ts` (119 lines), `src/engine/updates.ts` (288 lines) — passed `slotOverlaps` to all `isResourceFree` calls, updated `tryOneHopSwap` blocker discovery, and checked overlapping `busyBySlot` in `updates.ts`.
- `src/engine/staffing.ts` (159 lines) — checked `world.slotOverlaps` inside `allocateVolunteersForEvent`.
- `src/engine/validator.ts` (284 lines) — extracted `recordOverlapCheck` to enforce physical slot-overlap conflicts for `VENUE_DOUBLE_BOOKED`, `SPEAKER_DOUBLE_BOOKED`, and `VOLUNTEER_DOUBLE_BOOKED` (shrinking file from 290 to 284 lines).

## Verification Output
- `npm.cmd run typecheck`: exit `0` (0 errors)
- `npm.cmd run lint`: exit `0` (`eslint . --max-warnings 0`, 0 warnings)
- `npm.cmd test`: exit `0` — 21 passed (21 test files), 110 passed (110 tests) in 3.58s
- `npm.cmd run check-data`: exit `0`
  - `default-scenario.json`: S0 `30/30` `₹4,80,300` rem `₹19,700` `VALID` | Final(S3) `23 act/7 cxl` `₹3,35,900` rem `₹14,100` `VALID`
  - `demo-case.json`: S0 `6/6` `₹4,63,250` rem `₹36,750` `VALID` | Final(S2) `5 act/1 cxl` `₹3,35,750` rem `₹14,250` `VALID`
  - `cascade-recovery.json`: S0 `5/5` `₹2,84,750` rem `₹15,250` `VALID` | Final(S3) `5 act/0 cxl` `₹2,78,250` rem `₹26,750` `VALID`
- `npm.cmd run build`: exit `0` (`184 modules transformed`, built in 1.81s, `sourcemap: false`)
  - `dist/index.html` 0.68 kB (gzip 0.38 kB)
  - `dist/assets/index-BQ6QFGED.css` 48.42 kB (gzip 8.36 kB)
  - `dist/assets/ApiInfoModal-K1ly49fE.js` 4.84 kB (gzip 1.83 kB)
  - `dist/assets/CreatePlanModal-DC4C7nSr.js` 6.16 kB (gzip 1.84 kB)
  - `dist/assets/AddDisruptionModal-MDffQB2C.js` 15.00 kB (gzip 4.15 kB)
  - `dist/assets/ScenarioEditorView-Oq2w1Ck5.js` 23.83 kB (gzip 4.96 kB)
  - `dist/assets/ImportExportModal-DpUuF2bq.js` 34.24 kB (gzip 10.77 kB)
  - `dist/assets/zod-vendor-Dxl-OBfN.js` 91.31 kB (gzip 26.04 kB)
  - `dist/assets/index-BWzH3xGV.js` 155.39 kB (gzip 39.98 kB)
  - `dist/assets/react-vendor-CI6SGl1L.js` 223.08 kB (gzip 69.17 kB)
- `npm.cmd audit --omit=dev`: exit `0` (`found 0 vulnerabilities`)

## Notes / Edge Cases Observed
- Extracted strict parsing helpers into `src/engine/normalizeStrict.ts` (113 lines) with zero circular imports so `normalizeHelpers.ts` dropped from 279 to 232 lines while preserving all existing exports.
- Every relative import across `src/engine/` ends with `.js` (`ENGINE_ESM_JS_EXTENSIONS=OK`); every created/modified `.ts` file stays strictly under 300 lines (largest: `src/engine/updates.ts` at 288 lines).
- Zero `Math.random(`, `dangerouslySetInnerHTML`, `eval(`, or `console.*` in new files; zero new npm packages added.
- Benign Rollup upstream `@__PURE__` comment-position notices inside `node_modules/zod/v4/core/{regexes,util}.js` remain unchanged; build exits `0`.
