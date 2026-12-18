# Prompt 04 — Sequential Disruption Engine, 6-Rung Repair Ladder, Demo Case & Fuzz Proof

## Role & Rules
You are the **Writer** (code executor). Follow `PROJECT_MEMORY.md` and `docs/prompts/README.md` strictly.
- **Security Lint Active (`eslint-plugin-security` + `no-console` on `src/**`):**
  - Never use dynamic bracket indexing `obj[key]` or `arr[i]` — use `Map`, `switch`, `.at(i)`, `.entries()`, `Reflect.get`, `Reflect.set`.
  - Never use `Math.random()` (even in fuzz tests — use a pure deterministic integer LCG like `seed = (seed * 1664525 + 1013904223) >>> 0`), never `console.log` inside `src/`, never `any`.
- **Zero placeholders** (`// ... rest of code` forbidden), every `.ts` file **under 300 lines** (hard max 350 lines).
- Do **not** weaken or delete any existing tests or ESLint rules.

## Read First
- `PROJECT_MEMORY.md`
- `docs/prompts/README.md`
- `src/engine/types.ts`
- `src/engine/slots.ts`
- `src/engine/cost.ts`
- `src/engine/worldState.ts`
- `src/engine/validator.ts`
- `src/engine/validatorConsistency.ts`
- `src/engine/scorer.ts`
- `src/engine/staffing.ts`
- `src/engine/planner.ts`
- `src/engine/plannerBudget.ts`

---

## Task 1 — Step Context & Booking Primitives (`src/engine/repairState.ts`, < 200 lines)

Create `src/engine/repairState.ts` holding the working state for a single update step:

```ts
export interface CausalNote {
  reasonCode: ReasonCode;
  reason: string;
}

export interface StepContext {
  world: WorldState;
  prevSnapshot: Snapshot;
  prevByEvent: Map<EventId, Assignment>;
  assignmentsByEvent: Map<EventId, Assignment>;
  causalNotes: Map<EventId, CausalNote>;
  venueBusy: Map<string, EventId>;
  speakerBusy: Map<string, EventId>;
  volUsage: VolunteerUsage;
  brokenEventIds: EventId[];
  hardCancelledIds: Set<EventId>;
}

export interface RepairCandidate {
  slot: Slot;
  slotIds: SlotId[];
  venue: Venue;
  volunteerIds: VolunteerId[];
  cost: CostBreakdown;
}
```

Export these exact helpers:
1. `currentStepSpend(ctx: StepContext): number`
   - Calls `computeTotalSpend(Array.from(ctx.assignmentsByEvent.values()), ctx.world.operatingCosts)`.
2. `bookActiveAssignment(ctx: StepContext, event: FestEvent, candidate: RepairCandidate, status: 'scheduled' | 'in_progress' | 'completed', locked: boolean, note?: CausalNote): void`
   - Books `venueBusy`, `speakerBusy` (if `event.speakerId`), `commitVolunteers`, writes `Assignment` into `ctx.assignmentsByEvent`, and sets `ctx.causalNotes` if `note` is provided.
3. `unbookAssignment(ctx: StepContext, event: FestEvent): Assignment | undefined`
   - Reads current `Assignment` from `ctx.assignmentsByEvent`; if present and `status !== 'cancelled'`, releases `venueBusy`, `speakerBusy`, and `releaseVolunteers`. Returns the removed assignment.
4. `setCancelledAssignment(ctx: StepContext, event: FestEvent, note: CausalNote, disposition: 'cancelled_now' | 'cancelled_prev' = 'cancelled_now'): void`
   - Calls `unbookAssignment(ctx, event)`, stores cancelled `Assignment` (`slotId: null, slotIds: [], venueId: null, volunteerIds: [], status: 'cancelled', disposition, locked: false, cost: computeCancelledEventCost(event)`), and records `ctx.causalNotes.set(event.id, note)`.
5. `tryCandidateAt(ctx: StepContext, event: FestEvent, startSlotId: SlotId, venueId: VenueId, preferredVols?: readonly VolunteerId[]): RepairCandidate | null`
   - **No-Time-Travel Guard:** If `ctx.world.clockSlotId !== null && isSlotBeforeClock(ctx.world.slotMap, startSlotId, ctx.world.clockSlotId)` -> return `null`.
   - Checks `event.allowedSlotIds === undefined || event.allowedSlotIds.includes(startSlotId)`.
   - `slot = ctx.world.slotMap.get(startSlotId)`; `slotIds = getOccupiedSlots(ctx.world.slots, startSlotId, event.durationSlots)`; if null -> return `null`.
   - `venue = ctx.world.venues.get(venueId)`; if `!venue || venue.capacity < event.expectedAttendance` -> return `null`.
   - Rejects if any `sId` in `slotIds` is in `venue.closedSlotIds` or `!isResourceFree(ctx.venueBusy, venue.id, slotIds)`.
   - Rejects if `ctx.world.cancelledEventIds.has(event.id)` or `ctx.world.eventUnavailableSlots.get(event.id)` overlaps `slotIds`.
   - If `event.speakerId !== undefined`: rejects if `ctx.world.cancelledSpeakers.has(event.speakerId)` or `ctx.world.speakerUnavailableSlots.get(event.speakerId)` overlaps `slotIds` or `!isResourceFree(ctx.speakerBusy, event.speakerId, slotIds)`.
   - `volunteerIds = allocateVolunteersForEvent(ctx.world, event, slotIds, ctx.volUsage, preferredVols)`; if `null` -> return `null`.
   - `cost = computeActiveEventCost(event, venue, volunteerIds.length, ctx.world.operatingCosts)`.
   - Returns `{ slot, slotIds, venue, volunteerIds, cost }`.
6. `listRejectedSmallRoomsNote(ctx: StepContext, event: FestEvent, slotIds: readonly SlotId[]): string`
   - Finds open, unbooked venues in `slotIds` whose `capacity < event.expectedAttendance`; if any exist, returns `; rejected smaller room(s) ${names} (< ${event.expectedAttendance} attendees)` (so Demo Case change logs explicitly explain why `V_120` was rejected!).

---

## Task 2 — 6-Rung Repair Ladder, Budget Enforcement & Recovery (`src/engine/repair.ts`, < 290 lines)

Exports `runStepRepair(ctx: StepContext): void` executing three deterministic phases in exact order:

### Phase 1 — Repair Broken & Added Unlocked Events
Sort `ctx.brokenEventIds` by `(priority DESC, expectedAttendance DESC, id ASC)`. For each `eventId`:
1. Look up `event = ctx.world.events.get(eventId)`; skip if missing.
2. If `ctx.hardCancelledIds.has(eventId)` (full `SPEAKER_CANCEL` or `EVENT_CANCEL`), call `setCancelledAssignment(ctx, event, ctx.causalNotes.get(eventId) ?? { reasonCode: 'MANUAL_CANCEL', reason: 'Event cancelled by update' })` and continue.
3. Let `prev = ctx.prevByEvent.get(eventId)`, `prefSlotId = prev?.slotId ?? event.scheduledSlotId ?? null`, `prefVenueId = prev?.venueId ?? event.scheduledVenueId ?? null`, `prefVols = prev?.volunteerIds`, `prefSlotIndex = prefSlotId !== null ? (ctx.world.slotMap.get(prefSlotId)?.index ?? 0) : 0`, `baseSpend = currentStepSpend(ctx)`, `baseCause = ctx.causalNotes.get(eventId)`.
4. Helper `affordableRank(candidateCost: number): number`: returns `0` if `baseSpend + candidateCost <= ctx.world.budget`, else `1`. *(We prefer affordable candidates but do NOT reject higher-priority events prematurely before Phase 2 prunes lower-priority events!)*

Execute **6 Rungs** until one places `event`:
- **Rung 1 — Same Slot, Alternative Open Venue:**
  - If `prefSlotId !== null`, collect all valid `tryCandidateAt(ctx, event, prefSlotId, venue.id, prefVols)` across `ctx.world.venues.values()`.
  - Sort by: `affordableRank(c.cost.total) ASC`, `c.venue.capacity ASC`, `c.cost.total ASC`, `c.venue.id.localeCompare ASC`.
  - If `.at(0)` exists: book it with `reasonCode: baseCause?.reasonCode ?? 'VENUE_CLOSED'` and reason: `${baseCause?.reason ?? 'Venue unavailable'}; moved to ${c.venue.id} (cap ${c.venue.capacity}, ${formatInr(c.cost.total)})${listRejectedSmallRoomsNote(ctx, event, c.slotIds)}`. Done!
- **Rung 2 — Same Slot, 1-Hop Room Chain Swap:**
  - If `prefSlotId !== null`, inspect every venue `targetVenue` with `targetVenue.capacity >= event.expectedAttendance` and open across `getOccupiedSlots(ctx.world.slots, prefSlotId, event.durationSlots)`:
  - Collect the distinct set of active assignments occupying `targetVenue` during those slots; require **exactly 1** blocking assignment `occ`, and require `!occ.locked`.
  - Look up `occEvent = ctx.world.events.get(occ.eventId)` and search for a free open venue `altVenue` (`altVenue.id !== targetVenue.id`, `altVenue.capacity >= occEvent.expectedAttendance`, open and free across `occ.slotIds`, sorted by `capacity ASC`, `costPerSlot ASC`, `id ASC`).
  - Temporarily unbook `occEvent`, book `occEvent` into `altVenue` (keeping `occ.slotId`, `occ.slotIds`, `occ.volunteerIds`), and test `tryCandidateAt(ctx, event, prefSlotId, targetVenue.id, prefVols)`.
  - If valid: commit `event` into `targetVenue`, record `CHAIN_SWAPPED` note on `occEvent` (*"Relocated from ${targetVenue.id} to ${altVenue.id} (cap ${altVenue.capacity}) in ${occ.slotId} to free ${targetVenue.id} for ${event.id} (${event.expectedAttendance} attendees)"*) and move note on `event`! Done!
  - Otherwise restore `occEvent` to its original `occ` assignment!
- **Rung 3 — Same Venue, Nearest Feasible Upcoming Slot:**
  - If `prefVenueId !== null && ctx.world.venues.has(prefVenueId)`, collect all valid `tryCandidateAt(ctx, event, slot.id, prefVenueId, prefVols)` across `ctx.world.slots`.
  - Sort by: `affordableRank(c.cost.total) ASC`, `Math.abs(c.slot.index - prefSlotIndex) ASC`, `c.slot.index ASC`.
  - If `.at(0)` exists: book it with specific reason naming old slot -> new slot! Done!
- **Rung 4 — Different Upcoming Slot + Tightest Open Venue:**
  - Collect all valid `tryCandidateAt(ctx, event, slot.id, venue.id, prefVols)` across all `(slot, venue)`.
  - Sort by: `affordableRank(c.cost.total) ASC`, `c.venue.capacity ASC`, `c.cost.total ASC`, `Math.abs(c.slot.index - prefSlotIndex) ASC`, `c.slot.index ASC`, `c.venue.id.localeCompare ASC`.
  - If `.at(0)` exists: book it with specific reason naming old -> new slot & venue! Done!
- **Rung 5 — 1-Event Priority Bump:**
  - Find all currently active **unlocked** assignments with `otherEvent.priority < event.priority`, sorted by `otherEvent.priority ASC, otherEvent.id.localeCompare DESC`.
  - For each `other`: temporarily unbook `otherEvent`, check if `event` now has a valid candidate (preferring `prefSlotId`, else any upcoming `(slot, venue)`). If yes: book `event`, then try to relocate `otherEvent` to any open upcoming `(slot, venue)` (booking it if found, else calling `setCancelledAssignment(ctx, otherEvent, { reasonCode: 'BUMPED_BY_HIGHER_PRIORITY', reason: ... })`). Done! If no: restore `otherEvent`.
- **Rung 6 — Clean Cancellation:**
  - Determine specific `ReasonCode`: if no venue in `ctx.world.venues` has `capacity >= event.expectedAttendance` (with at least one open upcoming slot) -> `'NO_CAPACITY'`; else if `baseCause` is `'VOLUNTEER_UNAVAILABLE'` -> `'NO_STAFF'`; else `baseCause?.reasonCode ?? 'NO_SLOT'`.
  - Call `setCancelledAssignment(ctx, event, { reasonCode, reason: ... })` explicitly explaining why no feasible venue/slot/staff existed (and noting smaller rooms rejected if applicable).

### Phase 2 — Budget Enforcement (`currentStepSpend(ctx) > ctx.world.budget`)
- **Step 2a (Same-Slot Room Downsizing):** While `currentStepSpend(ctx) > ctx.world.budget`, find the unlocked active assignment that can move in its same slot to a cheaper open venue (`capacity >= expectedAttendance`) yielding maximum INR savings (`savings DESC, eventId ASC`). Apply swap, update cost, and record `ROOM_DOWNSIZED_FOR_BUDGET` note.
- **Step 2b (Value-Per-Rupee Pruning):** While `currentStepSpend(ctx) > ctx.world.budget`, among active **unlocked** assignments where `savings = a.cost.total - computeCancelledEventCost(event).total > 0`, pick lowest `event.priority / savings` (tie-break: `priority ASC`, `savings DESC`, `event.id.localeCompare DESC`). Cancel with `OVER_BUDGET` and specific INR reason.

### Phase 3 — Opportunity Recovery Pass (Reinstatement)
- Collect all currently `cancelled` events in `ctx.world.eventOrder` NOT in `ctx.hardCancelledIds`, NOT in `ctx.world.cancelledEventIds`, and whose `speakerId` (if any) is NOT in `ctx.world.cancelledSpeakers`.
- Sort by `(priority DESC, expectedAttendance DESC, id ASC)`.
- For each candidate event: compute `currentCancelCost = computeCancelledEventCost(event).total` and `headroom = ctx.world.budget - currentStepSpend(ctx) + currentCancelCost`.
- Search all upcoming `(slot, venue)` where `tryCandidateAt(ctx, event, slot.id, venue.id)` returns `c` with `c.cost.total <= headroom`.
- Sort by `c.venue.capacity ASC, c.cost.total ASC, c.slot.index ASC, c.venue.id.localeCompare ASC`.
- If `.at(0)` exists: book it and record `FUNDS_OR_ROOM_FREED` (*"Reinstated ${event.id} at ${c.slot.id} in ${c.venue.id} (${formatInr(c.cost.total)}) within revised budget ${formatInr(ctx.world.budget)}"*).

---

## Task 3 — Sequential Orchestrator & 1:1 Diff ChangeLog (`src/engine/updates.ts`, < 240 lines)

Exports `solveScenario(scenario: Scenario): SolveResult`:

1. Call `const { world: w0, snapshot: snap0 } = buildInitialPlan(scenario);`
2. Initialize `snapshots: Snapshot[] = [snap0]`, `prevWorld = w0`, `prevSnap = snap0`.
3. For each `update` of `scenario.updates` (strictly in order!):
   - `nextWorld = applyUpdateToWorldState(prevWorld, update)`.
   - Initialize `StepContext` (`prevByEvent`, empty `assignmentsByEvent`, `causalNotes`, `venueBusy`, `speakerBusy`, `volUsage = createVolunteerUsage()`, `brokenEventIds = []`, `hardCancelledIds = new Set()`).
   - **Step A (Lock Frozen Events First):** For each `prev` in `prevSnap.assignments`:
     - `frozenStatus = getFrozenExpectedStatus(nextWorld, prev)`.
     - If `frozenStatus !== null`:
       - Copy `prev` with `locked: true, status: frozenStatus, disposition: 'locked'`; book its `venueBusy`, `speakerBusy`, and `volUsage` into `ctx` directly (`assignmentsByEvent.set`).
       - If `!prev.locked`: record `causalNotes.set(prev.eventId, { reasonCode: 'EVENT_COMPLETED_LOCKED', reason: `Event locked as ${frozenStatus} at clock ${nextWorld.clockSlotId ?? 'start'}` })`.
   - **Step B (Classify Remaining Events in `nextWorld.eventOrder`):**
     - Skip events already locked in Step A.
     - Look up `event = nextWorld.events.get(eventId)!`, `prev = prevByEvent.get(eventId)`.
     - If `nextWorld.cancelledEventIds.has(eventId)` or (`event.speakerId !== undefined && nextWorld.cancelledSpeakers.has(event.speakerId)`):
       - Add `eventId` to `ctx.hardCancelledIds`.
       - If `prev && prev.status !== 'cancelled'`: push `eventId` to `ctx.brokenEventIds` with `reasonCode: update.type === 'SPEAKER_CANCEL' ? 'SPEAKER_CANCELLED' : 'MANUAL_CANCEL'` and specific reason.
       - Else: call `setCancelledAssignment(ctx, event, { reasonCode: 'MANUAL_CANCEL', reason: 'Remains cancelled' }, 'cancelled_prev')`.
       - Continue.
     - If `prev === undefined` (added by `EVENT_ADD`):
       - Push `eventId` to `ctx.brokenEventIds` with `reasonCode: 'EVENT_ADDED'`, reason `'New event added by update'`. Continue.
     - If `prev.status === 'cancelled'`:
       - Call `setCancelledAssignment(ctx, event, { reasonCode: 'OVER_BUDGET', reason: 'Previously cancelled' }, 'cancelled_prev')`. Continue.
     - Otherwise `prev` was active (`scheduled` or `in_progress` now unfrozen): check if `prev`'s exact `(slotId, slotIds, venueId, volunteerIds)` is still 100% valid against `nextWorld` and currently booked locked resources (not before `clockSlotId`, `allowedSlotIds`, venue exists & open & `capacity >= event.expectedAttendance` & `isResourceFree(venueBusy)`, speaker not unavailable in `slotIds` & `isResourceFree(speakerBusy)`, volunteers exist & `>= minVolunteers` & available in `slotIds` & free in `volUsage` & `maxSlots` ok & `requiredSkills` covered).
       - If valid: recompute `cost = computeActiveEventCost(event, venue, prev.volunteerIds.length, nextWorld.operatingCosts)`, book it with `status: 'scheduled', locked: false, disposition: 'unchanged'`; if `cost.total !== prev.cost.total`, set causal note `COST_CHANGED`.
       - If invalid: do NOT book old resources; push `eventId` to `ctx.brokenEventIds` and set causal note describing the exact violation (`VENUE_CLOSED`, `ATTENDANCE_CHANGED`, `VOLUNTEER_UNAVAILABLE`, `SPEAKER_CANCELLED`, etc.).
   - **Step C:** Call `runStepRepair(ctx)`.
   - **Step D (Build Exact 1:1 `assignments`, `disposition`, `changeLog`, and `impact`):**
     - Helper `placementOf(a)` -> `a.status === 'cancelled' ? null : { slotId: a.slotId, venueId: a.venueId, volunteerIds: a.volunteerIds }`.
     - Helper `sameVols(a, b)` -> sorted string equality.
     - For each `eventId` in `nextWorld.eventOrder`:
       - `curr = ctx.assignmentsByEvent.get(eventId)!`, `prev = prevByEvent.get(eventId)`.
       - `changed = prev === undefined || prev.status !== curr.status || prev.slotId !== curr.slotId || prev.venueId !== curr.venueId || !sameVols(prev.volunteerIds, curr.volunteerIds) || prev.locked !== curr.locked || prev.cost.total !== curr.cost.total`.
       - Assign accurate `curr.disposition` and (only when `changed`) push exactly ONE `ChangeLogEntry` with `updateId: update.id`, exact `action`, `from: prev ? placementOf(prev) : null`, `to: placementOf(curr)`, and `reasonCode`/`reason` from `ctx.causalNotes`.
     - Compute `totalSpend`, `lockedSpend`, `remainingFunds`, `unassignedVolunteerIds`, `unassignedBySlot`, `impact` (deltas vs `prevSnap`), `validation = validateSnapshot(nextWorld, snap, prevSnap)`, and `score = computeRubricScore(nextWorld, snap, snap0)`.
   - Push `snap` onto `snapshots`; advance `prevWorld = nextWorld`, `prevSnap = snap`.
4. Return `{ scenarioName: scenario.name, snapshots, final: snapshots.at(-1) ?? snap0 }`.

Re-export `repairState`, `repair`, and `updates` from `src/engine/index.ts`.

---

## Task 4 — Update `scripts/check-data.ts` & Write Full Verification Test Suites

1. Update `scripts/check-data.ts` to run `solveScenario(scenario)` on all 3 samples and print Step `0` and `final` spend, remaining funds, active/cancelled counts, `VALID` status, and `score/100` (exiting `1` if ANY snapshot of ANY sample is invalid!).
2. Create `tests/engine/demoCase.test.ts`:
   - **Test 1 (Official `samples/demo-case.json`):** `Step 0` spend `₹4,63,250` (`6/6` active, `VALID`); `Step 1` (`U1` budget `-30%` -> `₹3,50,000`): `EV1` & `EV2` locked (`completed`), `EV6` cancelled (`OVER_BUDGET`), `spend <= 350000`; `Step 2` (`U2` `V_300` closes): **`WS200` moves to `V_220` in `S3`** (reason mentions `V_120` rejected!), `V_120` is NOT assigned to `WS200`, `final.totalSpend === 335750`, `final.remainingFunds === 14250`, all snapshots `validation.valid === true`!
   - **Test 2 (Demo Variant B — `V_220` closed in `S3` only, open in `S4`):** proves `WS200` relocates to feasible upcoming slot `S4` in `V_220` (still never `V_120`), `valid: true`.
   - **Test 3 (Demo Variant C — `V_220` and `V_MAIN` closed across all upcoming slots, only `V_120` open):** proves `WS200` is cleanly `cancelled` with `cost.total === 0`, NEVER placed in `V_120`, `valid: true`.
3. Create `tests/engine/updates.test.ts`:
   - **Test 1 (`samples/default-scenario.json` — 30 events, 10 venues, 50 volunteers, 3 updates):** All 4 snapshots `valid: true`; `U1` cancels `E10` (`SPEAKER_CANCELLED`); `U2` closes `V04` & `V07`, keeps Day-1 events locked, moves `E21` (200-seat AI Workshop) from `V04` to `V06` (220 seats); `U3` drops budget to `₹3,50,000`, prunes low-priority events, keeps `E21` & `E29` alive, `final.totalSpend <= 350000`, `performance` `< 100 ms`.
   - **Test 2 (`samples/cascade-recovery.json`):** `U1` performs **1-hop chain swap** (`C3` moves `V_220 -> V_120`, `C2` moves `V_300 -> V_220` in `S3`!); `U2` cancels `C5`; `U3` (`+₹85,000` grant) **reinstates `C5`**! All 4 snapshots `valid: true`.
   - **Test 3 (No Time Travel + Determinism + Immutability):** Deep-freeze input `Scenario`, run `solveScenario` twice -> `toEqual` identical output; verify a broken Day-2 event NEVER moves backwards into an empty Day-1 slot (`D1S1`).
4. Create `tests/engine/fuzzDeterminism.test.ts`:
   - Uses a pure integer LCG (`nextRand(state)` — ZERO `Math.random()`!) to generate **25 diverse multi-update crisis scenarios** (random combinations of `SPEAKER_CANCEL`, `VENUE_CLOSE`, `SPONSOR_WITHDRAW`, `VOLUNTEER_UNAVAILABLE`, `ATTENDANCE_CHANGE`, `BUDGET_CHANGE`) and asserts `snapshot.validation.valid === true` on **every single snapshot** where `fixedOverhead + lockedSpend <= budget`!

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
1. Write `docs/reports/04-report.md` (include `check-data` output showing Step 0 and Final step for all 3 samples + fuzz test count).
2. Commit all changes with message:
   `feat(p04): implement sequential disruption engine, 6-rung repair ladder, demo case and fuzz tests`
3. Push: `git push origin main`
4. Stop and wait for Prompt 05.
