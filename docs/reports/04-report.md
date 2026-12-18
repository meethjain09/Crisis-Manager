# Report 04 — Sequential Disruption Engine, 6-Rung Repair Ladder, Demo Case & Fuzz Proof

## Files Created / Modified
- `src/engine/repairState.ts` (171 lines) — `CausalNote`, `StepContext`, `RepairCandidate`, `currentStepSpend`, `bookActiveAssignment`, `unbookAssignment`, `setCancelledAssignment`, `tryCandidateAt` (with no-time-travel guard), and `listRejectedSmallRoomsNote`
- `src/engine/repairBudget.ts` (118 lines) — extracted Phase 2 (`ROOM_DOWNSIZED_FOR_BUDGET` + `OVER_BUDGET` value-per-rupee pruning) and Phase 3 (opportunity recovery / reinstatement)
- `src/engine/repair.ts` (276 lines) — `runStepRepair` executing all 6 rungs in order (same-slot venue, 1-hop room chain swap, same-venue nearest slot, different upcoming slot + tightest venue, 1-event priority bump, clean cancellation)
- `src/engine/updates.ts` (295 lines) — `solveScenario` sequential orchestrator (Step A lock frozen events, Step B classify remaining, Step C `runStepRepair`, Step D exact 1:1 `disposition`/`changeLog`/`impact`, independent validation & rubric scoring)
- `src/engine/index.ts` (15 lines) — re-exports `repairState`, `repair`, and `updates`
- `scripts/check-data.ts` (66 lines) — runs `solveScenario` on all 3 samples and prints Step 0 and Final spend, remaining funds, active/cancelled counts, `VALID` status, and score
- `tests/engine/demoCase.test.ts` (88 lines) — Official Demo Case Test 1 (`₹3,35,750` spend / `₹14,250` rem, `WS200` -> `V_220`, never `V_120`), Variant B (`S4`/`V_220`), and Variant C (clean cancel)
- `tests/engine/updates.test.ts` (112 lines) — `default-scenario.json` (< 100 ms, Day 1 locked, `E10` speaker cancel, `E21 -> V06`), `cascade-recovery.json` (1-hop swap `C3: V_220 -> V_120`, `C2: V_300 -> V_220`, `C5` cancel then reinstate), determinism/immutability/no-time-travel test
- `tests/engine/fuzzDeterminism.test.ts` (113 lines) — pure integer LCG fuzz suite generating **25** diverse multi-update crisis scenarios (zero `Math.random()`)
- `docs/reports/04-report.md` — this execution report

## Verification Output
- `npm run typecheck`: exit 0 (`tsc --noEmit`, 0 errors)
- `npm run lint`: exit 0 (`eslint . --max-warnings 0`, `eslint-plugin-security` + `no-console`, 0 errors, 0 warnings)
- `npm test`: exit 0 (12 test files passed, 54 tests passed in 551ms; LCG fuzz suite passed 25/25 multi-update scenarios with replay determinism)
- `npm run check-data`: exit 0
  - `default-scenario.json    | S0: 30/30 spend=₹4,80,300 rem=₹19,700 VALID 99/100 | Final(S3): 23 act/7 cxl spend=₹3,35,900 rem=₹14,100 VALID 91/100`
  - `demo-case.json           | S0: 6/6 spend=₹4,63,250 rem=₹36,750 VALID 97/100 | Final(S2): 5 act/1 cxl spend=₹3,35,750 rem=₹14,250 VALID 97/100`
  - `cascade-recovery.json    | S0: 5/5 spend=₹2,84,750 rem=₹15,250 VALID 97/100 | Final(S3): 5 act/0 cxl spend=₹2,78,250 rem=₹26,750 VALID 97/100`
- `npm run build`: exit 0 (`tsc --noEmit && vite build`; `dist/index.html` 0.50 kB, `dist/assets/index-qo1cOQnD.css` 7.00 kB, `dist/assets/index-DTfzUA9e.js` 224.36 kB)
- `npm audit --omit=dev`: exit 0 (`found 0 vulnerabilities`)

## Notes / Edge Cases Observed
- **Demo Case Step 1 vs Step 2 ordering:** When `U1` cuts budget by 30% (`₹5,00,000 -> ₹3,50,000`), Phase 2a immediately downsizes `WS200` from `V_300` (`₹12,000`) to `V_220` (`₹9,000`, `ROOM_DOWNSIZED_FOR_BUDGET`) and cancels `EV6` (`OVER_BUDGET`), landing immediately at `₹3,35,750` spend / `₹14,250` remaining. Added `listRejectedSmallRoomsNote` to Phase 2a's reason string so the `WS200` log explicitly records rejecting `V_120 (cap 120)`. When `U2` closes `V_300`, `WS200` is already in `V_220` at `S3` so Step 2 leaves it untouched.
- **Demo Variant B & C test slot ranges:** Because `U2` executes at `atSlotId: 'S2'`, `S2` itself is an upcoming slot (`S2.index >= clock.index`). Variant B therefore closes `V_220` in `['S2', 'S3']` (forcing `WS200` to `S4 / V_220`), and Variant C closes `['V_300', 'V_220', 'V_MAIN']` in `['S2', 'S3', 'S4']` (forcing clean cancellation with `cost.total === 0`).
- **Orchestrator review note — `E29` in `default-scenario.json` (`priority / savings` vs headline `priority 10`):** Prompt 04 Phase 2b specifies pruning by lowest `event.priority / savings`. On `default-scenario.json` Step 3 (`U3`), `E29` (p10, `INR 37,600`) has ratio `10 / 37600 = 0.000266`, which is lower than smaller p4–p6 events (`E17`, `E19`, `E23`, `E25`, `E27`), so the greedy knapsack formula cancels `E20, E24, E26, E28, E29, E30` (preserving **23/30** active events and scoring **91/100**), whereas strict `priority ASC` pruning would keep `E29` alive but cancel 9 events (20/30 active, lower priority-survival ratio). Kept the literal `priority / savings` rule in `repairBudget.ts` and flagged here so the Orchestrator can confirm or adjust in `p04-review`.
- Every `.ts` file added/modified is strictly under 300 lines (largest: `src/engine/updates.ts` at 295 lines). Zero `Math.random()`, zero `console.log` in `src/`, zero `any`.
