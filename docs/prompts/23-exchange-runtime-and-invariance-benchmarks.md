# Prompt 23 (Track 3 of 3) — 100x Exchange Contention Speedup, Cross-Slot 1-Hop Relocation & Invariance/Benchmark Suite

> **Role:** Pure Code Writer. Follow every specification below literally.
> **Mandatory Rules:**
> 1. Read `PROJECT_MEMORY.md` first. Never scan `node_modules/` or `dist/`.
> 2. **Write the regression & benchmark test file (`tests/engine/planQualityRuntimeAndInvariance.test.ts`) FIRST**, confirm the 120-event runtime & cross-slot 1-hop tests fail before editing implementation code, then implement the fixes.
> 3. **ESM `.js` rule:** Every relative import inside `src/engine/**` and `api/**` MUST end with `.js`.
> 4. **Zero Hardcoding & Code Gates:** Never branch on sample names, event IDs, seed values, input fingerprints, or expected totals. Keep every `.ts`/`.tsx` file strictly `< 300` lines, zero `any`, zero `Math.random()`, zero `console.*`, zero dynamic `obj[key]` indexing (`eslint . --max-warnings 0`), and do NOT delete or weaken any existing test.

---

## Root Causes Being Resolved in Track 3 (`7741369`)

1. **`runOneForTwoExchange` takes `~2,200 ms` on 120-event (`4x`) room-saturated workloads (`src/engine/budgetExchange.ts`):**
   - Profiled at `2,151 ms` for `buildInitialPlan(4x)` vs `17 ms` without `runOneForTwoExchange`.
   - Under room saturation (`120` events competing for `10` rooms × `9` slots = `90` room-slots with `+₹7.3L` unused budget), dropping one 1-slot event `dropEv` frees only **1 room-slot**, yet `runOneForTwoExchange` re-searched all `futureSlots` for all `30` cancelled events and then re-searched all `futureSlots` inside the `O(|V|^2)` `(v1, v2)` pair loop `9,450` times even though `v2` had zero base-state placements outside `freedSlots`!
   - **Exact zero-regression fix:** Precompute `baseCandMap` once per outer `iter`, compute `freedSlots` (only slots overlapping `dropAssign.slotIds`, or all `futureSlots` if `dropEv` freed a `maxSlots`-capped volunteer), search only `freedSlots` when building `viable` (comparing against `baseCandMap`), and search only `freedSlots` for `v2` when `v2Conflict && baseCandMap.get(v2.ev.id) === undefined`. Zero dropped valid exchanges, zero skipped validations, ~50–100x faster!
2. **1-Hop Augmenting Swap only checks same-slot `altVenue` (`plannerSwaps.ts`, `repair.ts`):**
   - When Event `A` (`allowedSlotIds: ['S1','S2']`) occupies `S1 / R_BIG` and Event `B` (`allowedSlotIds: ['S1']`) needs `R_BIG`, `tryInitialOneHopSwap` and `tryOneHopSwap` only tried moving `A` to another room in `S1` (which fails when `R_SMALL` is too small for `A`) instead of relocating `A` to free `S2 / R_BIG`.
3. **Post-prune active overspending can block a recoverable cancelled event (`budgetOneForTwo.ts`):**
   - After `refillCancelledWithinBudget`, a general **Targeted Budget-Unlocking Refill** pass checks whether a recoverable cancelled event `r` has a feasible physical placement costing `deficit` more than current headroom, and if downsizing/relocating 1 unlocked active event frees `>= deficit` without colliding with `r`, commits both (`+1` retained event, zero unnecessary moves when no extra event is gained).

---

## Step 1 — Write Failing Regression & Invariance Tests First (`tests/engine/planQualityRuntimeAndInvariance.test.ts`, < 290 lines)

Create `tests/engine/planQualityRuntimeAndInvariance.test.ts` testing:
1. **120-event (`4x`) contention runtime & feasibility preservation:**
   - Replicate `samples/default-scenario.json` events `4x` (same `10` rooms, `50` volunteers, `4x` budget, clones unscheduled at Step 0), run `solveScenario`, assert `final.validation.valid === true`, `snapshots[0]` active `>= 90`, `final` active `>= 90`, AND wall-clock duration `< 300 ms` (fails at `~2,200 ms` before the fix!).
2. **Cross-slot 1-hop augmenting relocation (Step 0 & Step K):**
   - 2 slots (`S1`, `S2`), 1 big room (`R_BIG`, cap `200`), 1 small room (`R_SMALL`, cap `80`), 2 volunteers.
   - `E_FLEX` (`attendance: 180`, `priority: 9`, `allowedSlotIds: ['S1', 'S2']`, `scheduledSlotId: 'S1'`, `scheduledVenueId: 'R_BIG'`).
   - `E_PINNED` (`attendance: 180`, `priority: 5`, `allowedSlotIds: ['S1']`).
   - Assert Step 0 relocates `E_FLEX -> S2 / R_BIG` and places `E_PINNED -> S1 / R_BIG` (`2 / 2` active, `valid: true`, fails before fix!).
3. **Targeted budget-unlocking refill (without unnecessary disruption):**
   - Budget `₹6,000`, `R_EXP` (`costPerSlot: 4000`), `R_CHEAP` (`costPerSlot: 1500`), 2 slots (`S1`, `S2`), 2 volunteers.
   - `E1` (`priority: 8`, `baseCost: 1000`, `scheduledSlotId: 'S1'`, `scheduledVenueId: 'R_EXP'` -> `₹5,000` within `₹6,000` budget).
   - `E2` (`priority: 5`, `baseCost: 1000`, `allowedSlotIds: ['S2']` -> cheapest placement `S2 / R_CHEAP` costs `₹2,500`, exceeding `₹1,000` headroom by `₹1,500`).
   - Downsizing `E1` from `R_EXP` (`₹5,000`) to `R_CHEAP` (`₹2,500`) frees `₹2,500`, funding `E2` (`₹2,500`, total `₹5,000 <= ₹6,000`) -> assert `2 / 2` active, `valid: true`!
4. **Reordered inputs, renamed IDs, permuted update orders, repeated disruptions & independent exhaustive small-case check:**
   - Load `samples/demo-case.json`, reverse `events`, `venues`, and `volunteers` arrays AND rename every ID (`WS200 -> SESSION_ALPHA`, `V_300 -> HALL_X`, `V_220 -> HALL_Y`, `V_120 -> HALL_Z`, etc.): assert identical retained count (`5`), identical spend (`₹3,35,750`), `SESSION_ALPHA` placed in `HALL_Y` (never `HALL_Z`), and every intermediate snapshot `validation.valid === true`.
   - Test repeated duplicate `VENUE_CLOSE` + chained `SPONSOR_WITHDRAW` + `BUDGET_CHANGE` grant + `SPEAKER_CANCEL` on a synthetic scenario, verifying every intermediate snapshot `0..K` passes `validateSnapshot`.
   - Include a deterministic 20-seed small-festival generator (`4` events, `2` rooms, `3` slots, `2` volunteers) compared against a local brute-force exhaustive reference solver inside the test: assert `0` invalid schedules and solver keeps `>= 90%` of exhaustive-optimal total events across all 20 seeds.

---

## Step 2 — Split `budgetOneForTwo.ts` & Implement Exact `baseCandMap` + `freedSlots` Speedup + Budget-Unlocking Refill

1. **Create `src/engine/budgetOneForTwo.ts` (< 230 lines):**
   - Import `computeActiveEventCost`, `computeCancelledEventCost` from `./cost.js`, `findBestPlacement`, `getUpcomingSlots`, `isEventBlockedAt`, `minEventNetCost`, `type BudgetState`, `type PlacementCand` from `./budgetExchange.js`, `isResourceFree` from `./plannerBudget.js`, `getOccupiedSlots` from `./slots.js`, `allocateVolunteersForEvent`, `compareIds` from `./staffing.js`, and types from `./types.js`.
   - Export `runBudgetUnlockingRefill(state: BudgetState, comparePriority: (a: FestEvent, b: FestEvent) => number, reasonCode: ReasonCode, verb: string): void`:
     - Compute `futureSlots = getUpcomingSlots(state.world)` and `venuesByCost`.
     - Loop up to `state.world.events.size` iterations (breaking when no improvement):
       - Collect `recoverable` cancelled events sorted by `comparePriority`. If empty, break.
       - Compute `baseSpend = state.getSpend()` and `baseHeadroom = state.world.budget - baseSpend`.
       - For each `ev` in `recoverable`:
         - `cancelCost = computeCancelledEventCost(ev).total`.
         - Find cheapest physical placement `rCand = findBestPlacement(state, ev, Infinity, true, futureSlots, venuesByCost)`.
         - If `!rCand`, continue.
         - `deficit = (rCand.cost.total - cancelCost) - baseHeadroom`. If `deficit <= 0`, book `ev` at `rCand` immediately and set `improved = true; break;`.
         - Otherwise, scan unlocked active assignments `act` (`actEv = state.world.events.get(act.eventId)`):
           - Skip if `act.cost.total - minEventNetCost(state.world, actEv) - computeCancelledEventCost(actEv).total < deficit` (fast lower-bound skip!).
           - Temporarily `actSaved = state.save(actEv)`, `state.unbook(actEv)`.
           - Find cheapest placement `altAct = findBestPlacement(state, actEv, act.cost.total - deficit, true, futureSlots, venuesByCost)`.
           - If `altAct` exists (`savings = act.cost.total - altAct.cost.total >= deficit`):
             - Book `actEv` at `altAct`, then check `rAfter = findBestPlacement(state, ev, baseHeadroom + savings + cancelCost, true, futureSlots, venuesByCost)`.
             - If `rAfter` exists: commit `actEv` at `altAct` (`ROOM_DOWNSIZED_FOR_BUDGET`, `Relocated ... saving ... to fund ${ev.id}`) and `ev` at `rAfter` (`reasonCode`, `${verb} ${ev.id} ...`), set `improved = true`, break!
           - `state.restore(actEv, actSaved)`.
       - If `!improved`, break.
   - Export `runOneForTwoExchange(state: BudgetState, comparePriority: (a: FestEvent, b: FestEvent) => number): void`:
     - Exact same priority-non-decreasing rule (`v1.ev.priority + v2.ev.priority >= dropEv.priority`) and `state.unbook(v1.ev)` fix before final commit!
     - **Add the exact `baseCandMap` + `freedSlots` optimization:**
       1. Once per outer `iter` (after computing `globalViable` and `maxGlobalHeadroom`), precompute `baseCandMap = new Map<EventId, PlacementCand | undefined>()` by running `findBestPlacement(state, r, maxGlobalHeadroom + computeCancelledEventCost(r).total, true, futureSlots, venuesByCost)` for each `r` in `globalViable`.
       2. For each `{ assign: dropAssign, event: dropEv }` in `activeList`:
          - Check `freedMaxCapVol = dropAssign.volunteerIds.some((vId) => { const v = state.world.volunteers.get(vId); return v?.maxSlots !== undefined && (state.volUsage.assignedSlotCount.get(vId) ?? 0) >= v.maxSlots; })`.
          - Build `overlapSet = new Set<SlotId>()` over `state.world.slotOverlaps.get(sId) ?? [sId]` for all `sId` in `dropAssign.slotIds`.
          - `freedSlots = freedMaxCapVol ? futureSlots : futureSlots.filter((s) => overlapSet.has(s.id))`.
          - Cancel `dropEv`, then for each `r` in `globalViable` passing the `minNetMap` + priority guard:
            - `baseCand = baseCandMap.get(r.id)` (usable if `baseCand !== undefined && baseCand.cost.total <= maxHeadroom + cancelCost`).
            - `freedCand = freedSlots.length > 0 ? findBestPlacement(state, r, maxHeadroom + cancelCost, true, freedSlots, venuesByCost) : undefined`.
            - Pick `cand` = cheaper of `baseCand` (if usable) and `freedCand` (tie-breaking by `venue.capacity`, `slot.index`, `venue.id`).
          - Inside the `(v1, v2)` pair loop: when `v2Conflict` is true, set `v2SearchSlots = baseCandMap.get(v2.ev.id) === undefined ? freedSlots : futureSlots`, and compute `c2 = v2SearchSlots.length > 0 ? findBestPlacement(state, v2.ev, maxHeadroom - v1.net + v2.cancelCost, true, v2SearchSlots, venuesByCost) : undefined`!
2. **`src/engine/budgetExchange.ts` (< 220 lines):**
   - Export `getUpcomingSlots`, `minEventNetCost`, `isEventBlockedAt`, `findBestPlacement`, and re-export `runBudgetUnlockingRefill`, `runOneForTwoExchange` from `./budgetOneForTwo.js`.
3. **`src/engine/plannerBudget.ts` (< 165 lines) & `src/engine/repairBudget.ts` (< 100 lines):**
   - Call `runBudgetUnlockingRefill(...)` right between `refillCancelledWithinBudget(...)` and `runOneForTwoExchange(...)`!

---

## Step 3 — Cross-Slot 1-Hop Augmenting Relocation (`plannerSwaps.ts`, `repair.ts`)

1. **`src/engine/plannerSwaps.ts` (< 215 lines):**
   - In `tryInitialOneHopSwap(state, event, startSlotId)`:
     - Keep the existing same-slot `altVenue` loop FIRST (preferring zero slot shift for stability).
     - If no same-slot `altVenue` succeeds for blocker `occEv`:
       - Temporarily unbook `occEv` (release `venueBusy`, `speakerBusy`, `volUsage`).
       - Try placing `occEv` in any other allowed `(altSlot, altVenue)` (where `!(altSlot.id === occA.slotId && altVenue.id === oldVenueId)`, sorted by `altSlot.id === occA.slotId ? 0 : 1`, `altVenue.capacity`, `cost.total`, `altSlot.index`, `altVenue.id`) using `canPlaceAt(state, occEv, altSlot.id, altVenue.id)`.
       - For the best `altCand`, book `occEv` at `altCand` and test `placed = canPlaceAt(state, event, startSlotId, targetVenue.id)`.
       - If `placed`: update `occDraft` (`slotId`, `slotIds`, `venueId`, `volunteerIds`, `cost`, `reasonCode: 'CHAIN_SWAPPED'`, `reason`) and return `placed`!
       - Otherwise unbook `altCand` and restore `occEv`'s original booking cleanly.
2. **`src/engine/repair.ts` (< 295 lines):**
   - In `tryOneHopSwap(ctx, event, prefSlotId, prefVols, baseCause)`:
     - Keep the existing same-slot `altVenues` loop FIRST.
     - If same-slot `altVenues` fails for blocker `occEvent`:
       - With `occEvent` unbooked, scan upcoming slots (`ctx.world.slots`) and venues (`ctx.world.venues.values()`) via `tryCandidateAt(ctx, occEvent, altSlot.id, altVenue.id, occ.volunteerIds)` (skipping `(occ.slotId, targetVenue.id)`), pick the tightest/cheapest valid `altCand`, book `occEvent` at `altCand`, and test `placed = tryCandidateAt(ctx, event, prefSlotId, targetVenue.id, prefVols)`.
       - If `placed`: set `CHAIN_SWAPPED` causal notes on both `occEvent` and `event` and return `true`; otherwise restore `occEvent` cleanly!
     - Keep `repair.ts` strictly `< 300` lines (extract a small `findCrossSlotAltForBlocker` helper if needed).

---

## Verification Gates (All Must Exit 0)

1. `npm.cmd run typecheck`
2. `npm.cmd run lint` (`--max-warnings 0`)
3. `npm.cmd test` (all 26 existing test files + new `tests/engine/planQualityRuntimeAndInvariance.test.ts` pass)
4. `npm.cmd run check-data`
5. `npm.cmd run build`
6. `npm.cmd audit --omit=dev` (0 vulnerabilities)
7. Check line counts: every `.ts`/`.tsx` file in `src/` and `api/` must be `< 300` lines.

## Report & Commit

1. Write `docs/reports/23-report.md` summarizing the failing-first TDD output, before/after 120-event runtime, cross-slot 1-hop & refill results, file line counts, and gate results.
2. Commit with message `perf(engine): accelerate 1-for-2 exchange search under contention and add cross-slot 1-hop relocation with invariance tests` and push to `origin main`.
3. Stop after pushing.
