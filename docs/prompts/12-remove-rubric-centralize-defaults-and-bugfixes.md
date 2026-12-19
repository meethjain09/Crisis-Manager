# Prompt 12 — Remove 100-Pt Judge Rubric, Centralize Defaults, Fix Prior-Cancel Reason & Remove Artificial UI Caps

## Role & Rules
You are the **Writer** (code executor). Follow `PROJECT_MEMORY.md` and `docs/prompts/README.md` strictly.
- **Zero new packages.**
- **ESM Relative Imports Rule:** Every relative import inside `api/` or `src/engine/` MUST include `.js` extension.
- **Security & Lint Rules (`eslint-plugin-security` + `no-console` on `src/**` & `api/**`):**
  - Zero dynamic bracket indexing `obj[key]` or `arr[i]`, zero `Math.random()`, zero `console.*` in `src/` or `api/`, zero `any`, every `.ts` / `.tsx` file **strictly under 300 lines**.
- Do **not** build the multi-user login system or UI redesign yet (those belong to P13 and P14).

## Read First
- `PROJECT_MEMORY.md`
- `docs/prompts/README.md`
- `src/engine/types.ts`
- `src/engine/updates.ts`
- `src/engine/validator.ts`
- `src/engine/sanitize.ts`
- `src/engine/csvImport.ts`
- `src/engine/csvFlatFormat.ts`
- `api/_lib/env.ts`
- `api/_lib/security.ts`
- `api/_lib/rateLimit.ts`
- `api/ai/briefing.ts`
- `api/ai/parse-disruption.ts`
- `src/components/kpi/KpiStrip.tsx`
- `src/components/kpi/ValidationModal.tsx`
- `src/components/modals/AddDisruptionModal.tsx`
- `src/components/modals/ApiInfoModal.tsx`
- `src/components/modals/NlCrisisParserBox.tsx`
- `src/components/editor/EventsEditor.tsx`
- `src/components/editor/VolunteersEditor.tsx`
- `src/components/editor/ScenarioEditorView.tsx`
- `src/components/changelog/AuditSidebar.tsx`

---

## Task 1 — Remove the 100-Point Judge Rubric Everywhere

The 100-point rubric belongs to hackathon judges, NOT inside the live product:
1. **Delete** `src/engine/scorer.ts` and `tests/engine/scorer.test.ts`.
2. **`src/engine/types.ts` & `src/engine/index.ts`:** Remove `RubricScore` interface, remove `score: RubricScore` from `Snapshot`, and remove `export * from './scorer.js'` from `src/engine/index.ts`.
3. **`src/engine/planner.ts` & `src/engine/updates.ts`:** Remove `computeRubricScore` imports and `score` fields from `Snapshot` objects.
4. **`api/_lib/localCrisisParser.ts`, `api/ai/briefing.ts`, `src/lib/apiClient.ts`:** Remove `scoreTotal` from `BriefingInputSchema` and briefing text (use active/cancelled counts + `valid` + spend/budget instead).
5. **`src/components/kpi/KpiStrip.tsx`, `ValidationModal.tsx`, `src/App.tsx`, `scripts/check-data.ts`, `tests/engine/validator.test.ts`, `tests/ui/appRequirementsAndTheme.test.tsx`, `tests/api/aiFallback.test.ts`:**
   - Replace `Feasibility & Score` card with clean **`Schedule Health`** (`VALID ✓ · 0 violations` / `INVALID · N issues`, `Click for constraint checks`).
   - Remove the `100-Point Case Rubric Breakdown` section from `ValidationModal.tsx` (rename modal heading to `Hard Constraint Verification`).
   - Update `scripts/check-data.ts` output to print `VALID` / `INVALID` + spend/remaining/active/cancelled counts (no `/100` score).
   - Update `App.tsx` `aria-live` announcer to omit score.

---

## Task 2 — Single Source of Truth Defaults (`src/engine/defaults.ts`, < 80 lines)

Create `src/engine/defaults.ts` and replace ALL duplicated magic numbers/strings across `src/` and `api/`:

```ts
export const MAX_UPLOAD_BYTES = 1_048_576;
export const DEFAULT_MAX_TEXT_LENGTH = 240;
export const MAX_PARSE_TEXT_LENGTH = 500;
export const MAX_BRIEFING_SUMMARY_LENGTH = 360;
export const MAX_CSV_ROWS = 2_000;
export const MAX_CSV_COLS = 32;
export const BUDGET_WARN_RATIO = 90;

export const DEFAULT_SLOT_START = '09:00';
export const DEFAULT_SLOT_END = '10:30';

export interface CsvImportDefaults {
  budget: number;
  totalAttendees: number;
  volunteerCostPerSlot: number;
  fixedOverhead: number;
  defaultVenueCapacity: number;
  defaultVenueCostPerSlot: number;
  slotStart: string;
  slotEnd: string;
}

export const DEFAULT_CSV_IMPORT_DEFAULTS: Readonly<CsvImportDefaults> = Object.freeze({
  budget: 500_000,
  totalAttendees: 5_000,
  volunteerCostPerSlot: 200,
  fixedOverhead: 35_000,
  defaultVenueCapacity: 250,
  defaultVenueCostPerSlot: 5_000,
  slotStart: DEFAULT_SLOT_START,
  slotEnd: DEFAULT_SLOT_END,
});
```

Wire `src/engine/defaults.ts` across:
- `src/engine/sanitize.ts`: re-export `MAX_UPLOAD_BYTES` and `DEFAULT_MAX_TEXT_LENGTH` from `./defaults.js`.
- `api/_lib/security.ts`: import `MAX_UPLOAD_BYTES` from `../../src/engine/defaults.js` (remove duplicate `1_048_576`).
- `src/engine/normalize.ts` & `src/components/editor/GlobalsAndSlotsEditor.tsx`: use `DEFAULT_SLOT_START` (`'09:00'`) and `DEFAULT_SLOT_END` (`'10:30'`).
- `api/ai/parse-disruption.ts`, `api/_lib/localCrisisParser.ts`, `src/lib/apiClient.ts`: use `MAX_PARSE_TEXT_LENGTH` (`500`) consistently everywhere!
- `api/ai/briefing.ts`, `api/_lib/localCrisisParser.ts`, `src/lib/apiClient.ts`: use `MAX_BRIEFING_SUMMARY_LENGTH` (`360`) consistently everywhere!
- `src/engine/validator.ts`: import and reuse `bookingKey` from `./plannerBudget.js` (remove duplicated `` `${id}::${sId}` `` strings).
- `src/components/kpi/KpiStrip.tsx`: import `BUDGET_WARN_RATIO` from `../../engine`.
- `api/_lib/env.ts` & `api/_lib/rateLimit.ts`: add optional `RATE_LIMIT_MAX_ENTRIES` env var (integer `100..50000`, default `2000`) and pass `env.rateLimitMaxEntries` when constructing `SlidingWindowRateLimiter`.
- Re-export `./defaults.js` from `src/engine/index.ts`.

---

## Task 3 — Fix Prior-Cancellation Reason Preservation (`src/engine/updates.ts`)

Fix the bug where previously cancelled events got overwritten with `OVER_BUDGET`:
- Track `lastCancelCauseByEvent = new Map<EventId, CausalNote>()` across snapshots inside `solveScenario` (initialized from `snap0.changeLog` for any event cancelled at Step 0, and updated after each step whenever an event is cancelled).
- In `processSingleUpdate`, when `prev.status === 'cancelled'`:
  - Pass the preserved `lastCancelCauseByEvent.get(eventId) ?? { reasonCode: 'MANUAL_CANCEL', reason: 'Previously cancelled' }` to `setCancelledAssignment` instead of hardcoding `'OVER_BUDGET'`!
- Add a unit test in `tests/engine/updates.test.ts` verifying that an event cancelled in `U1` due to `SPEAKER_CANCELLED` retains its `SPEAKER_CANCELLED` cause (never overwritten with `OVER_BUDGET`) in `U2` and `U3`!

---

## Task 4 — Remove Hardcoded IDs, Artificial UI Caps & Silent CSV Assumptions

1. **User-Editable Flat CSV Defaults (`src/engine/csvFlatFormat.ts`, `csvImport.ts`, `normalize.ts`, `ImportTabPanel.tsx`):**
   - `parseCsvToRawScenario(rawCsv: string, defaults?: Partial<CsvImportDefaults>)` and `normalizeScenarioInput(rawInput: unknown, csvDefaults?: Partial<CsvImportDefaults>)` merge `defaults` with `DEFAULT_CSV_IMPORT_DEFAULTS`.
   - In `ImportTabPanel.tsx`, add a compact collapsible `<details>` block `"CSV Fallback Defaults (used if CSV omits budget/costs)"` with editable `<label htmlFor>` inputs for `Budget (INR)`, `Volunteer Cost/Slot`, `Fixed Overhead`, and `Default Room Capacity` (pre-filled from `DEFAULT_CSV_IMPORT_DEFAULTS`), passed into `normalizeScenarioInput(rawText, csvDefaults)`.
2. **`src/components/layout/HeaderBar.tsx`:** Validate preset selection dynamically via `SCENARIO_PRESETS.some((p) => p.id === value)` instead of hardcoded string checks.
3. **`src/components/editor/ScenarioEditorView.tsx`:** Compute banner text dynamically from the active scenario (`${attendees} attendees, ${scenario.volunteers.length} volunteers, ${scenario.venues.length} venues, ${scenario.events.length} events, ${formatInr(scenario.budget)}`) instead of hardcoded stats.
4. **`src/components/modals/NlCrisisParserBox.tsx`:** Build the input placeholder dynamically from `scenario.venues.at(0)?.id`, `scenario.venues.at(1)?.id`, and `scenario.slots.at(0)?.id` (fallback generic text if absent).
5. **`src/components/modals/AddDisruptionModal.tsx`:** Remove the artificial 2-venue cap on `VENUE_CLOSE` so users can select any number of venues `>= 1`.
6. **`src/components/editor/VolunteersEditor.tsx`:** Derive day-shift options dynamically from `Array.from(new Set(scenario.slots.map((s) => s.day))).sort((a, b) => a - b)` (`All Slots`, `Day 1 Only`, `Day 2 Only`, `Day 3 Only`, ..., `First Half`, `Second Half`) so 3+ day festivals work seamlessly!
7. **`src/components/editor/EventsEditor.tsx`:** Compute `maxDuration = max slots on any single day in scenario.slots` (instead of hardcoded `max={3}`).
8. **`src/components/changelog/AuditSidebar.tsx`:** Reuse `formatProviderLabel(briefing.provider)` from `../../lib/apiClient` instead of duplicating inline ternary labels.
9. **`src/components/modals/ApiInfoModal.tsx`:** Use `typeof window !== 'undefined' ? window.location.origin : '<YOUR_DEPLOYED_URL>'` (never hardcoded `http://localhost:5173`) and embed a compact inline JSON body in the `curl` snippet instead of `@samples/demo-case.json`.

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
1. Write `docs/reports/12-report.md`.
2. Commit all changes with message:
   `refactor(p12): remove 100-pt rubric, centralize defaults, preserve cancel reasons, and lift artificial UI caps`
3. Push: `git push origin main`
4. Stop and wait for Prompt 13.
