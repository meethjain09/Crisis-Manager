# Prompt 06 — Simple Light + Dark Operational UI Workspace

## Role & Rules
You are the **Writer** (code executor). Follow `PROJECT_MEMORY.md` and `docs/prompts/README.md` strictly.
- **Keep UI simple, crisp, uncluttered, and 100% aligned with the problem statement.** No fluff, no decorative charts, no login wall — opening the app immediately displays the live solved festival plan.
- **Two Complete Themes:** Full **Light Mode** AND **Dark Mode** (`<html class="dark">`) with WCAG AA contrast (`>= 4.5:1`) in both themes and 1-click toggle in the header.
- **Accessibility & Security Rules:**
  - `<a href="#main-content" className="sr-only focus:not-sr-only ...">Skip to main content</a>` and `<main id="main-content" tabIndex={-1}>`.
  - Native `<button type="button">` for EVERY interactive action (never `onClick` on `<div>`, `<article>`, or `<tr>`).
  - `<label htmlFor>` on every `<select>` / `<input>`; `role="progressbar"` (`aria-valuemin`, `aria-valuemax`, `aria-valuenow`) on budget bar and stepper; `aria-live="polite"` status announcer; `aria-hidden="true"` on decorative inline SVG icons; `Escape` closes modals.
  - Zero `dangerouslySetInnerHTML`, zero `console.*` in `src/`, zero `any`, zero dynamic bracket indexing `obj[key]`, zero `Math.random()`.
  - Every `.ts` / `.tsx` file **strictly under 300 lines**.
- **Zero new dependencies** — use React 19 + Tailwind CSS v4 + clean inline SVG icons (`16px` stroke icons).
- Do **not** build the Import/Export modal, Add Disruption modal, or AI proxy yet (those belong to P07–P08).

## Read First
- `PROJECT_MEMORY.md`
- `docs/prompts/README.md`
- `src/engine/index.ts`
- `src/engine/types.ts`
- `src/index.css`
- `index.html`

---

## Task 1 — Presets, Theme Manager & Formatters (`src/data/` & `src/lib/`)

1. **`src/data/presets.ts` (< 60 lines):**
   - Import the three JSON fixtures directly (`samples/default-scenario.json`, `samples/demo-case.json`, `samples/cascade-recovery.json`) and validate/type them via `parseScenarioStrict` (exported as `SCENARIO_PRESETS: readonly ScenarioPreset[]`, where each preset has `{ id: 'default' | 'demo' | 'cascade'; label: string; shortTag: string; scenario: Scenario }`):
     - `'default'`: `"Techfest 2026 — 30 Events (₹5L)"`, `shortTag: "30 Events · 5,000 Attendees"`
     - `'demo'`: `"Official Demo Case — 200-Seat Workshop (₹5L → ₹3.5L)"`, `shortTag: "Budget -30% · 120 vs 220"`
     - `'cascade'`: `"Cascade Recovery — 1-Hop Swap & Reinstatement"`, `shortTag: "Swap + Grant Recovery"`

2. **`src/lib/theme.ts` (< 75 lines):**
   - `export type ThemeMode = 'light' | 'dark';`
   - Validate stored value in `localStorage` (`'crisis-manager-theme'`) with Zod (`z.enum(['light', 'dark'])`) inside `try/catch` (returning system preference `window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'` if absent or invalid).
   - Export `getInitialTheme(): ThemeMode`, `applyTheme(mode: ThemeMode): void` (toggles `document.documentElement.classList.toggle('dark', mode === 'dark')`, sets `document.documentElement.dataset.theme = mode`, and saves to `localStorage` safely).

3. **`src/lib/format.ts` (< 120 lines):**
   - `formatInr(amount: number): string` -> `₹3,35,750` (handles negatives cleanly as `-₹1,18,400`).
   - `formatSignedInr(delta: number): string` -> `+₹12,000` / `-₹1,18,400` / `₹0`.
   - `formatSlotShort(slot: Slot | undefined): string` -> `D2S3 · Day 2 12:00–13:30`.
   - `getStatusMeta(status: EventStatus, locked: boolean): { label: string; badgeClass: string }` — returns explicit Tailwind classes with high contrast in BOTH Light and Dark mode:
     - `completed` (locked): Emerald (`bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200 border-emerald-300 dark:border-emerald-800`)
     - `in_progress` (locked): Sky (`bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200 border-sky-300 dark:border-sky-800`)
     - `scheduled`: Blue (`bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200 border-blue-300 dark:border-blue-800`)
     - `cancelled`: Rose (`bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200 border-rose-300 dark:border-rose-800`)
   - `getDispositionLabel(disposition: StepDisposition): string | null` -> `'Moved'`, `'Restaffed'`, `'Cancelled This Step'`, `'Reinstated'`, `'Locked'`, or `null`.

4. **`src/index.css` (< 50 lines):**
   - Keep `@import "tailwindcss";` and `@custom-variant dark (&:where(.dark, .dark *));`.
   - Set crisp base font stack (`system-ui, -apple-system, Segoe UI, Roboto, sans-serif`), smooth background/text transition, and clean visible focus rings (`:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }`).

---

## Task 2 — ErrorBoundary & Layout Components (`src/components/`)

1. **`src/components/common/ErrorBoundary.tsx` (< 80 lines):**
   - React class `ErrorBoundary` catching render errors and showing a clean Light/Dark recovery card with a `<button type="button">` to reload/reset (NEVER renders raw stack traces).

2. **`src/components/layout/HeaderBar.tsx` (< 150 lines):**
   - Semantic `<header>` with:
     - Brand title `Crisis Manager` + subtitle `Festival Disruption Planner` + compact scale pill (`5,000 Attendees · 50 Volunteers · 10 Venues · 30 Events`, computed dynamically from active `scenario`).
     - Accessible `<label htmlFor="preset-select">` + `<select id="preset-select">` switching between the 3 presets.
     - Light / Dark Theme toggle `<button type="button" aria-label="Switch to dark mode">` (or light mode) with clean inline Sun/Moon SVG (`aria-hidden="true"`) + text label (`Dark` / `Light`).
     - Optional action button slots (`onOpenImportExport?`, `onOpenAddDisruption?`, `onOpenApiInfo?`) rendered when provided (so P07 plugs in cleanly with zero refactor).

3. **`src/components/timeline/UpdateStepper.tsx` (< 170 lines):**
   - Semantic `<nav aria-label="Disruption update timeline">`:
     - Row of native `<button type="button">` step pills (`0. Starting Plan`, `1. U1: ...`, `2. U2: ...`, ...), with `aria-current="step"` on active step.
     - `← Prev` and `Next →` buttons (disabled at bounds) + `Reset to Step 0` button.
     - Progress bar (`role="progressbar"`, `aria-valuemin={0}`, `aria-valuemax={snapshots.length - 1}`, `aria-valuenow={activeStep}`).
     - Clear **Clock Freeze Pill**: shows `Clock: Pre-Festival (All Upcoming)` at Step 0 or `Clock: ${snapshot.clockSlotId} · ${lockedCount} completed event(s) fixed` on updates.

4. **`src/components/kpi/KpiStrip.tsx` (< 180 lines):**
   - 5 clean responsive cards (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-5`):
     1. **Spend & Budget:** `formatInr(snapshot.totalSpend)` of `formatInr(snapshot.budget)` · Remaining: `formatInr(snapshot.remainingFunds)` · visual `role="progressbar"` budget bar (`amber` > 90%, `emerald` <= 90%, `rose` if over budget).
     2. **Events Status:** `${activeCount} / ${totalCount} Active` · breakdown `${completedCount} Completed (Fixed) · ${upcomingCount} Upcoming · ${cancelledCount} Cancelled`.
     3. **Unassigned Volunteers:** `${idleInClockOrPeak} idle in slot` · `${snapshot.unassignedVolunteerIds.length} idle full-fest` (with `<button type="button">` jumping straight to the Volunteers tab!).
     4. **Update Impact:** `Moved: ${impact.eventsMoved} · Cut: ${impact.eventsCancelledNow} · Spend: ${formatSignedInr(impact.spendDelta)} · Seats: ${impact.attendanceServedDelta >= 0 ? '+' : ''}${impact.attendanceServedDelta}`.
     5. **Feasibility & Score:** Native `<button type="button">` showing `VALID ✓` (or `INVALID`) + `${snapshot.score.total} / 100 pts` (`Click for breakdown`) opening `ValidationModal`.

5. **`src/components/kpi/ValidationModal.tsx` (< 160 lines):**
   - Accessible dialog (`role="dialog"`, `aria-modal="true"`, `aria-labelledby`), closes on `Escape` key or Close button.
   - Displays:
     - 6 explicit constraint checks (`Venue Capacities`, `Minimum Staffing & Shifts`, `No Time/Room/Speaker Conflicts`, `Budget ≤ Revised Limit`, `Completed Events Locked`, `Schedule ↔ Cost ↔ ChangeLog 1:1 Sync`), showing green pass or violation details.
     - 5-row **100-Point Case Rubric Breakdown**: Completed Events (`/30`), Budget Efficiency (`/20`), Resource Allocation (`/20`), Disruption Adaptation (`/20`), Consistency (`/10`), Total (`/100`).

---

## Task 3 — Main Workspace Views (`ScheduleTable`, `VenueSlotGrid`, `VolunteersView`, `AuditSidebar`)

1. **`src/components/schedule/ScheduleTable.tsx` (< 240 lines):**
   - Filter bar: `<label htmlFor="event-search">` text search + native `<button type="button">` filter pills (`All`, `Changed This Step`, `Active`, `Completed`, `Cancelled`) with `aria-pressed`.
   - Clean responsive table displaying **every required output column**:
     - `Event ID` (mono badge)
     - `Event & Priority` (name, category, `P1..P10`, `expectedAttendance` seats)
     - `Slot(s)` (`slotId` + day/time; if moved vs `prevSnapshot`, shows inline amber `prevSlot → slot`)
     - `Room` (`venueId` + name + `attendance / capacity` seats; if moved vs `prevSnapshot`, shows inline amber `prevVenue → venue`)
     - `Staffing` (`assigned / min` + volunteer ID chips)
     - `Status` (high-contrast status pill + `Locked` icon if locked + disposition badge)
     - `Cost` (total in ₹ + subtle sub-line `Base + Room + Staff`, or `₹0` when cancelled)
   - Each event ID has a `<button type="button">` to focus/highlight that event in the Change Log rail.

2. **`src/components/schedule/VenueSlotGrid.tsx` (< 230 lines):**
   - Visual **Venues × Slots** matrix (`overflow-x-auto` table):
     - Rows = effective venues at current step (`venue.id`, `name`, `capacity` seats, `₹/slot`).
     - Columns = chronological slots (`D1S1..D2S6`, highlighting columns `< clockSlotId` with subtle muted header `Past / Locked`).
     - Cells:
       - If venue closed in that slot -> clear `CLOSED` shaded cell.
       - If event scheduled in `(venue, slot)` -> compact card showing `eventId`, truncated name, `att/cap`, `P{prio}`, `Locked` or `Moved` border highlight.
       - Empty open cell -> subtle `Open`.

3. **`src/components/volunteers/VolunteersView.tsx` (< 170 lines):**
   - Top section: **Unassigned Volunteers Summary** — shows `unassignedVolunteerIds` (full-fest idle IDs/names) AND a clean per-slot bar/grid from `snapshot.unassignedBySlot` showing exact idle volunteer count and IDs for each slot!
   - Bottom section: compact table of all volunteers (`ID`, `Name`, `Shift Slots`, `Assigned Events`, `Utilization` vs `maxSlots`).

4. **`src/components/changelog/AuditSidebar.tsx` (< 200 lines):**
   - Header with `This Step (${snapshot.changeLog.length})` vs `All Steps (${allLogs.length})` toggle buttons (`aria-pressed`).
   - Selected Update Summary banner (`snapshot.updateSummary`, budget `before -> after`, `fixedOverhead`, `lockedSpend`).
   - Scrollable list of Change Log cards: `eventId`, `action` badge, `from -> to` summary (`slot / room`), `reasonCode`, and full plain-English `reason` text (highlighted ring if matching `selectedEventId`).

---

## Task 4 — Thin Orchestrator `src/App.tsx` (< 220 lines) & `src/main.tsx`

- `src/main.tsx`: wraps `<App />` in `<ErrorBoundary>`.
- `src/App.tsx`:
  - Initializes theme via `getInitialTheme()` / `applyTheme()`; syncs `document.documentElement.lang = 'en'`.
  - Holds `presetId` (`'default'`), `scenario` (defaults to `default-scenario.json`), `activeStep` (`0`), `activeTab` (`'table' | 'grid' | 'volunteers'`), `selectedEventId`, and `validationOpen`.
  - Memoizes `solveResult = useMemo(() => solveScenario(scenario), [scenario])`.
  - Supports keyboard `ArrowLeft` / `ArrowRight` stepping (only when focus is NOT inside `<input>`, `<textarea>`, or `<select>`).
  - Renders `<a href="#main-content">Skip to main content</a>`, `HeaderBar`, `UpdateStepper`, `KpiStrip`, `<main id="main-content" tabIndex={-1}>` with 2-column desktop split (`lg:grid-cols-12`: 8 cols primary tabs + 4 cols `AuditSidebar`), `aria-live="polite"` announcer, and `ValidationModal`.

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
1. Write `docs/reports/06-report.md` (include file line counts and production bundle size).
2. Commit all changes with message:
   `feat(p06): build light/dark operational dashboard, stepper, schedule table, venue grid, volunteers view, and audit rail`
3. Push: `git push origin main`
4. Stop and wait for Prompt 07.
