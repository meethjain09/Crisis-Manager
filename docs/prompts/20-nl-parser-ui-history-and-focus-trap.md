# Prompt 20 (Track 4 of 4) — Multi-Clause Offline/Online NL Crisis Parser, Full-Steps Event History, Resource/Staffing Labels & Modal Focus Trap

> **Role:** Pure Code Writer. Follow every specification below literally.
> **Mandatory Rules:**
> 1. Read `PROJECT_MEMORY.md` first. Never scan `node_modules/` or `dist/`.
> 2. **Write the regression test file (`tests/ui/nlParserHistoryAndModals.test.tsx`) FIRST**, confirm the new tests fail against the current bugs, then implement the fixes until all existing + new tests pass.
> 3. **ESM `.js` rule:** Every relative import inside `src/engine/**` and `api/**` MUST end with `.js`.
> 4. **File size & lint gates:** Keep every `.ts`/`.tsx` file strictly `< 300` lines, zero `any`, zero `Math.random()`, zero `console.*`, zero dynamic `obj[key]` indexing (`eslint-plugin-security` `--max-warnings 0`), and do NOT weaken or delete any existing test.

---

## Defects Being Resolved in Track 4 (+ 1 Orchestrator Code-Audit Catch from P19)

1. **P19 Code-Audit Catch — Double `commitVolunteers` on `v1.ev` in `src/engine/budgetExchange.ts` L242 & L250:**
   In `runOneForTwoExchange`, `state.bookActive(v1.ev, v1.cand, addReason, '1-for-2 probe')` is called at L242, and when `c2` succeeds, L250 calls `state.bookActive(v1.ev, v1.cand, ...)` a second time **without calling `state.unbook(v1.ev)` first**, double-incrementing `volUsage.assignedSlotCount` for `v1.cand.volunteerIds`! Call `state.unbook(v1.ev)` right before L250's final `state.bookActive(v1.ev, ...)`.
2. **Natural-Language Disruption Parser (`parseDisruptionLocally` & `requestParsedDisruptions`):**
   - Collapsed multi-sentence instructions (`"Speaker SPK05 cancels at D1S5. Close V04 and V07 at D2S1. Sponsor withdraws 30% at D2S2."`) to a single clock (`D1S5`) and emitted updates in hardcoded `if`-block order instead of the user's text order.
   - Parsed `"Grant of INR 85000 at D2S3"` as a `SPONSOR_WITHDRAW` cut instead of a positive `BUDGET_CHANGE({ delta: 85000 })`.
   - Parsed `"Budget drops to INR 3.5 lakh"` as subtracting ₹3,50,000 (`SPONSOR_WITHDRAW`) instead of setting `BUDGET_CHANGE({ newBudget: 350000 })`.
   - When offline (`fetch` throws), `requestParsedDisruptions` in `src/lib/apiClient.ts` returned `{ ok: false, updates: [] }` instead of running the deterministic parser locally in the browser.
   - `NlCrisisParserBox.tsx` lacked old -> new budget & effective clock previews and did not block ambiguous text for clarification.
3. **UI, Navigation, Labels & Modal Keyboard Accessibility:**
   - Clicking `View full history` on an event (e.g., `WS200` at Step 2) opened the `Changes` tab on `This Step` (empty!) instead of opening `All Steps` focused on that event.
   - `AuditSidebar.tsx` formatted `entry.from === null` at Step 0 as `"Cancelled → D1S1 / V01"` instead of `"Initial placement → D1S1 / V01"`.
   - `KpiStrip.tsx` lumped locked events instead of displaying `completed`, `scheduled`, and `cancelled` counts separately.
   - `WorkspaceView.tsx` read volunteer/venue/event counts from initial `scenario` instead of `activeWorld` (missing `VENUE_ADD` / `EVENT_ADD` additions at the selected step).
   - `VolunteersView.tsx` did not distinguish **eligible idle** volunteers from on-shift volunteers already **at their shift cap (`maxSlots`)**.
   - `AddDisruptionModal.tsx` defaulted `atSlotId` to `D1S1` even when the scenario was already at `D2S2`, and allowed backdated clock selection without blocking/warning.
   - Modals (`ValidationModal`, `AddDisruptionModal`, `ImportExportModal`, `CreatePlanModal`, `ApiInfoModal`) handled `Escape` to close, **but did not move focus into the dialog, trap `Tab` / `Shift+Tab` inside the dialog, or restore focus to the trigger button on close**.

---

## Step 1 — Write Failing Regression Tests First (`tests/ui/nlParserHistoryAndModals.test.tsx`, < 290 lines)

Create `tests/ui/nlParserHistoryAndModals.test.tsx` (`// @vitest-environment jsdom`) testing:
1. **Multi-clause NL parser order, clocks, grants, and "drops to" (`parseDisruptionLocally` & `parseDisruptionWithDiagnostics`):**
   - `"Close V04 and V07 at D2S1 and drop budget by 30%"` -> `[VENUE_CLOSE(['V04','V07']) @ D2S1, SPONSOR_WITHDRAW(30%) @ D2S1]`.
   - `"Speaker SPK05 cancels at D1S5. Close V04 and V07 at D2S1. Sponsor withdraws 30% at D2S2."` -> 3 updates in exact order (`SPEAKER_CANCEL(SPK05)` @ `D1S5`, `VENUE_CLOSE(['V04','V07'])` @ `D2S1`, `SPONSOR_WITHDRAW(30%)` @ `D2S2`).
   - `"Grant of INR 85000 at D2S3"` -> `[BUDGET_CHANGE({ atSlotId: 'D2S3', delta: 85000 })]`.
   - `"Budget drops to INR 3.5 lakh"` and `"Set budget to INR 3.5 lakh"` -> `[BUDGET_CHANGE({ atSlotId: null, newBudget: 350000 })]` (applying to a ₹5,00,000 scenario leaves `final.budget === 350000`!).
   - Ambiguous input `"Budget INR 50000"` or `"Close hall at D2S1"` (with no matching venue) returns non-empty `ambiguities` and blocks 1-click apply.
2. **Offline `requestParsedDisruptions` fallback:**
   - Replace `globalThis.fetch` with `async () => { throw new Error('offline simulation'); }` (restoring in `finally`): call `requestParsedDisruptions('Close V04 and V07 at D2S1 and drop budget by 30%', defaultScenario)` -> assert `res.ok === true`, `res.provider === 'local-fallback'`, and `res.updates` has length `2`!
3. **`View full history` across all steps & `Initial placement` baseline labels:**
   - Render `<App />`, enter Demo Workspace, switch `My Plans` to `Official Demo Case` (`preset-demo`), click Step 2 (`U2`), expand `WS200` row, click `View full history` -> assert `Changes` tab opens directly on `All Steps` showing `WS200`'s Step-0 and Step-1 entries (including `V_120`), AND Step-0 entries display **`Initial placement →`** (NEVER `Cancelled →` at Step 0!).
4. **Separate `completed / scheduled / cancelled` KPI counts, `activeWorld` totals, and backdated clock default:**
   - On Default Scenario at final step (`U3`), verify `KpiStrip` displays **`16 completed`**, **`7 scheduled`**, and **`7 cancelled`** separately.
   - Click `+ Disruption` on Default Scenario -> assert `Effective Clock Slot` (`#disruption-slot`) defaults to **`D2S2`** (the latest effective update clock, NOT `D1S1`!).
5. **Modal keyboard focus trap & focus restoration:**
   - Focus `+ Disruption` button, click it -> assert `document.activeElement` moves INSIDE the `role="dialog"` element; dispatch `Tab` on the last focusable element inside the dialog -> assert focus wraps to the first focusable element inside the dialog (never escaping to `Import / Export` behind it); press `Escape` -> assert dialog closes and focus returns to `+ Disruption`!
6. **P19 `budgetExchange` volunteer count regression check:**
   - Test a 1-for-2 exchange scenario where volunteer `P` has `maxSlots: 2` and must staff BOTH restored events `r1` (in `S1`) and `r2` (in `S2`) after dropping `d` (in `S1`): assert both `r1` and `r2` are scheduled (`2` active) without double-counting `P`'s slot load during probing!

---

## Step 2 — Fix `budgetExchange.ts` 1-Line Double-Book & Build Shared Clause-Ordered NL Parser

1. **`src/engine/budgetExchange.ts`:**
   - Right before line 250 (`state.bookActive(v1.ev, v1.cand, addReason, ...)` inside `if (c2)`), call `state.unbook(v1.ev);` so `v1.cand.volunteerIds` are not double-counted in `state.volUsage.assignedSlotCount` on subsequent exchange iterations!
   - Also add two exact lower-bound guards before `allocateVolunteersForEvent` so `4x` (120-event) solves drop from ~2.2 s to `< 150 ms` with 100% identical outputs:
     - In `runCrossSlotRelocationForBudget` (right after `if (!freeVenue) continue;`): compute `const maxPossibleSavings = assign.cost.total - (minBaseStaff + Math.round(freeVenue.costPerSlot * event.durationSlots));` and `if (maxPossibleSavings <= 0 || (best !== undefined && (maxPossibleSavings < best.savings || (maxPossibleSavings === best.savings && event.priority > best.event.priority)))) continue;`.
     - In `findBestPlacement` (right after `if (candidates.length === 0) continue;`): when `cheapestFirst && best !== undefined && firstFree !== undefined`, compute `const minCandCost = minBaseStaff + Math.round(firstFree.costPerSlot * event.durationSlots);` and `if (minCandCost > best.cost.total || (minCandCost === best.cost.total && firstFree.capacity > best.venue.capacity)) continue;`.
2. **Create `src/engine/localCrisisParser.ts` (< 295 lines) & re-export from `src/engine/index.ts` and `api/_lib/localCrisisParser.ts` (< 75 lines):**
   - Keep `CrisisContextSchema`, `CrisisContext`, `sanitizeUpdateStrings`, `parseDisruptionLocally(text, context): Update[]`, and add `export interface ParseDiagnosticsResult { updates: Update[]; ambiguities: string[]; }` + `export function parseDisruptionWithDiagnostics(text: string, context: CrisisContext): ParseDiagnosticsResult`.
   - **Sentence / Clause Splitting (`splitIntoClauses(clean: string): string[]`):**
     - Linear character scan (zero nested regexes!): split on `;`, `\n`, or `.` when the `.` is NOT between two digits (`3.5`) and NOT immediately after `rs` / `mr` / `dr` / `prof` / `st` (e.g., `Rs. 5000`). Also split on case-insensitive `' then '`. Trim and drop empty clauses.
   - **Per-Clause Action Extraction (`parseClause`):**
     - Resolve `atSlotId` strictly within THIS clause: find the earliest-occurring `slotId` from `context.slotIds` matched as a word in `clauseLower` (or `null` if the clause mentions no slot ID — NEVER leak a previous sentence's slot ID into a new sentence!).
     - Collect `clauseActions: Array<{ pos: number; update: Update }>`:
       1. **Venue Closure:** If clause contains any `CLOSE_KEYWORDS` (`close`, `closed`, `closes`, `closing`, `flood`, `leak`, `outage`, `shut`, or `unavailable` when paired with a venue/room/hall):
          - Match all `vId` in `context.venueIds` (by `matchesWord`) and `context.venueNames` (substring length >= 3) appearing in this clause, ordered by appearance in the clause.
          - If `venueIds.length > 0`, record `{ pos: firstCloseOrVenuePos, update: VENUE_CLOSE }`; else if clause mentions `'venue'`/`'room'`/`'hall'`, push ambiguity `Could not match a known venue ID/name in "${clause}"`.
       2. **Speaker Cancellation:** If clause contains `SPEAKER_KEYWORDS` (`speaker`, `cancel`, `cancels`, `cancelled`, `canceled`):
          - Match `speakerId` from `context.speakerIds` or `eventId` from `context.eventIds` in this clause.
          - If found, record `{ pos: firstSpeakerKeywordPos, update: SPEAKER_CANCEL }`; else if clause mentions `'speaker'`, push ambiguity `Could not match a known speaker or event ID in "${clause}"`.
       3. **Volunteer Unavailability:** If clause contains `VOLUNTEER_KEYWORDS` (`volunteer`, `volunteers`, `staff`):
          - Match `volunteerIds` from `context.volunteerIds` in this clause.
          - If `volunteerIds.length > 0`, record `{ pos: firstVolKeywordPos, update: VOLUNTEER_UNAVAILABLE }`; else push ambiguity `Could not match a known volunteer ID in "${clause}"`.
       4. **Budget / Sponsor / Grant Instructions:**
          - Detect financial keywords in clause:
            - **Target-budget phrases (`isSetTargetBudget`):** check case-insensitive substrings `'set budget to'`, `'budget set to'`, `'budget to '`, `'drops to'`, `'drop to'`, `'dropped to'`, `'falls to'`, `'fall to'`, `'fell to'`, `'reduced to'`, `'reduce to'`, `'cut to'`, `'cuts to'`, `'increases to'`, `'increase to'`, `'rises to'`, `'rise to'`, `'revised budget is'`, `'revised budget to'`, `'new budget'`, `'budget becomes'`, `'budget is now'` (make sure `'drop budget by'` / `'drops by'` / `'cut by'` is NOT matched as target-`to`!).
            - **Grant / addition keywords (`hasGrantIntent`):** word match on `['grant', 'grants', 'bonus', 'topup', 'contribute', 'contributes', 'added', 'adds', 'add', 'increase', 'increases', 'increased', 'extra']` (when NOT `isSetTargetBudget`).
            - **Cut / withdrawal keywords (`hasCutIntent`):** word match on `['withdraw', 'withdraws', 'withdrawal', 'withdrew', 'cut', 'cuts', 'drop', 'drops', 'dropped', 'lose', 'loses', 'lost', 'reduce', 'reduces', 'reduced', 'deduct']` (when NOT `isSetTargetBudget`).
          - Extract `pctVal = extractFirstPercent(clause)` and `amountVal = extractFirstInrAmount(clause, context.slotIds)`.
          - If `hasGrantIntent && hasCutIntent`: push ambiguity `Conflicting grant and withdrawal terms in "${clause}"`.
          - Else if `isSetTargetBudget`:
            - If `amountVal !== undefined`, record `{ pos, update: BUDGET_CHANGE({ atSlotId, newBudget: amountVal }) }`; else push ambiguity `Specify an exact INR target amount for "${clause}"`.
          - Else if `hasGrantIntent`:
            - If `amountVal !== undefined`, record `{ pos, update: BUDGET_CHANGE({ atSlotId, delta: amountVal }) }`;
            - Else if `pctVal !== undefined`, record `{ pos, update: BUDGET_CHANGE({ atSlotId, percentDelta: pctVal }) }`;
            - Else push ambiguity `Specify a grant INR amount or percentage in "${clause}"`.
          - Else if `hasCutIntent` (or word `'sponsor'` with `pctVal`/`amountVal` and no grant keyword):
            - If `pctVal !== undefined`, record `{ pos, update: SPONSOR_WITHDRAW({ atSlotId, percent: pctVal }) }`;
            - Else if `amountVal !== undefined`, record `{ pos, update: SPONSOR_WITHDRAW({ atSlotId, amount: amountVal }) }`;
            - Else push ambiguity `Specify a withdrawal INR amount or percentage in "${clause}"`.
          - Else if `matchesWord(clauseLower, 'budget') && (amountVal !== undefined || pctVal !== undefined)`:
            - Push ambiguity `Clarify whether "${clause}" sets a new budget, adds a grant, or cuts funding`.
     - Sort `clauseActions` by `a.pos - b.pos` so coordinated actions inside one sentence (`"Close V04 and V07 at D2S1 and drop budget by 30%"`) preserve exact left-to-right user order!
   - `parseDisruptionLocally(text, context)` returns `parseDisruptionWithDiagnostics(text, context).updates`.
   - Keep `api/_lib/localCrisisParser.ts` re-exporting everything cleanly with `.js` relative import from `../../src/engine/localCrisisParser.js` + `BriefingInputSchema` / `buildLocalBriefing` so all API routes and `kit/judge.mjs` continue working seamlessly!

---

## Step 3 — Offline Browser Fallback, Accurate Labels & Budget/Clock Preview (`apiClient.ts`, `NlCrisisParserBox.tsx`, `AddDisruptionModal.tsx`, `buildDisruptionUpdate.ts`)

1. **`src/lib/apiClient.ts` (< 175 lines):**
   - Update `formatProviderLabel(provider: AiProviderUsed)`:
     - `'nvidia-nim'` -> `'NVIDIA NIM (Cloud AI)'`
     - `'gemini'` -> `'Gemini (Cloud AI)'`
     - `'local-fallback'` -> `'Local Rule Parser (Offline)'`
   - Extend `requestParsedDisruptions` return type with optional `ambiguities?: string[]`.
   - Compute local `diag = parseDisruptionWithDiagnostics(cleanText, context)` up front.
   - Inside `requestParsedDisruptions`:
     - Try `fetch('/api/ai/parse-disruption', ...)`:
       - If `res.ok` and `ParseResponseSchema.safeParse` succeeds:
         - If `parsed.data.provider === 'local-fallback' && diag.ambiguities.length > 0`, return `{ ok: false, provider: 'local-fallback', cached: false, updates: [], ambiguities: diag.ambiguities, error: diag.ambiguities.join(' ') }`.
         - Return `{ ok: true, provider: parsed.data.provider, cached: parsed.data.cached, updates: parsed.data.updates, ambiguities: [] }`.
     - **Offline / non-OK fallback (when `fetch` throws or `!res.ok`):**
       - If `diag.ambiguities.length > 0`, return `{ ok: false, provider: 'local-fallback', cached: false, updates: [], ambiguities: diag.ambiguities, error: diag.ambiguities.join(' ') }`.
       - Return `{ ok: true, provider: 'local-fallback', cached: false, updates: diag.updates, ambiguities: [] }`! *(Note: when `diag.updates.length > 0`, `ok` is `true` even offline so structured/rule-parsed scheduling works 100% offline!)*
2. **`src/components/modals/NlCrisisParserBox.tsx` (< 185 lines):**
   - Compute current effective budget and current effective clock slot before the new updates by walking `scenario.updates` with `createInitialWorldState` + `applyUpdateToWorldState` (takes `< 0.1 ms`!).
   - For each previewed update in `preview`, simulate the next `WorldState` via `applyUpdateToWorldState` and display:
     - Effective clock (`Effective at ${nextWorld.clockSlotId ?? 'pre-fest'}`)
     - When `upd.type === 'SPONSOR_WITHDRAW' || upd.type === 'BUDGET_CHANGE'`: **`Budget: ${formatInr(prevBudget)} → ${formatInr(nextWorld.budget)}`**!
   - When `ambiguities` / clarification error occurs, show a clear `role="alert"` clarification message instructing the user to disambiguate or use the structured form below.
3. **`src/components/modals/AddDisruptionModal.tsx` (< 290 lines) & `src/components/modals/buildDisruptionUpdate.ts` (< 145 lines):**
   - Helper `getLatestUpdateClockSlot(scenario: Scenario): Slot | undefined` finding the `Slot` with maximum `slot.index` among non-null `u.atSlotId` in `scenario.updates`.
   - In `AddDisruptionModal.tsx`:
     - Default `atSlotId` state to `getLatestUpdateClockSlot(scenario)?.id ?? scenario.slots.at(0)?.id ?? ''`! (Also sync `atSlotId` via `useEffect` if `open` becomes true and current `atSlotId` precedes `latestClockSlot`.)
     - In `<select id="disruption-slot">`, when `latestClockSlot !== undefined`, disable `<option value="">Pre-Festival (null)</option>` and any `<option>` with `slot.index < latestClockSlot.index` (appending ` (before current clock)`).
   - In `buildDisruptionUpdate.ts`:
     - If `latestClockSlot !== undefined`: if `slotOrNull === null` or `(scenario.slots.find((s) => s.id === slotOrNull)?.index ?? -1) < latestClockSlot.index`, return `{ error: `Cannot backdate disruption before current effective clock (${latestClockSlot.id}).` }`.

---

## Step 4 — Modal Focus Trap, Full Event History, Baseline Labels & Resource/Staffing Clarity

1. **Create `src/lib/useModalFocusTrap.ts` (< 85 lines) & wire into all 5 modals (`ValidationModal.tsx`, `AddDisruptionModal.tsx`, `ImportExportModal.tsx`, `CreatePlanModal.tsx`, `ApiInfoModal.tsx`):**
   - `export function useModalFocusTrap(open: boolean, onClose: () => void): RefObject<HTMLDivElement | null>`
   - When `open` transitions to `true`:
     - Save `opener = document.activeElement instanceof HTMLElement ? document.activeElement : null`.
     - Focus first focusable child inside `dialogRef.current` (querying `'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'`) or `dialogRef.current` (`tabIndex={-1}`).
     - Keydown handler on `document`:
       - `Escape`: `event.preventDefault(); onCloseRef.current();`
       - `Tab`: query focusable elements inside `dialogRef.current`. If `list.length === 0`, `event.preventDefault(); return;`. Let `first = list.at(0)!`, `last = list.at(-1)!`, `active = document.activeElement`. If `event.shiftKey`: if `active === first || !dialogRef.current?.contains(active)`, `event.preventDefault(); last.focus();`. Else (`!event.shiftKey`): if `active === last || !dialogRef.current?.contains(active)`, `event.preventDefault(); first.focus();`.
     - Cleanup when `open` becomes `false` or component unmounts: if `opener && document.body.contains(opener)`, call `opener.focus()`.
   - Replace the manual `Escape`-only `useEffect` in all 5 modals with `const dialogRef = useModalFocusTrap(open, onClose);` and put `ref={dialogRef} tabIndex={-1}` on each modal's `role="dialog"` container!
2. **Full Event History & `Initial placement` Baseline Labels (`WorkspaceView.tsx` & `AuditSidebar.tsx`):**
   - In `WorkspaceView.tsx`:
     - Add `[historyRequestNonce, setHistoryRequestNonce] = useState(0)`.
     - In `handleViewHistory(eventId)`: set `setSelectedEventId(eventId); setHistoryRequestNonce((n) => n + 1); setActiveTab('changes');`.
     - Pass `historyRequestNonce={historyRequestNonce}` and `onClearFilter={() => setSelectedEventId(null)}` to `<AuditSidebar />`.
     - Also use `activeWorld` for live resource counts in the tabs & summary bar (`activeWorld.volunteers.size`, `activeWorld.venues.size`, `activeWorld.events.size`, and `attendeeCount = scenario.totalAttendees ?? Array.from(activeWorld.events.values()).reduce((sum, ev) => sum + ev.expectedAttendance, 0)`).
   - In `AuditSidebar.tsx` (< 230 lines):
     - Add `[filterSelectedOnly, setFilterSelectedOnly] = useState(false)`.
     - When `historyRequestNonce` increments (`> 0`) and `selectedEventId !== null`: set `setScope('all')` and `setFilterSelectedOnly(true)`!
     - When `filterSelectedOnly && selectedEventId`: filter `visibleEntries` to `entry.eventId === selectedEventId`, and render a clear filter bar (`Showing full history for ${selectedEventId} (${visibleEntries.length} step entries)` + `Show all events` button that sets `setFilterSelectedOnly(false)`).
     - Fix baseline label helper `formatTransition(step: number, entry: ChangeLogEntry): string`:
       - If `entry.from === null && entry.to !== null`:
         return `${step === 0 ? 'Initial placement' : 'New event'} → ${entry.to.slotId ?? '—'} / ${entry.to.venueId ?? '—'}`;
       - If `entry.from === null && entry.to === null`:
         return `Initial check → Cancelled`;
       - Otherwise return `${formatPlacement(entry.from)} → ${formatPlacement(entry.to)}`.
3. **Separate `completed / scheduled / cancelled` Counts (`KpiStrip.tsx`) & Eligible-Idle vs Shift-Cap (`VolunteersView.tsx`):**
   - In `KpiStrip.tsx` (< 125 lines):
     - Compute `completedCount` (`status === 'completed'`), `inProgressCount` (`status === 'in_progress'`), `scheduledCount` (`status === 'scheduled'`), and `cancelledCount` (`status === 'cancelled'`).
     - Render breakdown text clearly: `${completedCount} completed · ${inProgressCount > 0 ? `${inProgressCount} running · ` : ''}${scheduledCount} scheduled · ${cancelledCount} cancelled` (never claiming scheduled upcoming events are already completed!).
     - In the Schedule Health card footer, show `${impact.eventsMoved} moved · ${impact.eventsCancelledNow} cut${impact.eventsReinstated > 0 ? ` · ${impact.eventsReinstated} reinstated` : ''}`.
   - In `VolunteersView.tsx` (< 185 lines):
     - On each per-slot card, compute `onShiftVols = volunteerStats.filter(({ vol }) => vol.availableSlotIds.includes(slot.id))` and `atCapCount = onShiftVols.filter(({ vol, assignedSlots }) => !idleIds.includes(vol.id) && vol.maxSlots !== undefined && assignedSlots >= vol.maxSlots && !snapshot.assignments.some((a) => a.status !== 'cancelled' && a.slotIds.includes(slot.id) && a.volunteerIds.includes(vol.id))).length`.
     - Display `${idleIds.length} eligible idle / ${onShiftVols.length} on-shift${atCapCount > 0 ? ` (${atCapCount} at shift cap)` : ''}`.

---

## Verification Gates (All Must Exit 0)

1. `npm.cmd run typecheck`
2. `npm.cmd run lint` (`--max-warnings 0`, `eslint-plugin-security` clean, zero `console.*`)
3. `npm.cmd test` (all 23 existing test files + new `tests/ui/nlParserHistoryAndModals.test.tsx` pass)
4. `npm.cmd run check-data`
5. `npm.cmd run build` (`sourcemap: false`, zero chunk warnings)
6. `npm.cmd audit --omit=dev` (0 vulnerabilities)
7. Check line counts: every `.ts`/`.tsx` file in `src/` and `api/` must be `< 300` lines.

## Report & Commit

1. Write `docs/reports/20-report.md` summarizing the failing-first TDD output, root-cause fixes, file line counts, and gate results.
2. Commit with message `fix(ui,parser): add clause-ordered offline NL parser, full event history, exact KPI/staffing labels, and modal focus trap` and push to `origin main`.
3. Stop after pushing.
