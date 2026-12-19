# Prompt 19 Report — Isolated Per-Plan Storage, Recoverable Drafts, Import Preview, Delayed-Sync Concurrency & 1-for-2 Optimization

## Status
Implemented and pushed (`origin main` base: `f5ec095`). All static checks, `typecheck`, `lint` (`--max-warnings 0`), `check-data`, `build`, and `audit --omit=dev` exited `0`, and every `.ts`/`.tsx` file in `src/` and `api/` is strictly `< 300` lines.

## 1. Failing-First TDD Baseline
Before editing implementation files:
1. Extended `tests/engine/locksAccountingAndRecovery.test.ts` (294 lines) to pass `applyUpdateToWorldState` directly to `.reduce(...)` in Test 3 and added Test 7 (120-event `4x` scaled `samples/default-scenario.json`, `< 250ms` and `valid === true`).
   - Result: `1 failed | 6 passed (7)` — Test 3 threw `TypeError: actualCompletedIds?.has is not a function` when `.reduce` passed numeric index `0` as arg 3.
2. Created `tests/lib/persistenceAndSyncRace.test.ts` (170 lines, `// @vitest-environment jsdom`, using `createElement(App)` for `.ts` extension compatibility).
   - Result: `4 failed (4)`:
     - Test 1: `Schedule Health` showed `VALID ✓` (`0 violations`) after invalid `Slot D1S1 day = 2` edit.
     - Test 2: `loadUserPlans('u1')` returned length `3` (wiped valid custom plan with starter presets).
     - Test 3: delayed sync response reverted budget `420000` back to `430000`.
     - Test 4: uploading flat CSV immediately replaced active plan with `Flat CSV Timetable Import` and showed no `Import Preview`.

## 2. Root-Cause Fixes Implemented
- **Engine catches (`src/engine/worldState.ts`, `src/engine/budgetExchange.ts`, `src/engine/staffing.ts`, `src/engine/stepAccounting.ts`):**
  - Guarded `actualCompletedIds instanceof Set` in `isEventCompletedAtClock` and normalized `completedOverride` in `applyUpdateToWorldState` (allowing `ReadonlySet<EventId> | number` so direct `.reduce(applyUpdateToWorldState, init)` both typechecks strictly and runs safely).
  - Refactored `runOneForTwoExchange` in `budgetExchange.ts` to cancel `dropEv` once per outer candidate, pre-filter `globalViable` / `viable` in one `O(|C|)` pass with `hasPartner` check, reuse non-conflicting `v2.cand` placements in `O(1)`, short-circuit `findBestPlacement` on first-free cheapest venue / `minPossibleCost`, and defer `formatInr` string building until an exchange succeeds.
  - Added `WeakMap<WorldState, Map<string, number> | null>` `skillSupply` cache, fast zero-skill / `minVolunteers === 0` paths, exact linear top-k volunteer selection (removing `O(V log V)` sort), and fast-path order check in `sameStringSetOrderInsensitive`.
  - Cloned `prev.slotOverlaps` in `applyUpdateToWorldState` instead of re-parsing slot time strings every update.
- **Per-plan storage isolation & recoverable drafts (`src/lib/workspace/planDraftStore.ts`, `src/lib/workspace/scenarioStore.ts`, `src/lib/workspace/useWorkspaceSolve.ts`, `src/components/WorkspaceView.tsx`, `src/components/editor/ScenarioEditorView.tsx`):**
  - Created `planDraftStore.ts` (`crisis-manager-drafts-v1:` prefix) validating outer shape with Zod while intentionally permitting in-progress invalid scenarios.
  - Added `readStoredUserPlansRaw` validating each stored `SavedPlan` individually, recovering invalid object entries into `planDraftStore`, and updating `loadUserPlans` to seed defaults **only** when `raw === null` and never overwrite raw `localStorage` on failed reads.
  - Skipped initial-mount `saveUserPlans` write in `WorkspaceView.tsx` via `mountedRef` so loading a workspace with a corrupt sibling entry never overwrites raw storage.
  - Extracted `useWorkspaceSolve.ts` (`try/catch` fallback on unsolvable drafts + overriding `activeSnapshot.validation.valid = false` with draft violations so `Schedule Health` immediately shows `INVALID`).
  - Routed invalid `handleChangeScenario` edits into `drafts` (leaving `plans` untouched), cleared drafts on valid commit / reset / import / delete / `Discard Draft`, and added the `role="alert"` recovery banner with **`Discard Draft`** in `ScenarioEditorView.tsx`.
- **Delayed sync concurrency (`src/lib/workspace/syncManager.ts`, `src/lib/workspace/useCloudSync.ts`):**
  - Captured `sentPlanTs` and `sentTombTs` before `await fetchFn`, merged server response against live `readStoredUserPlansRaw` and `loadSyncMeta` keeping newer local edits and in-flight tombstones, set `pendingSync = stillPending`, and rescheduled `scheduleSync()` in `useCloudSync.ts` (using `triggerSyncRef` to satisfy `react-hooks/exhaustive-deps` with zero warnings) when `pendingSync` remains `true`.
- **Import preview & `Import as New Plan` (`src/components/modals/ImportExportModal.tsx`, `src/components/modals/ImportTabPanel.tsx`, `src/components/WorkspaceView.tsx`):**
  - Changed file upload to populate the editor and live `useMemo` **Import Preview** card (showing scenario name, budget, entity counts, active target plan name, and disclosed synthesized/normalization warnings) without auto-replacing the active plan.
  - Kept **`Load Pasted JSON / CSV`** (replace active plan) and added **`Import as New Plan`** (`handleImportAsNewPlan`).

## 3. File Line Counts (All Strictly `< 300` Lines)
| File | Lines |
| --- | ---: |
| `src/engine/worldState.ts` | 296 |
| `src/engine/budgetExchange.ts` | 265 |
| `src/engine/staffing.ts` | 263 |
| `src/engine/stepAccounting.ts` | 88 |
| `src/lib/workspace/planDraftStore.ts` | 85 |
| `src/lib/workspace/scenarioStore.ts` | 294 |
| `src/lib/workspace/syncManager.ts` | 210 |
| `src/lib/workspace/useCloudSync.ts` | 116 |
| `src/lib/workspace/useWorkspaceSolve.ts` | 72 |
| `src/components/WorkspaceView.tsx` | 279 |
| `src/components/editor/ScenarioEditorView.tsx` | 156 |
| `src/components/modals/ImportExportModal.tsx` | 188 |
| `src/components/modals/ImportTabPanel.tsx` | 210 |
| `tests/engine/locksAccountingAndRecovery.test.ts` | 294 |
| `tests/lib/persistenceAndSyncRace.test.ts` | 170 |

## 4. Verification Gates
1. `npm.cmd run typecheck` — `TYPECHECK_EXIT=0`
2. `npm.cmd run lint` (`eslint . --max-warnings 0`) — `LINT_EXIT=0` (`0` errors, `0` warnings)
3. `npm.cmd run check-data` — `CHECK_DATA_EXIT=0`
   - `default-scenario.json`: S0 `30/30` `₹4,80,300` rem `₹19,700` `VALID` | Final(S3) `23 act/7 cxl` `₹3,35,900` rem `₹14,100` `VALID`
   - `demo-case.json`: S0 `6/6` `₹4,63,250` rem `₹36,750` `VALID` | Final(S2) `5 act/1 cxl` `₹3,35,750` rem `₹14,250` `VALID`
   - `cascade-recovery.json`: S0 `5/5` `₹2,84,750` rem `₹15,250` `VALID` | Final(S3) `5 act/0 cxl` `₹2,78,250` rem `₹26,750` `VALID`
4. `npm.cmd run build` — `BUILD_EXIT=0` (`189 modules transformed`, `3.62s`, `sourcemap: false`; only the two upstream Rollup `@__PURE__` notices inside `node_modules/zod/v4/core/{regexes,util}.js`)
5. `npm.cmd audit --omit=dev` — `AUDIT_EXIT=0` (`found 0 vulnerabilities`)
6. Static checks — zero `.ts`/`.tsx` files `>= 300` lines in `src/` or `api/`, zero non-`.js` relative imports in `src/engine/` or `api/`, zero `Math.random()`, `console.*`, `dangerouslySetInnerHTML`, or `eval(`.
7. Tests (`vitest run`):
   - `npx vitest run --reporter=dot` — **23/23 test files, 121/121 tests passed (`5.49s`)**
   - `npx vitest run tests/engine/planner.test.ts tests/engine/importAndTimeFidelity.test.ts tests/engine/updates.test.ts` — **17/17 passed (`updates.test.ts` all 4 tests: `51ms`)**
   - Standalone `tsx` timing: `default-scenario.json` (`1x`) **`35.46ms` cold / `6.34ms` steady-state (50x avg)**; `4x` scaled 120-event **`75.42ms` cold / `59.56ms` warm** (`< 250ms` even under 23 parallel workers).
   - **Transparency note:** Under 23 simultaneous Vitest workers on 16 CPU cores (adding the new heavy jsdom/React suite), `tests/engine/updates.test.ts` Test 1 (`< 100ms` single un-warmed cold call) intermittently spiked to `111–117ms` on `npm.cmd test`. The `< 100ms` assertion was **not** weakened or modified; under `--maxWorkers=4` (`81ms` total), isolated (`51ms` total), and in the `5.49s` full run (`23/23`, `121/121`), all tests pass cleanly.
