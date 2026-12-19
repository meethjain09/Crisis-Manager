# Report 14 — Calm, Decluttered Light + Dark UI Redesign & Final Release Polish

## Files Created / Modified
- `src/components/layout/HeaderBar.tsx` (127 lines) — simplified into a calm single-row top bar: brand mark, `My Plans` (`#plan-select`), and `+ New Plan` on the left; primary `+ Disruption`, `Import / Export`, icon-only Light/Dark toggle, subtle user chip (`session.name` + `Sign Out`), and ghost `API` button on the right. Moved verbose scenario stats out of the header into the workspace tab bar caption.
- `src/components/timeline/UpdateStepper.tsx` (103 lines) — single clean row with compact step pills (`0. Baseline`, `1. U1`, ...), `← Prev`, `Next →`, conditional `Reset` (only when `activeStep > 0`), clock pill (`Clock: D2S1 · N locked` / `Pre-Fest · Step k / N`), and thin bottom `role="progressbar"`.
- `src/components/kpi/KpiStrip.tsx` (113 lines) — consolidated 5 cards into 3 balanced cards (`Budget Remaining` with thin progress bar, `Events & Staffing` with `View staffing` jump button, and `Schedule Health` button opening `ValidationModal`).
- `src/components/schedule/ScheduleTable.tsx` (286 lines) — reduced table to 6 airy columns (`Event`, `Slot`, `Room`, `Staff`, `Status`, `Cost`) with move pills only when moved; clicking an event toggles an accessible `aria-expanded` inline detail row displaying day/time label, capacity utilization, exact volunteer IDs, full cost breakdown (`Base · Venue · Staff · Sunk`), step change reason, and `View full history` button jumping to `Changes`.
- `src/components/changelog/AuditSidebar.tsx` (181 lines) — removed cramped `max-h-[760px]` scroll box so the `Changes` tab flows naturally full-page with spacious cards, `This Step` / `All Steps` toggle, and `Briefing` button reusing `formatProviderLabel`.
- `src/components/WorkspaceView.tsx` (280 lines) — removed permanent 8/4 split rail in favor of full-width `max-w-7xl` layout with 5 crisp tabs (`Schedule`, `Venue Grid`, `Changes (N)`, `Volunteers (N)`, `Edit Setup`), right-side scenario meta caption, and `onViewHistory` wiring to focus `Changes` on the selected event.
- `README.md` (94 lines) — removed stale `100-Pt Scorer` / `Score` references and documented multi-user PBKDF2 Sign-Up / Sign-In + 1-click Demo Workspace, per-user multi-scenario plans + `+ New Plan` wizard (noting Zod-validated browser storage with optional cloud sync as a future extension), full-width 5-tab Light/Dark UI, and report link `docs/reports/14-report.md`.
- `tests/ui/appRequirementsAndTheme.test.tsx` (128 lines) — updated Test 3 to click the `Changes` tab before asserting `All Steps` / `V_120`, and updated Test 5 to assert `aria-valuenow="4"` and `aria-valuemax="4"` on `Timeline step progress`.
- `tests/ui/scenarioEditorAndCsv.test.tsx` (94 lines) — updated tab selectors to `Edit Setup` and added Test 5 verifying inline `ScheduleTable` row expansion (`aria-expanded`, `Cost Breakdown`, `Assigned Volunteers`) and `View full history` navigation into the `Changes` tab.

## Verification Output
- `npm run typecheck`: exit `0` (0 errors)
- `npm run lint`: exit `0` (`eslint . --max-warnings 0`, 0 warnings)
- `npm test`: exit `0` — 19 passed (19 test files), 95 passed (95 tests) in 3.24s
- `npm run check-data`: exit `0`
  - `default-scenario.json`: S0 `30/30` `₹4,80,300` rem `₹19,700` `VALID` | Final(S3) `23 act/7 cxl` `₹3,35,900` rem `₹14,100` `VALID`
  - `demo-case.json`: S0 `6/6` `₹4,63,250` rem `₹36,750` `VALID` | Final(S2) `5 act/1 cxl` `₹3,35,750` rem `₹14,250` `VALID`
  - `cascade-recovery.json`: S0 `5/5` `₹2,84,750` rem `₹15,250` `VALID` | Final(S3) `5 act/0 cxl` `₹2,78,250` rem `₹26,750` `VALID`
- `npm run build`: exit `0` (`181 modules transformed`, built in 1.87s)
  - `dist/index.html` 0.68 kB (gzip 0.38 kB)
  - `dist/assets/index-DKrk60pW.css` 47.19 kB (gzip 8.22 kB)
  - `dist/assets/ApiInfoModal-K1ly49fE.js` 4.84 kB (gzip 1.83 kB)
  - `dist/assets/CreatePlanModal-BlDKuPjI.js` 6.16 kB (gzip 1.84 kB)
  - `dist/assets/AddDisruptionModal-Cu_dpOwL.js` 15.00 kB (gzip 4.15 kB)
  - `dist/assets/ScenarioEditorView-D2713SlK.js` 23.83 kB (gzip 4.96 kB)
  - `dist/assets/ImportExportModal-BzXZtMez.js` 29.21 kB (gzip 9.44 kB)
  - `dist/assets/zod-vendor-Dxl-OBfN.js` 91.31 kB (gzip 26.04 kB)
  - `dist/assets/index-NTkXe9bn.js` 144.62 kB (gzip 37.09 kB)
  - `dist/assets/react-vendor-CI6SGl1L.js` 223.08 kB (gzip 69.17 kB)
- `npm audit --omit=dev`: exit `0` (`found 0 vulnerabilities`)

## Notes / Edge Cases Observed
- `src/engine/` and `api/` confirmed completely untouched (`ENGINE_API_UNTOUCHED=OK`).
- Main JS bundle shrank from `146.50 kB` to `144.62 kB` (gzip `37.09 kB`); all lazy modals/editor remain split cleanly into dedicated chunks.
- Every modified `.ts`/`.tsx` file stays strictly under 300 lines (`ScheduleTable.tsx` 286, `WorkspaceView.tsx` 280, `AuditSidebar.tsx` 181, `HeaderBar.tsx` 127, `KpiStrip.tsx` 113, `UpdateStepper.tsx` 103).
- All WCAG/ARIA/Light+Dark requirements preserved (skip link, `<main>`, `role="tablist"`/`tab`/`tabpanel`, `role="progressbar"`, `aria-expanded`, `aria-live="polite"`, `<label htmlFor>`, native `<button type="button">`, `Escape` modal close).
- Benign Rollup upstream `@__PURE__` comment-position notices inside `node_modules/zod/v4/core/{regexes,util}.js` remain unchanged; build exits `0`.
- Zero new packages added.
