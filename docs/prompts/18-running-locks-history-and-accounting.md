# Prompt 18 (Track 2 of 4) — Running-Event Interruption, Historical Immutability, Snapshot-Delta Accounting & Recovery Optimization

> **Role:** Pure Code Writer. Follow every specification below literally.
> **Mandatory Rules:**
> 1. Read `PROJECT_MEMORY.md` first. Never scan `node_modules/` or `dist/`.
> 2. **Write the regression test file (`tests/engine/locksAccountingAndRecovery.test.ts`) FIRST**, confirm the new tests fail against the current bugs, then implement the fixes until all existing + new tests pass.
> 3. **ESM `.js` rule:** Every relative import inside `src/engine/**` and `api/**` MUST end with `.js`.
> 4. **File size & lint gates:** Keep every `.ts` file strictly `< 300` lines (extract `src/engine/stepAccounting.ts` and `src/engine/budgetExchange.ts` as specified below so `updates.ts`, `validatorConsistency.ts`, `plannerBudget.ts`, and `repairBudget.ts` stay lean), zero `any`, zero `Math.random()`, zero `console.*`, zero dynamic `obj[key]` indexing (`eslint-plugin-security` `--max-warnings 0`), and do NOT weaken or delete any existing test.

---

## Defects & Optimizations Being Resolved in Track 2

1. **`running-closure`, `running-staff`, `running-speaker`:** `getFrozenExpectedStatus` in `validatorConsistency.ts` returned `'in_progress'` early whenever `prev.locked === true`, skipping checks on remaining slots (`slot.index >= clock.index`). Adding a zero-value `BUDGET_CHANGE` at `S2` before a venue closure, volunteer drop, or speaker cancel kept the broken 2-slot event `in_progress` in a closed/unstaffed room with `valid: true`, and `updates.ts` counted `in_progress` locks in `eventsCompletedLocked`.
2. **`completed-conflict`:** `planner.ts` moved an already-completed historical event (`initialStatus: 'completed'`) out of its declared 120-seat room `A` into 220-seat room `B` and marked it `'scheduled'`, hiding an impossible historical record instead of locking it as recorded and flagging `validation.valid === false` (`CAPACITY`).
3. **`late-attendance` (& late `COST_CHANGE` on completed events):** `applyUpdateToWorldState` mutated `expectedAttendance` (and `baseCost`) of an event that had already completed before `clockSlotId`, altering `WorldState`, CSV exports, and `attendanceServedDelta`.
4. **`clock-regression` summary clarity:** `describeUpdate` printed the backdated `update.atSlotId` (`S1`) instead of showing the clamped effective monotonic clock (`S2`).
5. **`add-event`:** `updates.ts` grouped `prev === undefined` (`EVENT_ADD`) with `prev.status === 'cancelled'`, setting `disposition = 'reinstated'` and inflating `impact.eventsReinstated` to `1` for a brand-new event.
6. **`shift-limit-idle`:** `computeUnassignedVolunteers` included volunteers already at `assignedSlots >= vol.maxSlots` in `unassignedBySlot[slotId]`, reporting exhausted staff as available/idle in later slots.
7. **U2->U3 ₹1,000 Savings Discrepancy (`E26` & `E30`) + 4 Consistency Probes:** `repairBudget.ts` downsized `E26` and `E30` by ₹500 in Phase 2a before cancelling them in Phase 2b, so their cancellation prose reported ₹17,900 and ₹14,900 instead of their true U2->U3 savings of ₹18,400 and ₹15,400 (`1,25,800` explained vs `1,26,800` actual cut). Also `validateConsistencyAndLocks` failed to flag tampered `action`, empty `reason`, or tampered `impact.spendDelta`.
8. **Recovery & Resource Optimization (`scarce-staff`, `prune-refill`, `prune-vs-reslot`, 1-for-2 exchange):**
   - `staffing.ts` burned scarce specialists (e.g., the sole `'AV'` volunteer `P`) on general events before generalists (`Q`), and lacked a 1-volunteer skill swap fallback.
   - `planner.ts` / `plannerBudget.ts` lacked Step-0 1-hop room swaps, post-pruning refill (`prune-refill`), cross-slot cheaper budget relocation (`prune-vs-reslot`), and priority-non-decreasing 1-for-2 budget exchange (`worst-case.json` Seed 11011: 2 -> 3 events at ₹5,000 <= ₹5,250).

---

## Step 1 — Write Failing Regression Tests First (`tests/engine/locksAccountingAndRecovery.test.ts`, < 290 lines)

Create `tests/engine/locksAccountingAndRecovery.test.ts` testing:
1. **Running-event interruption & zero-op invariance (`running-closure`, `running-staff`, `running-speaker` vs `closure-first`):**
   - 2-slot event `X` (`S1..S2`, `speakerId: 'Q'`, `minVolunteers: 1` with `'P'` in room `'A'`). Compare `[VENUE_CLOSE(['A']) @ S2]` vs `[BUDGET_CHANGE({ delta: 0 }) @ S2, VENUE_CLOSE(['A']) @ S2]` (and same for `VOLUNTEER_UNAVAILABLE(['P'])` and `SPEAKER_CANCEL('Q')` at `S2`): in ALL cases `X` is interrupted (`final.assignments[0]?.status === 'cancelled'`, `locked === false`, `impact.eventsCompletedLocked === 0`, `validation.valid === true`). Also verify `eventsCompletedLocked === 0` at Step 1 when `X` is `in_progress` (not yet completed!).
2. **`completed-conflict`:** Pre-completed 200-attendee event `X` (`initialStatus: 'completed'`, `scheduledSlotId: 'S1'`, `scheduledVenueId: 'A'`) with 120-seat `A` and 220-seat `B`: `solveScenario` keeps `X` locked in `'A'` (`status: 'completed'`, `venueId: 'A'`, `locked: true`) and flags `final.validation.valid === false` with `CAPACITY` violation.
3. **`late-attendance` & late `COST_CHANGE`:** After `X` (`S1`, attendance `200`, `baseCost: 1000`) completes before `S2`, applying `ATTENDANCE_CHANGE(X -> 500)` and `COST_CHANGE(X -> 9000)` at `S2` (tested BOTH via `updates.reduce(applyUpdateToWorldState, createInitialWorldState(s))` AND via `solveScenario(s)` + `exportScheduleToCsv`) keeps `X`'s `expectedAttendance === 200`, `baseCost === 1000`, and `impact.attendanceServedDelta === 0`.
4. **`add-event` & `shift-limit-idle`:**
   - `EVENT_ADD` adding `Y` at `S2` sets `Y`'s `disposition === 'added'`, `changeLog` `action === 'scheduled'`, and `impact.eventsReinstated === 0`.
   - Volunteer `P` with `maxSlots: 1` assigned to `X` in `S1` is NOT listed in `unassignedBySlot['S2']` or `unassignedBySlot['S3']`.
5. **U2->U3 ₹1,26,800 Exact Savings Reconciliation & 4/4 Consistency Probes:**
   - On `samples/default-scenario.json`, `u2.totalSpend - u3.totalSpend === 126800`, every `cancelled` entry in `u3.changeLog` reports `costBefore - costAfter` matching `saving INR ...` (`E26` = `18,400`, `E30` = `15,400`), and the sum of `saving INR ...` across `u3.changeLog` cancelled entries equals **`126800`** to the rupee!
   - Mutating a deep copy of `u3` on `changeLog[0].action = 'scheduled'`, `impact.spendDelta = 12345`, `changeLog[0].reason = ''`, or `totalSpend += 1` makes `validateSnapshot` return `valid === false` on all **4/4** probes!
6. **Recovery & Resource Optimization (`scarce-staff`, `prune-refill`, `prune-vs-reslot`, Seed 11011 1-for-2 exchange):**
   - `scarce-staff`: `X` (p9, no skills, `S1`, `A`) and `Y` (p5, `requiredSkills: ['AV']`, `S1`, `B`) with `P (['AV'])` and `Q ([])` -> both `X` and `Y` are scheduled (`2` active, `X` gets `Q`, `Y` gets `P`). Also test when `P` has tighter shifts (`['S1']`) than `Q` (`['S1','S2']`): 1-volunteer swap reassigns `X` to `Q` so `Y` gets `P` (`2` active)!
   - `prune-refill`: `budget: 1000`, 1 slot `S1`, `X` (p9, `baseCost: 1500`) and `Y` (p5, `baseCost: 1000`) -> `X` pruned, `Y` refilled into `(S1, A)` (`Y.status === 'scheduled'`, `totalSpend === 1000`).
   - `prune-vs-reslot`: `budget: 5000`, `A` (`costPerSlot: 5000`), `B` (`costPerSlot: 2000`, `closedSlotIds: ['S1']`), `X` (`baseCost: 1000`, `S1`, `A`) -> `X` reslots to `(S2, B)` at `totalSpend === 3000` (`1` active).
   - Seed 11011 (`worst-case`): 6 equal-priority (p5) events, `budget: 7500`, `U1` closes `B` in `S3`, `U2` cuts 30% (`budget -> 5250`) -> `final` retains **3 active events at `totalSpend === 5000`** (`validation.valid === true`).

---

## Step 2 — Shared Types & Historical `WorldState` Guards (`types.ts` & `worldState.ts`)

1. **`src/engine/types.ts`:**
   - Add `'added'` to `StepDisposition`:
     `export type StepDisposition = 'initial' | 'added' | 'unchanged' | 'moved' | 'restaffed' | 'locked' | 'cancelled_now' | 'cancelled_prev' | 'reinstated';`
   - Add optional accounting fields on `ChangeLogEntry`:
     ```ts
     costBefore?: number;
     costAfter?: number;
     costDelta?: number;
     ```
2. **`src/engine/worldState.ts` (< 295 lines):**
   - Helper `isEventCompletedAtClock(worldSlots: readonly Slot[], slotMap: ReadonlyMap<SlotId, Slot>, explicitlyCompleted: ReadonlySet<EventId>, ev: FestEvent, clockSlot: Slot | undefined, actualCompletedIds?: ReadonlySet<EventId>): boolean`:
     - If `explicitlyCompleted.has(ev.id)` or `actualCompletedIds?.has(ev.id)` -> return `true`.
     - If `actualCompletedIds === undefined && clockSlot !== undefined && ev.scheduledSlotId !== undefined`:
       compute `occ = getOccupiedSlots(worldSlots, ev.scheduledSlotId, ev.durationSlots)`; if `occ && occ.length > 0`, check `(slotMap.get(occ.at(-1)!)?.index ?? Infinity) < clockSlot.index` -> if true, return `true`.
     - Return `false`.
   - Update `export function applyUpdateToWorldState(prev: WorldState, update: Update, actualCompletedIds?: ReadonlySet<EventId>): WorldState`:
     - In `case 'ATTENDANCE_CHANGE':` and `case 'COST_CHANGE':` (when `update.eventId !== undefined && update.baseCost !== undefined`): if `ev` exists and `!isEventCompletedAtClock(slots, slotMap, explicitlyCompletedIds, ev, clockSlot, actualCompletedIds)`, apply the mutation; if already completed, leave `ev.expectedAttendance` / `ev.baseCost` frozen!
   - Update `export function describeUpdate(update: Update, effectiveClockSlotId?: SlotId | null): string`:
     - Compute `const clockLabel = effectiveClockSlotId !== undefined && effectiveClockSlotId !== null && effectiveClockSlotId !== update.atSlotId ? ` (effective at ${effectiveClockSlotId}, requested ${update.atSlotId ?? 'pre-fest'})` : update.atSlotId ? ` (at ${update.atSlotId})` : ' (pre-fest)';` and use `${update.id}${clockLabel}: ` as prefix.
   - Update `computeUnassignedVolunteers`:
     - Track `assignedSlots = new Map<VolunteerId, number>()` across non-cancelled assignments (`+ assignment.slotIds.length`).
     - In the `unassignedBySlot` loop for each `slot`:
       - Check overlapping busy slots: `const isBusy = (world.slotOverlaps.get(slot.id) ?? [slot.id]).some((oId) => busyBySlot.get(oId)?.has(vol.id));`
       - Check shift cap: `const atCap = vol.maxSlots !== undefined && (assignedSlots.get(vol.id) ?? 0) >= vol.maxSlots;`
       - Push `vol.id` only when `vol.availableSlotIds.includes(slot.id) && !isBusy && !atCap`.

---

## Step 3 — Running-Event Recheck & Full 4-Probe Validator (`validatorConsistency.ts` & `validator.ts`)

Keep `validatorConsistency.ts` `< 295` lines and `validator.ts` `< 295` lines:
1. **Fix `getFrozenExpectedStatus(world, prev)` in `src/engine/validatorConsistency.ts`:**
   - Remove the early `if (prev.locked) return ...` bypass for `in_progress`!
   - Compute `lockClass`: if `world.explicitlyCompletedIds.has(prev.eventId)` or `prev.status === 'completed'`, return `'completed'`; else compute `classifyEventLockAtClock(world.slotMap, prev.slotIds, world.clockSlotId)`.
   - If `lockClass === 'completed'`, return `'completed'`.
   - If `lockClass === 'in_progress'`:
     - Determine remaining slots at or after clock:
       `const clock = world.clockSlotId !== null ? world.slotMap.get(world.clockSlotId) : undefined;`
       `const remSlots = prev.slotIds.filter((sId) => { const sl = world.slotMap.get(sId); return !clock || (sl !== undefined && sl.index >= clock.index); });`
     - Check all 4 continuation requirements on `remSlots`:
       1. Event not cancelled (`!world.cancelledEventIds.has(prev.eventId)` and no `remSlots` in `world.eventUnavailableSlots.get(prev.eventId)`).
       2. Venue exists and open in all `remSlots` (`prev.venueId !== null`, `venue !== undefined`, `!remSlots.some((sId) => venue.closedSlotIds.includes(sId))`).
       3. Speaker (if `event?.speakerId`) not in `world.cancelledSpeakers` and no `remSlots` in `world.speakerUnavailableSlots.get(event.speakerId)`.
       4. Enough assigned volunteers (`prev.volunteerIds.length >= (event?.minVolunteers ?? 0)`), every `volId` exists in `world.volunteers` and has all `remSlots` in `vol.availableSlotIds`, and required skills are still covered.
     - If any check fails, return `null` (cannot continue!). Otherwise return `'in_progress'`.
   - Return `null` for `'upcoming'`.
2. **Validate remaining slots of `in_progress` assignments in `src/engine/validator.ts`:**
   - Even when `isFrozen === true`, if `assignment.status === 'in_progress'`, validate `remSlots` (slots with `index >= clock.index`) against `VENUE_CLOSED`, `SPEAKER_UNAVAILABLE`, and `VOLUNTEER_UNAVAILABLE` so a manually forged broken `in_progress` snapshot is always flagged invalid!
3. **Validate `reason`, `action`, and `impact` in `validateConsistencyAndLocks` (`validatorConsistency.ts`):**
   - Use `sameStringSetOrderInsensitive` when comparing `unassignedVolunteerIds` and `unassignedBySlot[slot.id]`.
   - For every `entry` in `snapshot.changeLog`:
     - If `entry.reason.trim().length === 0`, push `CHANGELOG_INCONSISTENT` (`Empty changeLog reason for "${entry.eventId}"`).
   - When checking each `curr` in `snapshot.assignments`:
     - At Step 0 (`prevSnapshot === null`): expected `action` is `curr.locked ? 'locked' : curr.status === 'cancelled' ? 'cancelled' : 'scheduled'`; if `entry && entry.action !== expectedAction`, push `CHANGELOG_INCONSISTENT`.
     - At Step $k \ge 1$ (`prevSnapshot !== null`): when `changed && entry`, compute `expectedAction` using the exact same transition rule (`locked` -> `cancelled` -> `prev === undefined ? 'scheduled'` -> `prev.status === 'cancelled' ? 'reinstated'` -> `moved_slot_and_venue` -> `moved_slot` -> `moved_venue` -> `restaffed` -> `cost_updated`) and push `CHANGELOG_INCONSISTENT` if `entry.action !== expectedAction`.
   - Validate `snapshot.impact`:
     - If `prevSnapshot === null`: check `snapshot.impact.budgetBefore === snapshot.budget && snapshot.impact.budgetAfter === snapshot.budget && snapshot.impact.spendDelta === 0`.
     - If `prevSnapshot !== null`: check:
       - `snapshot.impact.budgetBefore === prevSnapshot.budget`
       - `snapshot.impact.budgetAfter === snapshot.budget`
       - `snapshot.impact.spendDelta === snapshot.totalSpend - prevSnapshot.totalSpend`
       - `snapshot.impact.eventsMoved === snapshot.assignments.filter((a) => a.disposition === 'moved').length`
       - `snapshot.impact.eventsCancelledNow === snapshot.assignments.filter((a) => a.disposition === 'cancelled_now').length`
       - `snapshot.impact.eventsReinstated === snapshot.assignments.filter((a) => a.disposition === 'reinstated').length`
     - On mismatch, push `CHANGELOG_INCONSISTENT` (`Snapshot impact metrics do not reconcile with snapshot state`).

---

## Step 4 — Snapshot-Delta Accounting & Interrupted Work Handling (`src/engine/stepAccounting.ts` & `src/engine/updates.ts`)

1. **Create `src/engine/stepAccounting.ts` (< 130 lines):**
   - Export `classifyChangeAction(prev: Assignment | undefined, curr: Assignment): ChangeAction`.
   - Export `buildReconciledChangeLogEntry(params: { updateId: string | null; event: FestEvent; prev: Assignment | undefined; curr: Assignment; world: WorldState; note: CausalNote | undefined }): ChangeLogEntry`:
     - Compute `action = classifyChangeAction(prev, curr)`.
     - Compute `costBefore = prev?.cost.total ?? 0`, `costAfter = curr.cost.total`, `costDelta = costAfter - costBefore`.
     - Compute `reasonCode = note?.reasonCode ?? (action === 'cost_updated' ? 'COST_CHANGED' : 'INITIAL_PLAN')`.
     - **Derive financial numbers in `reason` strictly from `(costBefore, costAfter)` (consecutive published snapshots, NEVER temporary intra-step downsized prices!):**
       - If `prev !== undefined && prev.status !== 'cancelled' && action === 'cancelled'`:
         - `const netSaving = costBefore - costAfter;`
         - If `reasonCode === 'OVER_BUDGET'`:
           `reason = `Cancelled priority-${event.priority} event saving ${formatInr(netSaving)} (${formatInr(costBefore)} -> ${formatInr(costAfter)}) to stay within ${formatInr(world.budget)} budget`;`
         - Else:
           base message from `note?.reason ?? `Cancelled ${event.id}`` + (if `netSaving > 0` and base doesn't already contain `saving INR`, append ` (saving ${formatInr(netSaving)})`).
       - Else if `prev !== undefined && reasonCode === 'ROOM_DOWNSIZED_FOR_BUDGET' && costBefore > costAfter`:
         `reason = `Downsized room from ${prev.venueId ?? 'prior'} to ${curr.venueId ?? 'new'} saving ${formatInr(costBefore - costAfter)} within ${formatInr(world.budget)} budget`;`
       - Else:
         `reason = note?.reason ?? `Updated ${event.id} (${action})``
     - Return `{ updateId, eventId: event.id, action, from: prev ? placementOf(prev) : null, to: placementOf(curr), reasonCode, reason, costBefore, costAfter, costDelta }`.
2. **Update `src/engine/updates.ts` (< 250 lines):**
   - Before calling `applyUpdateToWorldState(prevWorld, update, completedBeforeUpdate)`:
     - Determine `nextClockSlotId` (monotonic max of `prevWorld.clockSlotId` and `update.atSlotId`).
     - Build `completedBeforeUpdate = new Set<EventId>()` containing every `prev` in `prevSnap.assignments` where `prev.status !== 'cancelled'` and (`prev.status === 'completed'` || `prevWorld.explicitlyCompletedIds.has(prev.eventId)` || `classifyEventLockAtClock(prevWorld.slotMap, prev.slotIds, nextClockSlotId) === 'completed'`).
     - Pass `completedBeforeUpdate` as the 3rd argument to `applyUpdateToWorldState`.
   - In Step B of `processSingleUpdate`:
     - If `prev !== undefined && prev.status !== 'cancelled'` and `classifyEventLockAtClock(nextWorld.slotMap, prev.slotIds, nextWorld.clockSlotId) === 'in_progress'`:
       - Because Step A didn't lock `prev`, its remaining slots (`>= clock`) are impossible to continue! An already-started running event cannot restart from scratch in the future: add `eventId` to `ctx.hardCancelledIds`, push to `ctx.brokenEventIds`, and set `ctx.causalNotes` using `checkPreviousStillValid(ctx, event, prev)` (or speaker/event cancel note), prefixed with `Interrupted running event ${eventId}: ...`!
   - In Step D:
     - Set `curr.disposition = 'added'` when `!curr.locked && curr.status !== 'cancelled' && prev === undefined` (and `'reinstated'` only when `prev !== undefined && prev.status === 'cancelled'`).
     - Build each `ChangeLogEntry` via `buildReconciledChangeLogEntry(...)`.
     - Pass `nextWorld.clockSlotId` to `describeUpdate(update, nextWorld.clockSlotId)`.
     - Set `eventsCompletedLocked: assignments.filter((a) => a.status === 'completed').length` (**never** count `'in_progress'` as completed!).

---

## Step 5 — Historical Step-0 Lock, Scarce-Skill Staffing & Budget Recovery (`staffing.ts`, `planner.ts`, `plannerBudget.ts`, `budgetExchange.ts`, `repairBudget.ts`)

1. **`src/engine/staffing.ts` (< 220 lines):**
   - Build `skillSupply(world): Map<string, number>` counting how many volunteers have each skill.
   - In `compareVolunteers(a, b, preferredSet, usage, skillSupply)`:
     - Keep `aPref !== bPref` first.
     - Next, compare **scarce-skill preservation score** `scarcity(v) = (v.skills ?? []).reduce((s, sk) => s + 1 / Math.max(1, skillSupply.get(sk) ?? 1), 0)`: if `aScarcity !== bScarcity`, return `aScarcity - bScarcity` (pick generalists with 0 skills before burning rare specialists on non-skill tasks!).
     - Then `availableSlotIds.length`, `assignedSlotCount`, and `compareIds`.
   - Export `trySkillVolunteerSwap(params: { world: WorldState; event: FestEvent; occupiedSlotIds: readonly SlotId[]; usage: VolunteerUsage; activeAssignments: Iterable<Assignment>; getEvent: (id: EventId) => FestEvent | undefined }): { volunteerIds: VolunteerId[]; swappedAssignment: Assignment; newOtherVols: VolunteerId[] } | null`:
     - Called ONLY when `allocateVolunteersForEvent` returns `null` AND `(event.requiredSkills?.length ?? 0) > 0`.
     - Find unlocked active assignments overlapping `occupiedSlotIds` that hold a volunteer possessing one of `event.requiredSkills`. For each such `otherAssign`, check if releasing `otherAssign.volunteerIds` and re-allocating `event` FIRST (so `event` claims the needed specialist) and then re-allocating `otherEvent` on `otherAssign.slotIds` BOTH succeed! If both succeed, restore `usage` to clean state and return `{ volunteerIds, swappedAssignment: otherAssign, newOtherVols }` so the caller can update `otherAssign.volunteerIds` (and recompute `otherAssign.cost`) and place `event`! (If none succeed, restore `usage` identically and return `null`.)

2. **`src/engine/planner.ts` (< 275 lines):**
   - **Pre-completed historical conflict preservation (`completed-conflict`):**
     - In Pass 1, when `event.initialStatus === 'completed'`:
       - Try `canPlaceAt(event, event.scheduledSlotId, event.scheduledVenueId)` (and `trySkillVolunteerSwap` if needed).
       - If `canPlaceAt` returns `null` for an `initialStatus === 'completed'` event: **DO NOT leave it for Pass 2 to relocate!** Lock it as recorded in its historical `scheduledSlotId` / `scheduledVenueId` (`status: 'completed'`, `disposition: 'locked'`, `locked: true`, booking its venue/speaker/available volunteers if valid slot/venue exist, computing active cost if venue exists else cancelled cost, with `reasonCode: 'TIMETABLE_INFEASIBLE'`, `reason: `Historical record conflict for completed event ${event.id} in ${event.scheduledVenueId ?? 'none'} — flagged for reconciliation``) so `validateSnapshot` flags the exact `CAPACITY` / `VENUE_CLOSED` / `UNDERSTAFFED` violation (`valid: false`)!
   - **Pass 1 & Pass 2 skill-swap & 1-hop room swap:**
     - In `canPlaceAt` (or right after `allocateVolunteersForEvent` fails when `event.requiredSkills?.length`), allow `trySkillVolunteerSwap` across unlocked `draftByEvent` assignments.
     - In Pass 2, if `candidates.length === 0` and `event.scheduledSlotId` (or any allowed slot) has a fitting open venue occupied by a single unlocked smaller event from `draftByEvent` that can move to another free fitting venue in the same slot, perform that 1-hop room swap (just like `repair.ts`'s `tryOneHopSwap`).
   - Set `eventsCompletedLocked: assignments.filter((a) => a.status === 'completed').length`.

3. **Create `src/engine/budgetExchange.ts` (< 230 lines) & wire into `plannerBudget.ts` and `repairBudget.ts`:**
   Implement 3 clean, general, deterministic helpers (working on Step-0 `draftByEvent` and Step-$k$ `StepContext` via a small adapter or direct functions — zero fixture IDs!):
   - **Helper A — Cross-Slot Cheaper Relocation Before Cancellation:**
     While total spend `> world.budget`: scan unlocked active assignments for any feasible `(slot, venue, staff)` candidate (at or after `world.clockSlotId`!) with `cand.cost.total < currentAssign.cost.total`. Pick the candidate with largest `savings = currentAssign.cost.total - cand.cost.total` (tie-break: lower `event.priority` moves first, then smaller slot distance, then `compareIds(event.id)`). Move the event there (`reasonCode: 'ROOM_DOWNSIZED_FOR_BUDGET'`). Run this right AFTER same-slot room downsizing and BEFORE value-per-rupee pruning in BOTH `enforceInitialBudget` and `enforceStepBudgetAndRecover`!
   - **Helper B — Step-0 Post-Pruning Refill (`refillAfterInitialPrune`):**
     At the end of `enforceInitialBudget` (after value-per-rupee pruning brings `spend <= world.budget`), scan cancelled non-hard-cancelled events sorted by `compareEventPriority`, find feasible `(slot, venue, staff)` placements whose net cost increase `<= world.budget - currentSpend`, pick tightest capacity -> lowest cost -> earliest slot, and commit (`reasonCode: 'INITIAL_PLAN'`)!
   - **Helper C — Priority-Non-Decreasing 1-for-2 Exchange (`runOneForTwoExchange`):**
     Run at the end of BOTH `enforceInitialBudget` (after Helper B) and `enforceStepBudgetAndRecover` (after Phase 3 recovery):
     - Loop until no improvement (cap at `world.events.size` iterations):
       - Collect unlocked active events `activeList` sorted ascending by `priority`, then descending by `cost.total`, then `compareIds`.
       - Collect cancelled eligible events `cancelledList` (excluding `hardCancelledIds`, `world.cancelledEventIds`, and `cancelledSpeakers`) sorted by `compareEventPriority`.
       - If `cancelledList.length < 2`, break.
       - For each `dropEv` in `activeList`:
         - For each pair `(r1, r2)` from `cancelledList` (`i < j`):
           - **Priority-Preserving Guard:** Require `r1.priority + r2.priority >= dropEv.priority` (never sacrifice a high-priority flagship event for two low-priority fillers whose combined priority is lower!).
           - Temporarily unbook `dropEv`; compute `headroom = world.budget - currentSpend`.
           - Find best cheapest-fitting feasible placement `c1` for `r1` (`net1 = c1.cost.total - cancelCost(r1) <= headroom`); if found, temporarily book `c1` and find best cheapest-fitting feasible placement `c2` for `r2` (`net1 + (c2.cost.total - cancelCost(r2)) <= headroom`).
           - If BOTH `c1` and `c2` succeed: commit `dropEv` as `'cancelled'` (`reasonCode: 'OVER_BUDGET'`), keep `c1` & `c2` booked as `'scheduled'` (`reasonCode: step === 0 ? 'INITIAL_PLAN' : 'FUNDS_OR_ROOM_FREED'`), and restart outer search; otherwise unbook `c1` and restore `dropEv` identically!

---

## Verification Gates (All Must Exit 0)

1. `npm.cmd run typecheck`
2. `npm.cmd run lint` (`--max-warnings 0`, `eslint-plugin-security` clean, zero `console.*`)
3. `npm.cmd test` (all 21 existing test files + new `tests/engine/locksAccountingAndRecovery.test.ts` pass)
4. `npm.cmd run check-data` (verify all 3 samples `VALID`)
5. `npm.cmd run build` (`sourcemap: false`, zero chunk warnings)
6. `npm.cmd audit --omit=dev` (0 vulnerabilities)
7. Check line counts: every `.ts` file in `src/` and `api/` must be `< 300` lines.

## Report & Commit

1. Write `docs/reports/18-report.md` summarizing the failing-first TDD output, root-cause fixes, file line counts, and gate results.
2. Commit with message `fix(engine): harden running-event locks, reconcile snapshot-delta accounting, and add recovery passes` and push to `origin main`.
3. Stop after pushing.
