# Report 12 — Remove 100-Pt Judge Rubric, Centralize Defaults, Fix Prior-Cancel Reason & Remove Artificial UI Caps

## Files Created / Modified / Deleted
- Deleted `src/engine/scorer.ts` and `tests/engine/scorer.test.ts` — removed the judge-only 100-point rubric scorer from the product and test suite.
- `src/engine/defaults.ts` (32 lines) — created single source of truth constants (`MAX_UPLOAD_BYTES`, `DEFAULT_MAX_TEXT_LENGTH`, `MAX_PARSE_TEXT_LENGTH`, `MAX_BRIEFING_SUMMARY_LENGTH`, `MAX_CSV_ROWS = 2_000`, `MAX_CSV_COLS = 32`, `BUDGET_WARN_RATIO = 90`, `DEFAULT_SLOT_START`, `DEFAULT_SLOT_END`, `CsvImportDefaults`, `DEFAULT_CSV_IMPORT_DEFAULTS`).
- `src/engine/types.ts` (295 lines) — removed `RubricScore` and `Snapshot.score`; compacted `EventCategory` union to stay strictly under 300 lines.
- `src/engine/index.ts` (16 lines) — re-exports `./defaults.js` and removed `./scorer.js` export.
- `src/engine/planner.ts` (228 lines) — removed `computeRubricScore` import and `Snapshot.score` field.
- `src/engine/updates.ts` (286 lines) — removed `computeRubricScore`, added `lastCancelCauseByEvent` map initialized from Step 0 `changeLog` and updated on cancel/reinstate, preserving original cancellation reasons on both hard-cancel and prior-cancel branches instead of overwriting with `OVER_BUDGET`.
- `src/engine/sanitize.ts` (233 lines) — re-exports `MAX_UPLOAD_BYTES` and `DEFAULT_MAX_TEXT_LENGTH` from `./defaults.js`.
- `src/engine/validator.ts` (290 lines) — reused `bookingKey` from `./plannerBudget.js` across venue/speaker/volunteer conflict checks.
- `src/engine/csvFlatFormat.ts` (132 lines) & `src/engine/csvImport.ts` (255 lines) — accept optional `Partial<CsvImportDefaults>` overrides merged with `DEFAULT_CSV_IMPORT_DEFAULTS`, replacing hardcoded limits (`MAX_CSV_ROWS = 2_000`, `MAX_CSV_COLS = 32`, `DEFAULT_MAX_TEXT_LENGTH`) and fallback costs/times.
- `src/engine/normalize.ts` (134 lines) — accepts optional `csvDefaults?: Partial<CsvImportDefaults>` and uses `DEFAULT_SLOT_START` / `DEFAULT_SLOT_END`.
- `api/_lib/env.ts` (186 lines) — added optional `RATE_LIMIT_MAX_ENTRIES` (`100..50000`, default `2_000`).
- `api/_lib/security.ts` (260 lines) — imported `MAX_UPLOAD_BYTES` from `../../src/engine/defaults.js`.
- `api/health.ts` (47 lines), `api/solve.ts` (104 lines), `api/ai/briefing.ts` (82 lines), `api/ai/parse-disruption.ts` (92 lines) — passed `env.rateLimitMaxEntries` to `SlidingWindowRateLimiter` and used `MAX_BRIEFING_SUMMARY_LENGTH` / `MAX_PARSE_TEXT_LENGTH`.
- `api/_lib/localCrisisParser.ts` (264 lines) & `src/lib/apiClient.ts` (148 lines) — replaced `scoreTotal` with `activeEvents` / `cancelledEvents`, omitted `/100` from briefing output, and reused `MAX_PARSE_TEXT_LENGTH` / `MAX_BRIEFING_SUMMARY_LENGTH`.
- `src/components/kpi/KpiStrip.tsx` (136 lines) — imported `BUDGET_WARN_RATIO` and replaced `Feasibility & Score` with `Schedule Health` (`VALID ✓` / `INVALID`, violation count, `Click for constraint checks`).
- `src/components/kpi/ValidationModal.tsx` (105 lines) — renamed heading to `Hard Constraint Verification` and removed the `100-Point Case Rubric Breakdown` section.
- `src/App.tsx` (262 lines) — omitted score from `aria-live` step announcer.
- `src/components/editor/GlobalsAndSlotsEditor.tsx` (259 lines) — used `DEFAULT_SLOT_START` and `DEFAULT_SLOT_END`.
- `src/components/editor/ScenarioEditorView.tsx` (98 lines) — computed banner stats dynamically using `formatInr`.
- `src/components/editor/VolunteersEditor.tsx` (202 lines) — derived day-shift presets dynamically from unique sorted `scenario.slots` days.
- `src/components/editor/EventsEditor.tsx` (235 lines) — derived `maxDuration` from max slots on any single day in `scenario.slots`.
- `src/components/layout/HeaderBar.tsx` (158 lines) — validated preset selection dynamically via `SCENARIO_PRESETS.find(...)`.
- `src/components/modals/NlCrisisParserBox.tsx` (127 lines) — generated placeholder dynamically from active `scenario.venues` and `scenario.slots`.
- `src/components/modals/AddDisruptionModal.tsx` (273 lines) — lifted the artificial 2-venue cap on `VENUE_CLOSE`.
- `src/components/modals/ImportExportModal.tsx` (162 lines) & `src/components/modals/ImportTabPanel.tsx` (186 lines) — added collapsible `CSV Fallback Defaults (used if CSV omits budget/costs)` form passed to `normalizeScenarioInput(rawText, csvDefaults)`.
- `src/components/changelog/AuditSidebar.tsx` (176 lines) — reused `formatProviderLabel(briefing.provider)`.
- `src/components/modals/ApiInfoModal.tsx` (157 lines) — used `<YOUR_DEPLOYED_URL>` SSR fallback and a compact inline JSON body in the `curl` snippet.
- `scripts/check-data.ts` (66 lines) — removed `/100` score from console output.
- Tests updated: `tests/engine/validator.test.ts` (282 lines), `tests/engine/planner.test.ts` (154 lines), `tests/engine/updates.test.ts` (150 lines, added Test 4 for `SPEAKER_CANCELLED` preservation), `tests/engine/csvImport.test.ts` (109 lines, `2_005` rows limit + `rateLimitMaxEntries`), `tests/api/aiFallback.test.ts` (288 lines, `activeEvents`/`cancelledEvents` + `rateLimitMaxEntries`), `tests/api/solveEndpoint.test.ts` (245 lines, `rateLimitMaxEntries`), `tests/security/securityAudit.test.ts` (255 lines, `rateLimitMaxEntries`), `tests/ui/appRequirementsAndTheme.test.tsx` (91 lines, `Schedule Health` / `Hard Constraint Verification`).

## Verification Output
- `npm run typecheck`: exit `0` (0 errors)
- `npm run lint`: exit `0` (`eslint . --max-warnings 0`, 0 warnings)
- `npm test`: exit `0` — 18 passed (18 test files), 88 passed (88 tests) in 3.08s
- `npm run check-data`: exit `0`
  - `default-scenario.json`: S0 `30/30` `₹4,80,300` rem `₹19,700` `VALID` | Final(S3) `23 act/7 cxl` `₹3,35,900` rem `₹14,100` `VALID`
  - `demo-case.json`: S0 `6/6` `₹4,63,250` rem `₹36,750` `VALID` | Final(S2) `5 act/1 cxl` `₹3,35,750` rem `₹14,250` `VALID`
  - `cascade-recovery.json`: S0 `5/5` `₹2,84,750` rem `₹15,250` `VALID` | Final(S3) `5 act/0 cxl` `₹2,78,250` rem `₹26,750` `VALID`
- `npm run build`: exit `0` (`175 modules transformed`, built in 1.78s)
  - `dist/index.html` 0.68 kB (gzip 0.38 kB)
  - `dist/assets/index-B5DovJTL.css` 40.32 kB (gzip 7.50 kB)
  - `dist/assets/ApiInfoModal-K1ly49fE.js` 4.84 kB (gzip 1.83 kB)
  - `dist/assets/AddDisruptionModal-jYyJIS5U.js` 15.00 kB (gzip 4.15 kB)
  - `dist/assets/ScenarioEditorView-BQfAtdar.js` 23.18 kB (gzip 4.88 kB)
  - `dist/assets/ImportExportModal-gyC-SNtn.js` 29.21 kB (gzip 9.44 kB)
  - `dist/assets/zod-vendor-Dxl-OBfN.js` 91.31 kB (gzip 26.04 kB)
  - `dist/assets/index-Dtij_gER.js` 130.80 kB (gzip 32.90 kB)
  - `dist/assets/react-vendor-CI6SGl1L.js` 223.08 kB (gzip 69.17 kB)
- `npm audit --omit=dev`: exit `0` (`found 0 vulnerabilities`)

## Notes / Edge Cases Observed
- In `src/engine/updates.ts`, both the hard-cancel branch (line 169) and the `prev.status === 'cancelled'` branch (line 179) now reuse `lastCancelCauseByEvent.get(eventId)` so `SPEAKER_CANCELLED` and other prior cancellation reasons are never overwritten with `OVER_BUDGET` or generic `MANUAL_CANCEL`.
- All relative imports across `api/` and `src/engine/` end with `.js` (`ALL_ESM_JS_EXTENSIONS=OK`), and every `.ts`/`.tsx` file stays strictly under 300 lines (largest: `src/engine/types.ts` at 295 lines, `src/engine/validator.ts` at 290 lines).
- `git grep` across `src/`, `api/`, `scripts/`, and `tests/` confirmed zero remaining rubric/score references (only the negative assertion `not.toContain('100-Point')` in `tests/ui/appRequirementsAndTheme.test.tsx`).
- Benign Rollup upstream `@__PURE__` comment-position notices inside `node_modules/zod/v4/core/{regexes,util}.js` remain unchanged; build exits `0`.
- Zero new packages added.
