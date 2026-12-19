# Prompt 14 — Calm, Decluttered Light + Dark UI Redesign & Final Release Polish

## Role & Rules
You are the **Writer** (code executor). Follow `PROJECT_MEMORY.md` and `docs/prompts/README.md` strictly.
- **Goal:** Make the workspace look **calm, spacious, clean, and effortless to scan** (Linear / Notion-inspired polish) — stop dumping every panel, volunteer chip, and cost sub-line onto one crowded screen at once!
- **Zero new packages.**
- **Zero engine or API changes** — keep `src/engine/` and `api/` untouched.
- **Security & Accessibility Rules:**
  - Preserve skip-to-main link, `<main id="main-content" tabIndex={-1}>`, `role="tablist"`/`tab`/`tabpanel`, `role="progressbar"`, `<label htmlFor>`, `aria-live="polite"`, native `<button type="button">` for all clicks, Light + Dark mode toggle, and `Escape` modal dismissal.
  - Zero `any`, zero `Math.random()`, zero `console.*` in `src/`, every `.ts` / `.tsx` file **strictly under 300 lines**.
  - Update UI test assertions ONLY where labels/tab layout intentionally simplified (do NOT weaken security/engine/auth assertions).

## Read First
- `PROJECT_MEMORY.md`
- `docs/prompts/README.md`
- `src/components/WorkspaceView.tsx`
- `src/components/layout/HeaderBar.tsx`
- `src/components/timeline/UpdateStepper.tsx`
- `src/components/kpi/KpiStrip.tsx`
- `src/components/schedule/ScheduleTable.tsx`
- `src/components/changelog/AuditSidebar.tsx`
- `README.md`

---

## Task 1 — Clean, Airy Single-Row Header (`src/components/layout/HeaderBar.tsx`, < 170 lines)

Simplify the top bar so it breathes:
- **Left:** Brand mark (`Crisis Manager`) + compact `My Plans` `<select id="plan-select">` + `+ New Plan` button.
- **Right:** Primary action `+ Disruption` (solid blue) + compact secondary `Import / Export` + Light/Dark toggle icon button + subtle user chip (`session.name` + `Sign Out`) + small `API` link button (ghost style).
- Move the verbose `5,000 Attendees · 50 Volunteers · 10 Venues · 30 Events` badge OUT of the header into a subtle one-line subtitle beneath the workspace heading inside `<main>` (keeping test text accessible while freeing header space!).

---

## Task 2 — Compact Timeline Stepper & 3-Card Summary Strip

1. **`src/components/timeline/UpdateStepper.tsx` (< 120 lines):**
   - Put step pills, `← Prev`, `Next →`, and compact clock pill (`Clock: D2S1 · 14 locked`) on a **single clean row** with generous horizontal breathing room and subtle thin bottom progress bar (`role="progressbar"`).
   - Hide the redundant `Reset to Step 0` text button when already at Step 0 (or keep as a compact icon/text button only when `activeStep > 0`).

2. **`src/components/kpi/KpiStrip.tsx` (< 130 lines):**
   - Consolidate the crowded 5 cards into **3 spacious, balanced cards** (`grid-cols-1 md:grid-cols-3 gap-4`):
     1. **Budget Remaining:** Big clean remaining figure (`formatInr(snapshot.remainingFunds)` remaining) + crisp sub-line (`Spend ${formatInr(snapshot.totalSpend)} of ${formatInr(snapshot.budget)}`) + clean thin `role="progressbar"` bar.
     2. **Events & Staffing:** `${activeCount} / ${totalCount} Active` + crisp single sub-line (`${completedCount} locked · ${cancelledCount} cancelled · ${snapshot.unassignedVolunteerIds.length} idle volunteers`, with clickable `View staffing` link jumping to `Volunteers` tab).
     3. **Schedule Health:** Native `<button type="button">` showing clean `VALID ✓` (or `INVALID`) + `${snapshot.validation.violations.length} violations` + subtle step delta (`${impact.eventsMoved} moved · ${impact.eventsCancelledNow} cut`). Opens `ValidationModal`.

---

## Task 3 — Full-Width Spacious Workspace & Expandable Table Rows (`WorkspaceView.tsx`, `ScheduleTable.tsx`)

1. **Remove the cramped permanent 8/4 split rail in `src/components/WorkspaceView.tsx` (< 280 lines):**
   - Give the active view **100% full width** (`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5`).
   - Clean underline/pill tab bar with 5 crisp tabs:
     - `Schedule` (default)
     - `Venue Grid`
     - `Changes (${activeSnapshot.changeLog.length})` (renders `AuditSidebar` full-width as a clean chronological feed!)
     - `Volunteers (${scenario.volunteers.length})`
     - `Edit Setup`
   - Subtle one-line scenario meta caption on the right side of the tab bar: `${attendees.toLocaleString('en-IN')} Attendees · ${scenario.volunteers.length} Volunteers · ${scenario.venues.length} Venues · ${scenario.events.length} Events`.
   - Clicking an Event ID in `Schedule` opens an inline **expandable detail row** (and optionally offers a button `View in Changes` that jumps to the `Changes` tab focused on that event!).

2. **Declutter `src/components/schedule/ScheduleTable.tsx` (< 280 lines):**
   - Reduce table columns to **6 crisp, airy columns** (`py-3.5 px-4`):
     1. `Event` (bold name + muted `E21 · P9 · 200 seats`)
     2. `Slot` (`D2S3` + subtle amber `V04 → V06` / `S2 → S3` move pill only when moved)
     3. `Room` (`V06 · Lecture Hall 220`)
     4. `Staff` (`4 / 4` clean fraction — full volunteer ID chips move inside the expandable detail row so cells stay super clean!)
     5. `Status` (single crisp status pill + lock icon if locked)
     6. `Cost` (right-aligned bold total `₹18,600` — `Base + Room + Staff` breakdown moves inside the expandable detail row!)
   - Clicking the Event name/ID native `<button type="button">` toggles its inline expandable detail panel showing:
     - Exact volunteer IDs (`VOL01, VOL02, ...`)
     - Exact cost breakdown (`Base`, `Venue`, `Staff`, `Sunk`)
     - Day/time label (`Day 2 · 12:00–13:30`)
     - Capacity utilization (`200 / 220 seats`)
     - Step change reason (if changed this step) + `View full history` button jumping to `Changes` tab!

---

## Task 4 — Polish `AuditSidebar.tsx` (`Changes` Tab) & Sync `README.md`

1. **`src/components/changelog/AuditSidebar.tsx`:** Remove `max-h-[760px]` cramped scroll box so the `Changes` tab flows naturally on the full page with generous spacing and readable cards.
2. **`README.md`:** Briefly mention the **multi-user PBKDF2 Sign-Up / Sign-In + 1-click Demo Workspace**, **per-user multi-scenario plans + `+ New Plan` wizard**, **full-width decluttered Light/Dark UI**, and note that current account/plan persistence uses Zod-validated browser storage (with optional cloud sync as a clean future extension).

---

## Task 5 — Verify UI Tests & Run All 6 Gates

Update `tests/ui/appRequirementsAndTheme.test.tsx` and `tests/ui/scenarioEditorAndCsv.test.tsx` if any tab/button label changed (e.g. `Edit Scenario` -> `Edit Setup`, `Changes` tab click before asserting `V_120` in Demo Case Test 3), then run all 6 gates:

```bash
npm run typecheck
npm run lint
npm test
npm run check-data
npm run build
npm audit --omit=dev
```

## Commit & Push
1. Write `docs/reports/14-report.md` (include file line counts, test count, and bundle summary).
2. Commit all changes with message:
   `feat(p14): redesign workspace into calm full-width light/dark layout with expandable rows and changes tab`
3. Push: `git push origin main`
4. Stop — complete!
