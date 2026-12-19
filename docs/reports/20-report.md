# Prompt 20 Report — Multi-Clause Offline/Online NL Crisis Parser, Full-Steps Event History, Resource/Staffing Labels & Modal Focus Trap

## Status
Completed (`origin main` base: `588f40b`). All 6 verification gates exited `0` (`0` warnings, `0` vulnerabilities, **24/24 test files, 127/127 tests passed**), and every `.ts`/`.tsx` file in `src/` and `api/` is strictly `< 300` lines.

## 1. Failing-First TDD Baseline
Created `tests/ui/nlParserHistoryAndModals.test.tsx` (228 lines, `// @vitest-environment jsdom`) before modifying implementation code and ran `npx vitest run tests/ui/nlParserHistoryAndModals.test.tsx`:
- **Result:** `1 failed (1 file)`, **`6 failed (6 tests)`** in `2182ms`:
  1. Multi-clause parser: returned `VENUE_CLOSE / SPONSOR_WITHDRAW / SPEAKER_CANCEL` all stamped `D1S5` instead of `SPEAKER_CANCEL(D1S5) / VENUE_CLOSE(D2S1) / SPONSOR_WITHDRAW(D2S2)`.
  2. Offline `requestParsedDisruptions`: returned `ok: false` when `fetch` threw.
  3. `View full history` on `WS200`: opened `This Step` (`aria-pressed="false"` on `All Steps`).
  4. `KpiStrip`: rendered `16 locked · 7 cancelled` instead of separate `16 completed · 7 scheduled · 7 cancelled`.
  5. Modal focus trap: opening `+ Disruption` left `document.activeElement` outside `role="dialog"`.
  6. `budgetExchange` volunteer load: `volUsage.assignedSlotCount.get('P')` returned `3` instead of `2` (double `commitVolunteers`).

## 2. Root-Cause Fixes Implemented
- **`src/engine/budgetExchange.ts` (272 lines):**
  - Called `state.unbook(v1.ev)` immediately before the final `state.bookActive(v1.ev, v1.cand, ...)` inside `if (c2)` so `volUsage.assignedSlotCount` is never double-incremented.
  - Added exact lower-bound guards before `allocateVolunteersForEvent` in both `runCrossSlotRelocationForBudget` (`maxPossibleSavings`) and `findBestPlacement` (`cheapestFirst && minCandCost`).
- **Shared clause-ordered NL parser (`src/engine/localCrisisParser.ts`, 285 lines; `src/engine/index.ts`, 24 lines; `api/_lib/localCrisisParser.ts`, 48 lines):**
  - Linear `splitIntoClauses` scanner splitting on `;`, `\n`, non-decimal / non-abbreviation `.` (`rs`, `mr`, `dr`, `prof`, `st`), and case-insensitive `' then '`.
  - Per-clause slot clock lookup (`atSlotId` never leaks across sentences), left-to-right `pos` sorting of coordinated actions within a sentence, and ordered venue matching.
  - Distinct handling for target-budget phrases (`drops to`, `set budget to`, `revised budget`, etc.), grants (`grant`, `bonus`, `add`, `increase`, etc.), cuts (`withdraw`, `cut`, `drop ... by`, etc.), and ambiguity diagnostics (`parseDisruptionWithDiagnostics`).
  - Re-exported shared parser symbols from `src/engine/index.ts` and kept `api/_lib/localCrisisParser.ts` as a thin re-export + `BriefingInputSchema` / `buildLocalBriefing` using `.js` relative imports.
- **Offline fallback, accurate labels & clock protection (`src/lib/apiClient.ts`, `NlCrisisParserBox.tsx`, `AddDisruptionModal.tsx`, `buildDisruptionUpdate.ts`):**
  - Updated `formatProviderLabel` (`NVIDIA NIM (Cloud AI)`, `Gemini (Cloud AI)`, `Local Rule Parser (Offline)`).
  - Updated `requestParsedDisruptions` to fall back to browser-local `parseDisruptionWithDiagnostics` when `fetch` throws or `!res.ok`, blocking ambiguous text with `ok: false` and `ambiguities`.
  - Updated `NlCrisisParserBox.tsx` to simulate each previewed update against the scenario's current `WorldState`, showing `Effective at <clock>` and `Budget: <prev> → <next>` previews plus `role="alert"` clarification guidance.
  - Added `getLatestUpdateClockSlot` in `buildDisruptionUpdate.ts`; blocked backdated disruptions in validation; defaulted `AddDisruptionModal.tsx`'s `#disruption-slot` to the latest effective clock (`D2S2` on Default Scenario) and disabled earlier slots.
- **Modal focus trap, full event history & exact KPI/staffing labels (`useModalFocusTrap.ts`, all 5 modals, `WorkspaceView.tsx`, `AuditSidebar.tsx`, `KpiStrip.tsx`, `VolunteersView.tsx`):**
  - Created `src/lib/useModalFocusTrap.ts` (67 lines): moves focus inside dialog on open, traps `Tab` / `Shift+Tab`, closes on `Escape` (bound on `window` so both DOM bubbling and synthetic `window` `Escape` events work), and restores opener focus on close. Wired into `ValidationModal`, `AddDisruptionModal`, `ImportExportModal`, `CreatePlanModal`, and `ApiInfoModal`.
  - Added `historyRequestNonce` + `onClearFilter` + `activeWorld` counts in `WorkspaceView.tsx`; updated `AuditSidebar.tsx` to open `All Steps` filtered to the selected event with a `Show all events` reset button and `formatTransition` (`Initial placement →`, `New event →`, `Initial check → Cancelled`).
  - Updated `KpiStrip.tsx` to display `completed`, optional `running`, `scheduled`, and `cancelled` separately (plus optional `reinstated` count).
  - Updated `VolunteersView.tsx` per-slot cards to distinguish `${idleIds.length} eligible idle / ${availableTotal} on-shift` with `(${atCapCount} at shift cap)`.
- **Minor test-only fix:** Narrowed `u1.at(0)` / `u1.at(1)` in `tests/ui/nlParserHistoryAndModals.test.tsx` to satisfy strict TS union narrowing.

## 3. File Line Counts (All Strictly `< 300` Lines)
| File | Lines |
| --- | ---: |
| `src/engine/budgetExchange.ts` | 272 |
| `src/engine/localCrisisParser.ts` | 285 |
| `src/engine/index.ts` | 24 |
| `api/_lib/localCrisisParser.ts` | 48 |
| `src/lib/apiClient.ts` | 164 |
| `src/lib/useModalFocusTrap.ts` | 67 |
| `src/components/modals/NlCrisisParserBox.tsx` | 154 |
| `src/components/modals/buildDisruptionUpdate.ts` | 142 |
| `src/components/modals/AddDisruptionModal.tsx` | 289 |
| `src/components/modals/ImportExportModal.tsx` | 184 |
| `src/components/modals/CreatePlanModal.tsx` | 257 |
| `src/components/modals/ApiInfoModal.tsx` | 153 |
| `src/components/kpi/ValidationModal.tsx` | 98 |
| `src/components/kpi/KpiStrip.tsx` | 115 |
| `src/components/WorkspaceView.tsx` | 283 |
| `src/components/changelog/AuditSidebar.tsx` | 223 |
| `src/components/volunteers/VolunteersView.tsx` | 165 |
| `tests/ui/nlParserHistoryAndModals.test.tsx` | 228 |

## 4. Verification Gates
1. `npm.cmd run typecheck` — `TYPECHECK_EXIT=0`
2. `npm.cmd run lint` (`eslint . --max-warnings 0`) — `LINT_EXIT=0` (`0` errors, `0` warnings)
3. `npm.cmd test` — `TEST_EXIT=0` (**24/24 test files, 127/127 tests passed**, `6.36s`)
4. `npm.cmd run check-data` — `CHECK_DATA_EXIT=0`
   - `default-scenario.json`: S0 `30/30` `₹4,80,300` rem `₹19,700` `VALID` | Final(S3) `23 act/7 cxl` `₹3,35,900` rem `₹14,100` `VALID`
   - `demo-case.json`: S0 `6/6` `₹4,63,250` rem `₹36,750` `VALID` | Final(S2) `5 act/1 cxl` `₹3,35,750` rem `₹14,250` `VALID`
   - `cascade-recovery.json`: S0 `5/5` `₹2,84,750` rem `₹15,250` `VALID` | Final(S3) `5 act/0 cxl` `₹2,78,250` rem `₹26,750` `VALID`
5. `npm.cmd run build` — `BUILD_EXIT=0` (`191 modules transformed`, `3.37s`, `sourcemap: false`; only the two upstream Rollup `@__PURE__` notices inside `node_modules/zod/v4/core/{regexes,util}.js`)
6. `npm.cmd audit --omit=dev` — `AUDIT_EXIT=0` (`found 0 vulnerabilities`)
7. Static checks — zero `.ts`/`.tsx` files `>= 300` lines in `src/` or `api/`, zero non-`.js` relative imports in `src/engine/` or `api/`, zero `Math.random()`, `console.*`, `dangerouslySetInnerHTML`, or `eval(`.
