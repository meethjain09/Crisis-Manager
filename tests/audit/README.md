# Verification history

The [Phase 8 review](../../docs/reports/24-report.md) records the latest totals and reproduction commands. Earlier sections preserve the results of the revisions tested at the time.

## Phase 1 verification baseline

The original scheduler passed 140 tests. The stricter acceptance run found 22 failing assertions, including one covering nine full-size scenarios. The same root cause can affect several assertions. These are known public regressions and cannot establish an independent contest score.

## Reproduce

Run from the project root after installing the locked dependencies.

| Command | Phase 1 result |
|---|---|
| `npm test` | 173 passed in 29 files, including 33 new controls and checks of the checker itself |
| `npm run test:audit` | 36 passed and 22 failed in 4 files. Exit code 1 exposes the outstanding requirements. |
| `npm run typecheck` and `npm run lint` | Both passed |
| `npm run check-data` | Three samples reproduced their prior results |
| `npm run build` | Passed. Rollup removed two misplaced Zod annotations. |

Run both test commands before release. The audit command includes the 33 new controls and adds 25 acceptance checks. The three passing acceptance checks are 02, 11 and 12. The default suite uses the existing Vitest pattern for test files. The [audit configuration](vitest.config.ts) also includes the spec files. No failing assertions are skipped or inverted in the audit.

To narrow a failure, run `npm run test:audit -- -t "case 4 "` or `npm run test:audit -- -t "45 room pairs"`. Read a diagnostic such as `1:shift cap:V` as step 1, a shift limit violation, volunteer V. Step 0 is the starting plan.

Baseline revision `e5c1620` on a clean main branch, Windows x64, AMD Ryzen 9 8940HX, Node 26.13.1 and Vitest 5.1.2. The Git blob ID of package-lock.json was `05fd7b7e1dba309cd4e72fb72c76c16bc7a86dcb`. No dependency or runtime changes were needed.

## Saved cases

All [15 inputs](inputs/) matched the original audit files as parsed JSON. [Replay controls](replay.test.ts) compare each valid input prefix with the corresponding snapshot. [Acceptance tests](acceptance.spec.ts) exercise the actual importer and solver. The independent [checker](check.ts) has no runtime imports from production.

| Case | Observed result | Expected result and starting point for investigation |
|---|---|---|
| 01, 03 | A 09:30 booking intersects a 09:00–10:00 closure. | Block all direct overlaps. The initial and added venue paths in `worldState.ts` copy closed IDs without the interval expansion used by case 02. |
| 02 | Passed. The closure update blocks the same overlap. | Keep this as the control. |
| 04 | E1 loses ₹150 and V gets A, B and C against a two-shift cap. | Preserve the worked slot when rebuilding assignments and usage in `updates.ts` and `repairState.ts`. |
| 05 | At step 2, E04 goes from ₹17,200 to ₹0. At step 3 it returns without approval. | Keep ₹8,000 plus ₹4,000 plus 3 × ₹200. Only ₹4,600 can be released. See the worked example below. |
| 06 | A completed event without a room is cancelled for ₹0. | Reject the missing room before planning. Supplying the room locks ₹1,150 and exposes a ₹150 deficit. See the baseline filter in `planner.ts`. |
| 07, 08 | The single string grants all shifts. The single update object vanishes. | Report the bad field. In `normalize.ts` the list conversions fall back to all slots or no updates. Corrected lists restrict the shift and apply one 30% cut. |
| 09 | Summary says ₹3,50,000. Effective budget is ₹2,00,000. | Include the result of both operations. Compare the budget and description branches in `worldState.ts`. |
| 10 | The ₹0 update restarts an interrupted event. | Keep it stopped with ₹150 paid. The per-update cancellation set is rebuilt before recovery in `repairBudget.ts`. |
| 11, 12 | Both passed. Four staff cover the 220-seat room. With only 120 seats the workshop is cancelled. | Preserve both controls and the original workshop demo. |
| 13 | A staff substitution is described as a move to the same room. | Describe staffing accurately. See same-slot repair in `repair.ts`. |
| 14 | Spend increases ₹500 without a quantified explanation. | Explain the overhead change at the step level. Event-only changes in `updates.ts` cannot represent it alone. |
| 15 | Only E3 and E4 survive for ₹7,600. | E3 at A with V2, E2 at B with V0 and E4 at C with V1 fit Medium for ₹13,150. Check relocation during refill. |

## Ten additional failing checks

- **Recovery.** The default festival retains 23 after the sponsor cut. The separate schedule retaining 24 at ₹3,48,900 passed the checker with the original prefix. Review the priority guards in `budgetOneForTwo.ts`.
- **Venue pairs.** Nine of the 270 sequences below disagree with the independent calculations.
- **Rate change.** In a two-slot booking at a ₹1,000 fixed fee and ₹50 staffing per slot, a room price increase from ₹100 to ₹200 at the second slot leaves ₹1,300 displayed. The expected total is ₹1,400. The running assignment carries forward the full old cost in `updates.ts`.
- **Text import.** A leading byte order mark prevents parsing valid JSON.
- **Four offline language cases.** The parser withdraws the old ₹5 lakh amount, reads 1.5L as ₹2, removes an explicitly available volunteer and groups two different closure times. See amount suffixes, first-amount selection and clause handling in `localCrisisParser.ts`.
- **Two invalid drafts.** [Draft tests](draft.spec.tsx) run the real workspace hook and export modal. An empty event list and an unknown update slot both leave the three result download buttons enabled. The draft validation overlay applies only to the active snapshot in `useWorkspaceSolve.ts`. The modal also receives the unmodified solve result.

## Performance and reconciliation evidence

The three sample final spends were ₹3,35,900 for the default festival, ₹3,35,750 for the workshop and ₹2,78,250 for cascade recovery. In a separate local measurement, 100 default solves after one warmup took 1.33 ms median and 2.44 ms p95. Every output matched the warmup. The audit’s 270 solves including the input copy took 1.50 ms median and 2.59 ms p95 on the recorded run. These figures exclude rendering, HTTP and checker time.

The venue sweep uses all 45 room pairs at six clock combinations. All 1,080 snapshots were checked. All 270 final counts and totals matched the archived sweep, and repeated solves matched exactly. Nine cases failed when V06 closed at D1S3 during E04.

- Four cases reinstated E04 without approval. Their final figures already include the fixed fee once. Keeping those assignments for comparison adds the missing ₹4,600 worked slot. The V01 and V06 case moves from ₹3,48,700 to ₹3,53,300.
- Five kept it cancelled. Their totals omit both the fixed fee and the worked slot. Add ₹12,600 to each for comparison. In the V04 and V06 case, ₹3,44,300 becomes ₹3,56,900.
- All nine cross ₹3,50,000 under the agreed first-start fee policy. The earlier slot-only audit found six. These calculations hold the submitted assignments constant to expose the discrepancy. A corrected planner must replan without assuming restart approval.

## Limits and next use

The checker covers canonical, ordered festival inputs. It independently reconstructs time, direct overlaps, worked shifts, charged and future slots, costs, status, resource counts and change records. [Checker tests](check.test.ts) exercise deliberately wrong outputs, valid alternatives and adjacent bookings. It flags an over-budget snapshot even when the app correctly reports a deficit. The caller must verify whether that deficit is unavoidable.

Malformed inputs, natural-language intent and export controls have dedicated tests. The checker does not prove optimality or grade arbitrary prose. The Phase 1 schema had no restart approval record. Phase 4 adds ordered approvals and independent checks for the paid amount and the terms of a restart. Run the acceptance suite through subsequent phases until all checks pass. Keep the later blind test sets separate.

## Phase 2 result

Phase 2 fixes strict list-shape validation, leading-BOM JSON parsing, offline text handling for budget targets and lakh shorthand, volunteer availability wording, closure-to-slot pairing, and common negated action phrases. The parser scans are bounded by sanitized input length and avoid unsafe regular expressions. The new [Phase 2 regression tests](phase2.spec.ts) pass 18/18.

Current verification: `npm test` passes 173/173, typecheck and lint pass, `check-data` reproduces the three sample outputs, and the production build succeeds. The 270-solve venue sweep completes with a recorded median of 1.46 ms and p95 of 2.53 ms including input copies.

At the Phase 2 checkpoint the full audit passed 61/76 assertions and failed 15. Outstanding failures covered venue-closure replay (cases 01/03), shift caps and cost/restart accounting (04/05/10), missing-room validation (06), budget summary consistency (09), change explanations (13/14), recovery quality (15 and the default 24-event target), nine sequences in the venue-pair sweep, partial re-pricing, and two invalid-draft download states.

## Phase 3 scheduling verification

Run `npm run test:audit -- tests/audit/phase3.spec.ts` for the [31 scheduling checks](phase3.spec.ts). All passed. The main suite passed 173/173. Typecheck, lint, production build and the three sample checks passed.

Cases 01–03 now block direct overlaps and preserve adjacent slots. Case 06 rejects a missing historical room. With the room supplied, the locked cost is ₹1,150 and the deficit is ₹150. Case 04 now enforces the shift limit but still loses ₹150 in the cancellation accounting. A volunteer released partway through a slot can take a new shift starting at release if their limit permits it.

The full audit passed 98/107 checks. Nine remain open across interrupted bookings (04, 05, 10), the venue sweep, rate changes, recovery (15 and the default festival), and two draft exports. Nine of the 270 venue sequences still fail independent reconciliation. The default retains 16 completed and 7 scheduled. These figures include earlier edits to cases 09, 13 and 14. They cannot establish a contest score.

## Phase 4 accounting and restarts

Run `npm run test:audit -- tests/audit/phase4.spec.ts tests/audit/phase4-ui.spec.tsx` for engine and workspace checks. Run `npm test -- tests/api/solveEndpoint.test.ts` for HTTP replay. The [accounting tests](phase4.spec.ts) include 120 deterministic sequences with prices, speaker or venue loss, shift caps and approval decisions. The [workspace tests](phase4-ui.spec.tsx) use local demo storage in jsdom.

The effective clock never goes backwards. A slot starting exactly at the clock is still open to changes. A slot ending then is finished. A started slot incurs the entire room and staffing charge at its original rates, including a slot interrupted midway. Each attempt records its worked shifts and stop time. Only the first start incurs the fixed fee.

Amounts are whole rupees. For a budget revision, set the new amount if given, apply the signed percentage, round the adjusted cap to the nearest rupee with half rupees rounded up, then add the signed amount. For a withdrawal, round the percentage cut from the preceding cap and deduct it and any stated amount once. Floor the final cap at zero. Negative remaining funds stay visible.

- Incurred spend includes current fixed overhead, charged attempts and declared pre-start cancellation amounts. A reinstated event keeps the part of its cancellation amount included in the original fee as a paid deposit. A larger cancellation-only charge applies while cancelled. A later fee reduction cannot refund the paid deposit.
- Still booked covers the rest of projected spend. Locked spend is a separate view of completed and running bookings. The commitment deficit covers incurred spend plus locked future costs above the cap.
- Case 05 retains ₹12,600 for E04 and frees ₹4,600. Case 10 keeps ₹150 incurred through the zero adjustment. Approving the restart adds ₹300 booked. A later clock after both slots gives ₹450 incurred and one completion.

On the latest valid step, use **Charges and restarts** to preview, decline or approve. Previews search free resources only. Declining leaves the scenario unchanged. For API replay, take the proposal from `result.final.restartProposals` and append an update with a new unique `id`, `type` set to `RESTART_APPROVE`, `atSlotId` set to the current clock and the unchanged `proposal`. Submit the whole scenario to `/api/solve`. A stale or repeated decision cannot book another attempt. Review the latest proposal if terms change. A subsequent interruption needs fresh approval.
