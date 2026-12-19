# Prompt 07 — JSON/CSV Import & Formula-Safe Export, Live Disruption Injector, API Drawer & UI/Theme Tests

## Role & Rules
You are the **Writer** (code executor). Follow `PROJECT_MEMORY.md` and `docs/prompts/README.md` strictly.
- **Zero new production dependencies.** You may install ONLY `jsdom` and `@testing-library/react` as `devDependencies` (`npm install -D jsdom @testing-library/react`) for UI tests — confirm `npm audit --omit=dev` remains `0` vulnerabilities.
- **Accessibility & Security Rules:**
  - All 3 new modals lazy-loaded via `React.lazy` + `Suspense`, `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, `Escape` closes, native `<button type="button">` for every interactive element, `<label htmlFor>` on every input/select/textarea.
  - Full **Light Mode + Dark Mode** styling matching P06 components.
  - Zero `dangerouslySetInnerHTML`, zero `console.*` in `src/`, zero `any`, zero dynamic bracket indexing `obj[key]`, zero `Math.random()` (use `generateSecureId` from `src/engine/sanitize.ts`).
  - Every `.ts` / `.tsx` file **strictly under 300 lines**.
- Do **not** implement `/api/ai/*` endpoints yet (that belongs to P08).

## Read First
- `PROJECT_MEMORY.md`
- `docs/prompts/README.md`
- `vite.config.ts`
- `src/App.tsx`
- `src/components/layout/HeaderBar.tsx`
- `src/components/kpi/ValidationModal.tsx`
- `src/engine/sanitize.ts`
- `src/engine/normalize.ts`

---

## Task 1 — Formula-Safe CSV & JSON Export Utilities (`src/lib/csv.ts`, < 160 lines)

Export:
1. `exportScheduleToCsv(world: WorldState, snapshot: Snapshot): string`
   - Pass EVERY cell through `escapeCsvCell` from `src/engine/sanitize.ts` (neutralizing `= + - @ \t \r` formula injection).
   - Header row:
     `Event ID,Event Name,Category,Priority,Attendance,Status,Locked,Disposition,Slot(s),Room ID,Room Name,Room Capacity,Staff Count,Min Staff,Volunteer IDs,Base Cost (INR),Venue Cost (INR),Staff Cost (INR),Sunk Cost (INR),Total Cost (INR)`
   - One row per `Assignment` in `snapshot.assignments` (looking up event & venue from `world`).
   - Blank row followed by 5 summary rows:
     - `SUMMARY,Fixed Overhead,,,,,,,,,,,,,,,,,,${snapshot.fixedOverhead}`
     - `SUMMARY,Locked Spend,,,,,,,,,,,,,,,,,,${snapshot.lockedSpend}`
     - `SUMMARY,Total Spend,,,,,,,,,,,,,,,,,,${snapshot.totalSpend}`
     - `SUMMARY,Revised Budget,,,,,,,,,,,,,,,,,,${snapshot.budget}`
     - `SUMMARY,Remaining Funds,,,,,,,,,,,,,,,,,,${snapshot.remainingFunds}`
     - `SUMMARY,Unassigned Volunteers (Full Fest),${snapshot.unassignedVolunteerIds.join(' | ')}`
2. `exportChangeLogToCsv(snapshot: Snapshot): string`
   - Pass every cell through `escapeCsvCell`.
   - Header row: `Step,Update ID,Event ID,Action,From Slot,From Room,To Slot,To Room,Reason Code,Reason`.
3. `exportSolveResultToJson(result: SolveResult): string` -> `${JSON.stringify(result, null, 2)}\n`.
4. `downloadTextFile(filename: string, content: string, mimeType: string): void` -> browser `Blob` + `URL.createObjectURL` + temporary anchor click + `URL.revokeObjectURL`.

---

## Task 2 — Three Lazy-Loaded Accessible Modals (`src/components/modals/`)

### 2.1 `src/components/modals/ImportExportModal.tsx` (< 240 lines)
Props: `{ open: boolean; scenario: Scenario; world: WorldState; snapshot: Snapshot; solveResult: SolveResult; onImportScenario: (scenario: Scenario, warnings: string[]) => void; onClose: () => void }`.
- Closes on `Escape` or Close button.
- Two tabs (`Import Scenario`, `Export Output`) using native `<button type="button" role="tab">`:
  - **Import tab:**
    - File input (`<label htmlFor="scenario-file-input">`, `accept=".json,application/json,text/plain"`): reads file text (`FileReader` / `file.text()`), runs `assertSafeUploadPayload(text)` + `normalizeScenarioInput(text)`.
    - Paste JSON `<textarea id="scenario-json-input">` + `Load Pasted JSON` button running the same `normalizeScenarioInput(text)`.
    - Clear inline error banner (`role="alert"`) displaying typed `ScenarioInputError` message on bad/oversized/disguised HTML/SVG input, and yellow warning list when field aliases were normalized.
  - **Export tab:**
    - 4 one-click download buttons:
      1. `Download Full SolveResult (JSON)` (`crisis-manager-result.json`)
      2. `Download Step ${snapshot.step} Schedule (CSV)` (`crisis-manager-step-${snapshot.step}-schedule.csv`)
      3. `Download Step ${snapshot.step} Change Log (CSV)` (`crisis-manager-step-${snapshot.step}-changelog.csv`)
      4. `Download Active Scenario Input (JSON)` (`crisis-manager-scenario.json`)

### 2.2 `src/components/modals/AddDisruptionModal.tsx` (< 270 lines)
Props: `{ open: boolean; scenario: Scenario; onAddUpdate: (update: Update) => void; onRemoveUpdate: (updateId: string) => void; onResetUpdates: () => void; onClose: () => void }`.
- Closes on `Escape` or Close button.
- Form with `<label htmlFor>` on every control:
  - **Disruption Type** `<select>`: `VENUE_CLOSE`, `SPONSOR_WITHDRAW`, `BUDGET_CHANGE`, `SPEAKER_CANCEL`, `VOLUNTEER_UNAVAILABLE`, `ATTENDANCE_CHANGE`, `EVENT_CANCEL`.
  - **Effective Clock Slot (`atSlotId`)** `<select>`: `Pre-Festival (null)` plus all `scenario.slots`.
  - Dynamic type-specific inputs (no `any`, clean controlled state):
    - `VENUE_CLOSE`: venue selector (allows selecting 1 or 2 venues via checkboxes).
    - `SPONSOR_WITHDRAW`: mode (`Percent %` or `Fixed INR`) + positive number input + optional sponsor name.
    - `BUDGET_CHANGE`: mode (`New Budget INR` or `Signed Delta INR`) + integer input.
    - `SPEAKER_CANCEL`: select an event that has a `speakerId` (or any event).
    - `VOLUNTEER_UNAVAILABLE`: select volunteer ID(s).
    - `ATTENDANCE_CHANGE`: select event + new `expectedAttendance` integer.
    - `EVENT_CANCEL`: select event.
  - Optional description text input (sanitized via `sanitizeText`).
  - Submit button generates ID via `generateSecureId('U_LIVE')`, constructs typed `Update`, calls `onAddUpdate(update)`, and closes modal.
- Bottom section lists current `scenario.updates` with a `Remove` `<button type="button">` per update and a `Reset Updates` button.

### 2.3 `src/components/modals/ApiInfoModal.tsx` (< 140 lines)
Props: `{ open: boolean; onClose: () => void }`.
- Closes on `Escape` or Close button.
- Displays `GET /api/health`, `GET /api/solve`, and `POST /api/solve` using `window.location.origin`.
- Includes a copyable `curl` snippet (`Copy curl` button with `Copied!` feedback) and a `Ping /api/health` button that fetches `/api/health` and displays HTTP status, `engine`, `aiConfigured`, and `X-Request-Id` (handling network error cleanly without silent catch).

---

## Task 3 — Wire Modals in `src/App.tsx`, `HeaderBar.tsx` & Vendor Chunk Split (`vite.config.ts`)

1. `src/components/layout/HeaderBar.tsx`:
   - When `presetId === 'custom'`, render `<option value="custom">Custom: {scenario.name}</option>` and bind `<select value={presetId}>` so imported scenarios are clearly shown.
2. `src/App.tsx`:
   - Lazy-load `ImportExportModal`, `AddDisruptionModal`, and `ApiInfoModal` with `React.lazy` + `<Suspense fallback={null}>`.
   - Pass `onOpenImportExport`, `onOpenAddDisruption`, `onOpenApiInfo` to `HeaderBar`.
   - Disable `ArrowLeft`/`ArrowRight` global stepping whenever ANY modal is open.
   - When `onAddUpdate` runs: append the update to `scenario.updates` and automatically advance `activeStep` to the newly added step so the judge sees its impact immediately!
   - When `onImportScenario` runs: set `presetId('custom')`, `scenario`, `activeStep(0)`, and display any normalization warnings in a dismissible banner.
3. `vite.config.ts`:
   - Add `build.rollupOptions.output.manualChunks` grouping `react-vendor` (`react`, `react-dom`) and `zod-vendor` (`zod`) so bundle chunks stay compact with zero chunk warnings.

---

## Task 4 — Automated CSV & UI/WCAG/Theme Tests

1. `tests/lib/csv.test.ts`:
   - Verifies `exportScheduleToCsv` and `exportChangeLogToCsv` include required headers, financial summary rows (`Total Spend`, `Remaining Funds`), and neutralize formula-injection cells (`=SUM(A1)`, `+cmd`, `@evil`, `-1+1`) while preserving negative finite numbers.
2. `tests/ui/appRequirementsAndTheme.test.tsx` (start file with `// @vitest-environment jsdom`):
   - Renders `<App />` and verifies:
     1. Skip link (`Skip to main content`), `<main id="main-content">`, `document.documentElement.lang === 'en'`, default 30-event fest renders immediately (`VALID ✓`, `₹4,80,300`) with no login gate.
     2. Light / Dark theme toggle flips `document.documentElement.classList.contains('dark')` and persists to `localStorage`.
     3. Switching preset to **Official Demo Case** and clicking Step `2` shows `WS200`, `V_220`, `₹3,35,750`, `₹14,250`, and `V_120` rejection reason in the Change Log.
     4. Opening `ValidationModal` displays the 100-point rubric breakdown and closes on `Escape`.
     5. Opening `AddDisruptionModal` and adding a live `SPONSOR_WITHDRAW` update advances the timeline by 1 step with `VALID ✓`.

---

## Verify (All Must Exit `0` With `0` Warnings)

```bash
npm run typecheck
npm run lint
npm test
npm run check-data
npm run build
npm audit --omit=dev
```

## Commit & Push
1. Write `docs/reports/07-report.md` (include file line counts, test count, and split chunk sizes).
2. Commit all changes with message:
   `feat(p07): add import/export csv+json, live disruption injector, api modal, chunk split, and ui/theme tests`
3. Push: `git push origin main`
4. Stop and wait for Prompt 08.
