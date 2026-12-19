# Prompt 19 (Track 3 of 4) — Isolated Per-Plan Storage, Recoverable Drafts, Import Preview, Delayed-Sync Concurrency & `judge.mjs` 37/37 Polish

> **Role:** Pure Code Writer. Follow every specification below literally.
> **Mandatory Rules:**
> 1. Read `PROJECT_MEMORY.md` first. Never scan `node_modules/` or `dist/`.
> 2. **Write the regression test file (`tests/lib/persistenceAndSyncRace.test.ts`) + add the 2 engine assertions in `tests/engine/locksAccountingAndRecovery.test.ts` FIRST**, confirm they fail before editing implementation files, then implement all fixes cleanly.
> 3. **ESM `.js` rule:** Every relative import inside `src/engine/**` and `api/**` MUST end with `.js`.
> 4. **File size & lint gates:** Keep every `.ts`/`.tsx` file strictly `< 300` lines, zero `any`, zero `Math.random()`, zero `console.*`, zero dynamic `obj[key]` indexing (`eslint-plugin-security` `--max-warnings 0`), and do NOT weaken or delete any existing test.

---

## Defects Being Resolved in Track 3 (+ 2 Independent Kit Verification Catches from P18)

1. **P18 Catch A — `Array.prototype.reduce(applyUpdateToWorldState, init)` 3rd-argument trap (`late-attendance` in `judge.mjs`):**
   When `applyUpdateToWorldState(prev, update, actualCompletedIds)` is passed directly to `.reduce(...)`, JavaScript passes the numeric array index (`0`, `1`) as the 3rd argument (`actualCompletedIds`), causing `actualCompletedIds?.has(...)` to throw `TypeError: actualCompletedIds.has is not a function`!
2. **P18 Catch B — `runOneForTwoExchange` $O(|A| \cdot |C|^2)$ overhead on 120-event (`4x`) stress test:**
   In `src/engine/budgetExchange.ts`, `state.cancel(dropEv)` and the inner `j` loop ran for every `(i, j)` pair even when `c1` for `r1` was `null`! Unbooking `dropEv` once per `dropEv` and pre-filtering `cancelledList` in one $O(|C|)$ pass to `viable` (`c1 !== undefined`) cuts 120-event runtime from ~7s down to `< 30ms`.
3. **Track 3 Defect 1 — One invalid edit in Plan B resets Plan A & deletes duplicates on reload (`ui-review.mjs`):**
   - `GlobalsAndSlotsEditor` committed an intermediate invalid edit (`Slot D1S1 day = 2` before `Slot D1S2 day = 1`) directly into `plans`, `WorkspaceView` showed a false `VALID ✓` badge (`0 violations`) because `ScenarioSchema` wasn't checked on live edits, and on reload `loadUserPlans` validated the entire array as one unit and overwrote `localStorage` with `buildStarterPlans()`, wiping Plan A's `₹4,72,000` budget and the duplicated 4th plan!
4. **Track 3 Defect 2 — Delayed sync response clobbers newer local edits & clears `pendingSync` (`sync-review.mjs`):**
   - When an edit (`4,30,000 -> 4,20,000`, newer `updatedAt`) or deletion tombstone happened while `syncUserPlans` was awaiting a network response, the older response overwrote `localStorage` back to `4,30,000` and reset `pendingSync = false`.
5. **Track 3 Defect 3 — Immediate import overwrite without preview or synthesized-data disclosure:**
   - Selecting a file in `ImportExportModal` immediately replaced the active plan without previewing incoming stats or synthesized-data warnings first, and offered no `Import as New Plan` option.

---

## Step 1 — Write Failing Regression Tests First

1. **Extend `tests/engine/locksAccountingAndRecovery.test.ts` (< 295 lines):**
   - In Test 3 (`late-attendance`), explicitly call **`scenario.updates.reduce(applyUpdateToWorldState, createInitialWorldState(scenario))`** directly (passing the function reference straight to `.reduce` without a wrapper lambda!) and assert `w.events.get('X')?.expectedAttendance === 200`.
   - Add a 120-event (`4x` scaled `samples/default-scenario.json`) timing assertion verifying `solveScenario(scaled4)` completes in `< 250 ms` with `final.validation.valid === true`.
2. **Create `tests/lib/persistenceAndSyncRace.test.ts` (< 270 lines, `// @vitest-environment jsdom`):**
   - **Test 1 (Per-plan storage isolation & recoverable draft across reload — `ui-review.mjs` reproduction):**
     - Render `<App />`, enter Demo Workspace, open `Edit Setup`, change `Available Budget (INR)` on Plan 0 to `'472000'`, click `Duplicate Plan` (4 plans).
     - Unmount & remount `<App />` -> verify 4 plans and `'472000'` budget.
     - Select Plan 3 (the duplicate), change `Slot D1S1 day` to `'2'` (while `Slot D1S2` is still day `1`) -> verify `Schedule Health` button text contains **`INVALID`** (NOT `VALID ✓`!) and `Slot D1S1 day` displays `'2'`.
     - Unmount & remount `<App />`, open `Edit Setup` -> verify **all 4 plans still exist** and Plan 0's `Available Budget (INR)` is still **`'472000'`** byte-for-byte! Switch to Plan 3 -> verify the recoverable draft (`day === '2'`) is preserved with a `Discard Draft` recovery button, and clicking `Discard Draft` restores Plan 3 to valid state (`VALID ✓`).
   - **Test 2 (Corrupt sibling entry in `localStorage` never wipes valid plans):**
     - Write 2 plans (`[validCustomPlan, corruptInvalidPlan]`) into `crisis-manager-plans-v1:u1`, call `loadUserPlans('u1')` -> assert `validCustomPlan` is preserved untouched (NOT replaced by 3 default presets!) and `localStorage` was not overwritten with presets.
   - **Test 3 (Delayed sync response concurrency — `sync-review.mjs` reproduction):**
     - Save `old` (`budget = 430000`, `updatedAt = '2026-12-19T00:00:00Z'`) for `userId = 'test'`.
     - Start `syncUserPlans` with a deferred mock `Promise` (`fetchImpl`).
     - While in-flight, call `saveUserPlans('test', newer)` (`budget = 420000`, `updatedAt = '2026-12-19T00:00:01Z'`) and `markPendingSync('test')` (also test queuing a `recordPlanTombstone` for another plan during flight).
     - Resolve the deferred response with `{ ok: true, plans: old, syncedAt: '2026-12-19T00:00:02Z' }`.
     - Assert `result.status === 'synced'`, `loadUserPlans('test')[0]?.scenario.budget === 420000`, `loadSyncMeta('test').pendingSync === true`, and the in-flight tombstone remains queued!
   - **Test 4 (Import preview & `Import as New Plan` before replacement):**
     - Open `Import / Export`, upload a `.csv` file (`csv-120` flat CSV) via `<input type="file">` -> assert the active plan in the background is **NOT** replaced yet, the modal displays an **Import Preview** card disclosing synthesized volunteer/metadata warnings, and clicking `Import as New Plan` adds a new plan while leaving the original plan untouched!

---

## Step 2 — Fix the 2 Engine Catches (`src/engine/worldState.ts` & `src/engine/budgetExchange.ts`)

1. **`src/engine/worldState.ts` (< 295 lines):**
   - At the start of `applyUpdateToWorldState`, normalize the 3rd argument:
     `const completedOverride = actualCompletedIds instanceof Set ? actualCompletedIds : undefined;`
     and pass `completedOverride` into `isEventCompletedAtClock`! (Also guard `actualCompletedIds instanceof Set && actualCompletedIds.has(ev.id)` inside `isEventCompletedAtClock`.)
2. **`src/engine/budgetExchange.ts` (< 250 lines):**
   - Optimize `runOneForTwoExchange`:
     - Inside `for (const { assign: dropAssign, event: dropEv } of activeList)`:
       1. Check `if (minCancelNet * 2 > maxHeadroom) continue;`
       2. Save `const dropSaved = state.save(dropEv);` and cancel `dropEv` **ONCE** before scanning `cancelledList`:
          `state.cancel(dropEv, 'OVER_BUDGET', `Cancelled priority-${dropEv.priority} event saving ${formatInr(dropAssign.cost.total - dropCancel)} to evaluate 1-for-2 exchange`);`
       3. Build `viable: Array<{ ev: FestEvent; cand: PlacementCand; cancelCost: number; net: number }> = []` in a single $O(|C|)$ loop over `cancelledList`:
          - Skip `r` if `(minNetMap.get(r.id) ?? Infinity) + minCancelNet > maxHeadroom`.
          - Compute `cancelCost = computeCancelledEventCost(r).total`.
          - Call `const cand = findBestPlacement(state, r, maxHeadroom + cancelCost, true, futureSlots, venuesByCost);`
          - If `cand`, push `{ ev: r, cand, cancelCost, net: cand.cost.total - cancelCost }`.
       4. Only if `viable.length >= 2`, run the pair loop `i = 0..viable.length - 1`, `j = i + 1..viable.length - 1`:
          - Skip if `v1.ev.priority + v2.ev.priority < dropEv.priority` or `v1.net + v2.net > maxHeadroom`.
          - Save `r1Saved = state.save(v1.ev)` and `r2Saved = state.save(v2.ev)`.
          - Book `v1.ev` with `v1.cand`; call `findBestPlacement` for `v2.ev` within `maxHeadroom - v1.net + v2.cancelCost`.
          - If `c2` found: update `dropEv`'s cancel reason to `... to fund ${v1.ev.id} and ${v2.ev.id}`, book `v2.ev` with `c2`, set `improved = true; break;`!
          - Otherwise `state.restore(v1.ev, r1Saved); state.restore(v2.ev, r2Saved);`.
       5. If `!improved`, call `state.restore(dropEv, dropSaved);`!

---

## Step 3 — Per-Plan Storage Isolation & Recoverable Drafts (`planDraftStore.ts`, `scenarioStore.ts`, `WorkspaceView.tsx`, `ScenarioEditorView.tsx`)

1. **Create `src/lib/workspace/planDraftStore.ts` (< 95 lines):**
   - Export `export interface PlanDraft { planId: string; scenario: Scenario; issues: string[]; updatedAt: string; }`
   - Key prefix: `'crisis-manager-drafts-v1:'`.
   - Validate outer map/array structure safely on `JSON.parse` (note: `draft.scenario` is intentionally NOT validated with `ScenarioSchema` because it holds an in-progress invalid draft, though validate basic object shape `{ name: z.string(), budget: z.number(), slots: z.array(z.unknown()), venues: z.array(z.unknown()), events: z.array(z.unknown()), volunteers: z.array(z.unknown()), operatingCosts: z.record(z.string(), z.unknown()), updates: z.array(z.unknown()) }` so arbitrary corrupt blobs aren't trusted).
   - Export `loadPlanDrafts(userId: string): Map<string, PlanDraft>`, `savePlanDraft(userId: string, draft: PlanDraft): void`, `clearPlanDraft(userId: string, planId: string): void`.
2. **Update `src/lib/workspace/scenarioStore.ts` (< 275 lines):**
   - Export `readStoredUserPlansRaw(userId: string): SavedPlan[] | null`:
     - If `typeof window === 'undefined'`, return `null`.
     - Read `raw = window.localStorage.getItem(storageKeyFor(userId))`. If `raw === null`, return `null`.
     - Parse JSON: if `Array.isArray(parsed)`, validate **each item individually** with `SavedPlanSchema.safeParse(item)` and collect all valid `SavedPlan`s! (If an item fails `SavedPlanSchema` but is an object `{ id: string, scenario: object }`, save it into `savePlanDraft(userId, ...)` so it is recoverable!)
     - Return the collected `SavedPlan[]` (even if empty when `raw !== null`).
   - Update `loadUserPlans(userId: string): SavedPlan[]`:
     - If `typeof window === 'undefined'`, return `buildStarterPlans()`.
     - Call `const raw = window.localStorage.getItem(storageKeyFor(userId));`
     - **ONLY when `raw === null`** (brand-new user storage): `const seeded = buildStarterPlans(); saveUserPlans(userId, seeded); return seeded;`
     - Otherwise call `const validPlans = readStoredUserPlansRaw(userId) ?? [];`
     - If `validPlans.length > 0`, return `validPlans` **WITHOUT overwriting `localStorage`**!
     - Only if `validPlans.length === 0` (every single entry in storage was unreadable), return `buildStarterPlans()` **WITHOUT calling `saveUserPlans`** so the raw storage key is never destructively wiped on a failed read!
3. **Wire drafts & schema-health guard into `src/components/WorkspaceView.tsx` (< 298 lines) & `src/components/editor/ScenarioEditorView.tsx` (< 155 lines):**
   - *(To keep `WorkspaceView.tsx` strictly `< 300` lines, extract small helpers or modal-render footer if needed!)*
   - In `WorkspaceView.tsx`:
     - Initialize `[drafts, setDrafts] = useState<Map<string, PlanDraft>>(() => loadPlanDrafts(session.userId))`.
     - `const activeDraft = drafts.get(resolvedPlanId) ?? null;`
     - `const scenario = activeDraft ? activeDraft.scenario : (activePlan ? activePlan.scenario : createMinimalCustomScenario());`
     - When computing `solveResult`: wrap `solveScenario(scenario)` in `try/catch` (falling back to `solveScenario(activePlan?.scenario ?? createMinimalCustomScenario())` if an intermediate draft has totally broken slot references), AND if `activeDraft !== null`, override `activeSnapshot` (`useMemo`) so `validation` is `{ valid: false, violations: [...activeDraft.issues.map((msg) => ({ code: 'INVALID_SLOT' as const, message: msg })), ...baseSnap.validation.violations] }`! That guarantees `Schedule Health` immediately shows **`INVALID`** (never a false `VALID ✓`!) whenever the active plan has an invalid draft!
     - In `handleChangeScenario(next: Scenario)`:
       - Run `const parsed = safeParseScenarioStrict(next);`
       - If `parsed.success`:
         - If `drafts.has(resolvedPlanId)`, call `clearPlanDraft(session.userId, resolvedPlanId)` and delete `resolvedPlanId` from `drafts` state.
         - Commit `parsed.data` via `updateActiveScenario(() => parsed.data)`.
       - If `!parsed.success`:
         - Build `issues = parsed.error.issues.map((iss) => `${iss.path.join('.') || 'scenario'}: ${iss.message}`)`.
         - Build `draft: PlanDraft = { planId: resolvedPlanId, scenario: next, issues, updatedAt: new Date().toISOString() }`.
         - Call `savePlanDraft(session.userId, draft)` and update `drafts` state (`new Map(prev).set(resolvedPlanId, draft)`) — **leaving `plans` (`crisis-manager-plans-v1`) completely untouched**!
     - Also clear any draft for `resolvedPlanId` on `handleResetPreset`, `handleLoadBlankStarter`, `handleImportScenario`, and `handleDeletePlan`.
     - Pass `draftIssues={activeDraft?.issues ?? []}` and `onDiscardDraft={() => { clearPlanDraft(session.userId, resolvedPlanId); setDrafts((prev) => { const next = new Map(prev); next.delete(resolvedPlanId); return next; }); }}` into `<ScenarioEditorView />`.
   - In `ScenarioEditorView.tsx`:
     - When `draftIssues.length > 0`, render a clear `role="alert"` banner at the top of the editor listing the validation error(s), explaining that other saved plans are unaffected and this draft is preserved locally until fixed, with a **`Discard Draft`** button!

---

## Step 4 — Delayed Sync Response Concurrency (`src/lib/workspace/syncManager.ts` & `src/lib/workspace/useCloudSync.ts`)

1. **`src/lib/workspace/syncManager.ts` (< 225 lines):**
   - Import `readStoredUserPlansRaw` from `./scenarioStore`.
   - Before `await fetchFn('/api/plans/sync', ...)`:
     - Capture `sentPlanTs = new Map<string, number>(localPlans.map((p) => [p.id, Date.parse(p.updatedAt)]))`.
     - Capture `sentTombTs = new Map<string, number>(meta.tombstones.map((t) => [t.id, Date.parse(t.deletedAt)]))`.
   - When `res.ok` and `SyncResponseSchema.safeParse` succeeds:
     - Read live local state right now: `const liveLocal = readStoredUserPlansRaw(session.userId) ?? [...localPlans];` and `const liveMeta = loadSyncMeta(session.userId);`.
     - Keep only tombstones created/updated AFTER request start:
       `const remainingTombstones = liveMeta.tombstones.filter((t) => Date.parse(t.deletedAt) > (sentTombTs.get(t.id) ?? -1));`
       `const tombMap = new Map(remainingTombstones.map((t) => [t.id, Date.parse(t.deletedAt)]));`
     - Build `serverById = new Map(parsed.data.plans.map((p) => [p.id, p]))`.
     - Build `mergedById = new Map<string, SavedPlan>()`:
       - For each `sp` of `parsed.data.plans`:
         const tTs = tombMap.get(sp.id);
         if (tTs === undefined || Date.parse(sp.updatedAt) > tTs) mergedById.set(sp.id, sp);
       - For each `lp` of `liveLocal`:
         if (tombMap.has(lp.id)) continue;
         const lpTs = Date.parse(lp.updatedAt);
         const sentTs = sentPlanTs.get(lp.id);
         const mutatedInFlight = sentTs === undefined || lpTs > sentTs;
         const existing = mergedById.get(lp.id);
         if (existing !== undefined) {
           if (lpTs > Date.parse(existing.updatedAt)) mergedById.set(lp.id, lp);
         } else if (mutatedInFlight || parsed.data.plans.length === 0) {
           mergedById.set(lp.id, lp);
         }
     - Order `mergedPlans`: preserve `liveLocal` order for surviving IDs, then append any remaining IDs from `parsed.data.plans`.
     - Determine if newer local edits or tombstones still need pushing:
       `const stillPending = remainingTombstones.length > 0 || mergedPlans.some((p) => { const sp = serverById.get(p.id); return !sp || Date.parse(p.updatedAt) > Date.parse(sp.updatedAt); });`
     - If `mergedPlans.length > 0`, call `saveUserPlans(session.userId, mergedPlans)`.
     - Call `saveSyncMeta(session.userId, { pendingSync: stillPending, tombstones: remainingTombstones, lastSyncedAt: parsed.data.syncedAt })`.
     - Return `{ status: 'synced', plans: mergedPlans.length > 0 ? mergedPlans : [...liveLocal], syncedAt: parsed.data.syncedAt }`.
2. **`src/lib/workspace/useCloudSync.ts` (< 120 lines):**
   - Inside `.then((result) => { ... })` of `triggerSync`:
     - Apply `result.plans` if `result.status === 'synced' && plansDiffer(plansRef.current, result.plans)`.
     - Check `if (loadSyncMeta(session.userId).pendingSync) scheduleSync();` so any edit or deletion made while the prior request was in-flight is automatically retried!

---

## Step 5 — Import Preview, Synthesized-Data Disclosure & `Import as New Plan` (`ImportExportModal.tsx`, `ImportTabPanel.tsx`, `WorkspaceView.tsx`)

1. **`ImportExportModal.tsx` (< 195 lines) & `ImportTabPanel.tsx` (< 235 lines):**
   - Add optional prop `onImportAsNewPlan?: (scenario: Scenario, warnings: string[]) => void` on `ImportExportModal` (wired in `WorkspaceView.tsx` to create `{ id: generateSecureId('PLAN'), scenario: imported, updatedAt: new Date().toISOString() }`, append to `plans`, select it, set `importWarnings`, and call `markLocalMutation()`).
   - Compute a live `preview` via `useMemo` whenever `pastedText` or `csvDefaults` changes (when `pastedText.trim().length > 0`, run `normalizeScenarioInput(pastedText, csvDefaults)` in `try/catch`, producing `{ scenario, warnings, error }`).
   - **On file upload (`handleFileChange`):** Read `const text = await file.text(); setPastedText(text); setErrorMsg(null);` — **do NOT auto-replace the active plan on file select!** Instead, let the live **Import Preview** card display immediately so the user sees the parsed scenario name, budget, counts (`slots`, `venues`, `events`, `volunteers`, `updates`), target active plan name, and **all normalization / synthesized-data disclosure warnings BEFORE applying**!
   - Keep button **`Load Pasted JSON / CSV`** (replaces active plan and closes modal — keeping existing `tests/ui/scenarioEditorAndCsv.test.tsx` Test 4 100% green!) AND render **`Import as New Plan`** right beside it when `preview.scenario` is valid!

---

## Verification Gates (All Must Exit 0)

1. `npm.cmd run typecheck`
2. `npm.cmd run lint` (`--max-warnings 0`, `eslint-plugin-security` clean, zero `console.*`)
3. `npm.cmd test` (all 22 existing test files + new `tests/lib/persistenceAndSyncRace.test.ts` pass)
4. `npm.cmd run check-data`
5. `npm.cmd run build` (`sourcemap: false`, zero chunk warnings)
6. `npm.cmd audit --omit=dev` (0 vulnerabilities)
7. Check line counts: every `.ts`/`.tsx` file in `src/` and `api/` must be `< 300` lines.

## Report & Commit

1. Write `docs/reports/19-report.md` summarizing the failing-first TDD output, root-cause fixes, file line counts, and gate results.
2. Commit with message `fix(workspace): isolate per-plan drafts, prevent delayed-sync clobber, preview imports, and optimize 1-for-2 exchange` and push to `origin main`.
3. Stop after pushing.
