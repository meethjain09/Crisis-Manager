# Prompt 11 — Non-Hardcoded Quick-Form Scenario Editor & Accessibility Polish

## Role & Rules
You are the **Writer** (code executor). Follow `PROJECT_MEMORY.md` and `docs/prompts/README.md` strictly.
- **Zero new packages.**
- **Every value starts with the problem-statement defaults (`5,000` attendees, `50` volunteers, `10` venues, `30` events, `₹5,00,000` budget), yet EVERY single field is live-editable by the user/judge!**
- **Strict Code Quality, Security & Accessibility Rules:**
  - Lazy-load `ScenarioEditorView` via `React.lazy` + `Suspense` so initial landing bundle stays compact (`index.js` unchanged).
  - Full **Light Mode + Dark Mode** styling matching existing components.
  - Native `<button type="button">` for every interactive control, explicit `<label htmlFor>` on every input/select, `sanitizeText` on all user-edited names/labels, non-negative integer clamping on all numeric inputs.
  - Zero `any`, zero `Math.random()` (use `generateSecureId` or sequential deterministic IDs like `V11`, `E31`, `VOL51`), zero `console.*` in `src/` or `api/`, zero dynamic bracket indexing `obj[key]`, every `.ts` / `.tsx` file **strictly under 300 lines**.
  - Do **not** weaken or delete any existing tests or lint rules.

## Read First
- `PROJECT_MEMORY.md`
- `docs/prompts/README.md`
- `src/App.tsx`
- `src/components/layout/HeaderBar.tsx`
- `src/components/volunteers/VolunteersView.tsx`
- `src/engine/types.ts`
- `src/engine/sanitize.ts`
- `README.md`

---

## Task 1 — Modular Quick-Form Scenario Editor (`src/components/editor/`, 5 Small Files < 230 Lines Each)

Create 5 focused files under `src/components/editor/`:

### 1.1 `src/components/editor/GlobalsAndSlotsEditor.tsx` (< 190 lines)
Props: `{ scenario: Scenario; onChange: (next: Scenario) => void }`.
- Clean 2-column form with explicit `<label htmlFor>` for:
  1. `Festival Name` (`id="edit-scenario-name"`, sanitized via `sanitizeText(val, 160)`)
  2. `Total Attendees` (`id="edit-total-attendees"`, integer `>= 0`)
  3. `Available Budget (INR)` (`id="edit-budget"`, integer `>= 0`)
  4. `Volunteer Cost / Slot (INR)` (`id="edit-vol-cost"`, integer `>= 0`)
  5. `Fixed Overhead (INR)` (`id="edit-fixed-overhead"`, integer `>= 0`)
- **Time Slots section:**
  - Compact table listing `scenario.slots` (`ID`, `Day`, `Start`, `End`, `Label`, `Delete` button disabled when `slots.length <= 1`).
  - `+ Add Slot` button appends a new slot with next sequential ID (`D{day}S{n}` or `S{length+1}`), contiguous `index`, and default times (`09:00`–`10:30`).
  - Removing a slot re-indexes remaining slots contiguously `0..N-1` AND cleanly scrubs the removed `slotId` from `venues[].closedSlotIds`, `volunteers[].availableSlotIds`, `events[].scheduledSlotId`/`allowedSlotIds`, and `updates[].atSlotId` (mapping removed `atSlotId` -> `null`) so `Scenario` always stays schema-valid!

### 1.2 `src/components/editor/VenuesEditor.tsx` (< 180 lines)
Props: `{ scenario: Scenario; onChange: (next: Scenario) => void }`.
- Header with `+ Add Venue` button (generates unique ID `V${nextNum}`, default `capacity: 200`, `costPerSlot: 4000`, `closedSlotIds: []`).
- Table/list of all venues with inline accessible inputs (`aria-label` per row field):
  - `Name`, `Capacity` (int `>= 1`), `Cost / Slot (INR)` (int `>= 0`), and `Remove` button (disabled when `venues.length <= 1`; removing a venue clears `scheduledVenueId` on any event pointing to it).

### 1.3 `src/components/editor/EventsEditor.tsx` (< 230 lines)
Props: `{ scenario: Scenario; onChange: (next: Scenario) => void }`.
- Header with `+ Add Event` button (generates unique ID `E${nextNum}`, default `category: 'workshop'`, `priority: 6`, `expectedAttendance: 100`, `durationSlots: 1`, `minVolunteers: 2`, `baseCost: 5000`, `scheduledSlotId: scenario.slots.at(0)?.id`, `scheduledVenueId: scenario.venues.at(0)?.id`).
- Compact editable table for all events:
  - `ID` (read-only badge), `Name`, `Category` (`<select>`), `Priority` (`1..10`), `Attendance` (`>= 0`), `Dur` (`1..3`), `Min Staff` (`>= 0`), `Base Cost (INR)` (`>= 0`), `Preferred Slot` (`<select>` including `Auto`), `Preferred Venue` (`<select>` including `Auto`), `Remove` button (disabled when `events.length <= 1`).

### 1.4 `src/components/editor/VolunteersEditor.tsx` (< 190 lines)
Props: `{ scenario: Scenario; onChange: (next: Scenario) => void }`.
- Header with `+ Add Volunteer` and `+ Add 5 Volunteers` buttons (generates unique `VOL${num}` IDs with all slots available by default).
- Compact editable table for volunteers:
  - `ID`, `Name`, **Shift Preset `<select>`** (`All Slots`, `Day 1 Only`, `Day 2 Only`, `First Half`, `Second Half`), `Max Slots` (blank = unlimited, or int `>= 0`), and `Remove` button.

### 1.5 `src/components/editor/ScenarioEditorView.tsx` (< 180 lines)
Props: `{ scenario: Scenario; onChangeScenario: (next: Scenario) => void; onResetPreset: () => void; onLoadBlankStarter: () => void }`.
- Top banner explaining *"Defaults match the problem statement (5,000 attendees, 50 volunteers, 10 venues, 30 events, ₹5,00,000). Edit any field below to re-solve live."*
- Quick action buttons: `New Minimal Custom Fest` (creates a clean 4-slot, 3-venue, 3-event, 10-volunteer starter with `budget: 250000` so a judge can build a fresh test case from scratch in seconds!) and `Reset to Preset Defaults`.
- Sub-tabs (`Globals & Slots`, `Venues (${scenario.venues.length})`, `Events (${scenario.events.length})`, `Volunteers (${scenario.volunteers.length})`) with `role="tablist"` / `role="tab"` / `aria-selected`.
- Renders the active sub-editor cleanly.

---

## Task 2 — Wire `Edit Scenario` Tab + Accessibility Polish (`App.tsx`, `HeaderBar.tsx`, `VolunteersView.tsx`, `README.md`)

1. **`src/App.tsx` (< 270 lines):**
   - Extend `WorkspaceTab = 'table' | 'grid' | 'volunteers' | 'editor'`.
   - Lazy-load `ScenarioEditorView` via `React.lazy(() => import('./components/editor/ScenarioEditorView').then((m) => ({ default: m.ScenarioEditorView })))`.
   - Add 4th tab `{ id: 'editor', label: 'Edit Scenario' }` and wire full ARIA tab attributes:
     - Each tab button has `id={`tab-${tab.id}`}` and `aria-controls={`panel-${tab.id}`}`.
     - Wrap active tab content in `<div id={`panel-${activeTab}`} role="tabpanel" aria-labelledby={`tab-${activeTab}`}>`.
   - Pass `onOpenEditor={() => setActiveTab('editor')}` to `HeaderBar` so judges see an `Edit Setup` button directly in the header too!
   - When `onChangeScenario(next)` runs: update `scenario` to `next`, set `presetId('custom')`, clamp `activeStep` cleanly (no need to reset to 0 unless `activeStep > next.updates.length`).

2. **`src/components/layout/HeaderBar.tsx`:**
   - Render optional `Edit Setup` `<button type="button">` when `onOpenEditor` is provided.

3. **`src/components/volunteers/VolunteersView.tsx`:**
   - Add `role="progressbar"`, `aria-label={`Idle volunteers in ${slot.id}`}`, `aria-valuemin={0}`, `aria-valuemax={availableTotal}`, and `aria-valuenow={idleIds.length}` to each per-slot bar!

4. **`README.md`:**
   - Update AI failover text & Mermaid diagram to show **`NVIDIA NIM (Primary) -> Gemini 2.5 Flash (Fallback) -> Offline Local Parser`**.
   - Mention **JSON & CSV upload/paste** (`{ csv }` on `POST /api/solve` + downloadable CSV template) and the **live `Edit Scenario` Quick-Form Editor** (editable Budget, Attendees, Operating Costs, Venues, Events, Volunteers, and Slots).

---

## Task 3 — UI Tests for Live Scenario Editing & CSV Import (`tests/ui/scenarioEditorAndCsv.test.tsx`, < 140 lines)

Start file with `// @vitest-environment jsdom`:
1. **Live Budget & Attendees Edit:** Render `<App />`, click `Edit Scenario` tab, await `#edit-budget` and `#edit-total-attendees`, change budget to `420000` and total attendees to `3500` -> assert Header updates to `3,500 Attendees` and KPI strip shows `of ₹4,20,000` with `VALID ✓`.
2. **Add Venue Live:** Inside `Edit Scenario`, switch to `Venues` sub-tab, click `+ Add Venue` -> assert venue count increments (`11 Venues`) and `VALID ✓` holds.
3. **Edit Event Live:** Switch to `Events` sub-tab, click `+ Add Event` -> assert event count increments (`31 Events`) and `VALID ✓` holds.
4. **CSV Paste Import in UI:** Click `Import / Export`, await modal, click `Load Sample CSV Into Editor`, click `Load Pasted JSON / CSV` -> assert custom CSV scenario loads and renders `VALID ✓`.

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
1. Write `docs/reports/11-report.md` (include file line counts, total tests, and bundle chunk sizes).
2. Commit all changes with message:
   `feat(p11): add lazy interactive quick-form scenario editor, a11y tabpanel/progressbar polish, and updated README`
3. Push: `git push origin main`
4. Stop — all upgrades complete!
