# Phase 8 · Crisis Manager judge rehearsal

The follow-up rechecks the [request limit and missed recoveries](25-report.md). The original findings and measurements below describe the build audited at the time.

**20 December 2026 · Hold release approval.** A signed-out judge could run a fresh case. A sustained local judging run lost 40 of 100 responses under default settings. A separate scheduling comparison found 17 final schedules with an avoidable cancellation under the same history. No independent 96+ score has been established.

## What a judge should try first

1. Open the [live demo](https://crisis-manager-six.vercel.app/) while signed out. On the default plan, step 2 moves E25 from V07 to V06. Step 3 has 16 completed, 8 scheduled and 6 cancelled, with ₹3,48,800 spent and ₹1,200 remaining.
2. Import [the two-for-three recovery case](phase8/R1-L-0-10.json) as a new plan. At step 3 the app retains 22 for ₹2,93,200. The [alternative schedule](phase8/R1-L-0-10-alternative.json) keeps 23 for ₹2,94,600 under ₹2,95,000. It exchanges E4 and E21 for E8, E28 and E29. Retained priority drops from 158 to 149. The selected contest objective ranks event count first. This is the lowest completion ratio in the panel.
3. Import [the workshop and budget case](phase8/R2-Q-3-5.json). The supplied file ends at step 3 to isolate the miss. The app keeps 26 for ₹3,23,600. The [alternative](phase8/R2-Q-3-5-alternative.json) keeps 27 for ₹3,29,700 under ₹3,30,000 by exchanging E7 for E2 and E17 and rearranging rooms. The full panel has a later budget increase. The app also had a ₹7,600 saving available at step 3 at its own count and at least its own priority.
4. For the 200-person workshop, use [the original sample](../../samples/demo-case.json) and [the 120-seat-only variant](../../tests/audit/inputs/12-no-fitting-room.json). The original already books the 220-seat venue at baseline, even in the [closure-first variant](../../tests/audit/inputs/11-closure-first.json). The closure does not cause a new move. The small-room variant cancels the workshop.

Alternative files are evidence with room, crew, slot and cost for each retained event. Load the corresponding input file into the app.

## Release findings and retest order

| Priority | Evidence | Repair and acceptance check |
|---|---|---|
| 1 · Judging throughput | [Klymb’s FAQ](https://www.klymb.ai/hackathons/klymb-vibe-code) allows up to 100 sequential requests, with a 30-second limit per case. The [default configuration](../../api/_lib/env.ts) allows 60 in 60 seconds. A single local handler answered requests 1–60 and returned 429 on 61–100. Live pacing and configuration are unknown. | Give the solve endpoint a dedicated bounded allowance covering a complete judging batch. Keep account and other service limits separate. Recheck 100 sequential sample requests on one isolated instance, with every output correct within 30 seconds. |
| 2 · Schedule quality | [Full-size search](../../src/engine/budgetOptimizer.ts) uses a heuristic. The small exact solver only applies with at most six events and six volunteers. A valid result with limitReached false can still miss a recovery. | Add a bounded search over two dropped incumbents, three rejected candidates and room reassignments. For fixed slots use the reference subset method. Keep history frozen. Retest both examples, then all 42 missed steps and fresh cases. |
| 3 · Deployment and evidence | Anonymous clone of [main at 0bdfbe0](https://github.com/meethjain09/Crisis-Manager/commit/0bdfbe05947121ca17d28670dad770296c1f23f3) built the same entry JS and CSS filenames as the live URL. Local dashboard motion and the review additions are newer. Public README numbers and the older deployment claim were stale at review time. | After approval, record the actual deployed revision, compare assets, repeat a signed-out import and downloads, then confirm the API matches. Publication and submission remain separate. |
| 4 · Import fidelity | [Format A](../../src/engine/csvImport.ts) reads eleven positional event columns. An additional speakerId column with P1 was ignored. A P1 cancellation generated a warning and the talk stayed scheduled. Using the event ID cancelled the talk. | Use full JSON for linked speakers. Add explicit column mapping or block unsupported fields before applying a plan. Verify a speaker with two events and a misspelled ID. |
| 5 · Responsiveness | At 240 events, ten warm runs took 474.86 ms median and 490.02 ms worst in the repeat run. The UI solves synchronously. | Profile larger edits separately. Move long work off the UI thread and discard obsolete revisions if input stalls. |

## Measurements

The frozen local candidate included the pending animation work on top of 0bdfbe0. Rules 6.0, Windows x64, Ryzen 9 8940HX, Node 26.13.1. Lockfile SHA-256 dbea95a82542606ba28035f269b6f51aa82dc3f6f01a948046541f3a7fc51384. The initial non-Markdown file manifest digest was 1f41b72d4764902965bec3055f88b9705bd89b3514be3fee979c7c24e3ee35ee. The original manifest and snapshot were kept separately. Review scripts, tests and documentation were then added. No scheduling changes were made during grading.

- Main suite passed 192/192, audit suite 169/169. These overlap. Type checking, lint, sample checks and production build passed. Rollup reported two Zod annotation warnings. The audit includes 500 small exact problems with four snapshots each, 270 venue pairs and timings, and public interruption, approvals, malformed input and export checks.
- Two internal rounds each used 50 full-size cases and 20 browser cases. All 700 snapshots passed the corrected checker and full replay equalled the corresponding prefixes. Four first-run log flags came from an audit error. A genuine attendance-only change had been excluded when room, staff and cost stayed fixed. A failing test reproduced it. The corrected checker also rejects an altered amount or missing log. All cases were rerun.
- All 140 local API outputs matched the engine in four separate panels with fresh handlers. This isolates output parity from the single-instance throughput failure. The 40 local browser imports matched four headline figures across 200 steps. All 40 downloaded result files matched the expected snapshots. Step changes through two rendered frames took 15.2 ms at p95 and 191.6 ms worst on the frozen build. After adding the review files the generated assets changed. A second pass on index-DqsD7Z7U.js repeated all 200 checks with 11.9 ms at p95 and 200.9 ms worst. A manual budget edit, mobile reflow and two CSV downloads were sampled.
- On Vercel, the signed-out local demo handled one new case, four steps, a budget edit, mobile reflow and JSON and CSV downloads. One ordinary POST of the default festival returned 200, four snapshots, rules 6.0 and ₹3,48,800. No stress traffic was sent to production.
- The extended seeded run included 1,000 scenarios and 4,526 snapshots. All 122 over-budget snapshots across 76 scenarios showed a deficit equal to unavoidable charges under the locked-history policy. No other checker flags remained.

### Recovery quality

Each family had 28 cases. The two comparisons ask different questions. The first freezes the app’s actual past at each step. The second lets a reference schedule make its own decisions from opening without seeing future updates.

| Family | Cases with a miss at any step | Steps missing an event | Final misses with app history | Final misses vs sequential reference |
|---|---:|---:|---:|---:|
| Ordinary disruptions | 5 | 5 | 5 | 5 |
| Partial closure and staff availability | 7 | 8 | 1 | 6 |
| Overhead and budget changes | 15 | 18 | 6 | 7 |
| Workshop and recovery | 6 | 8 | 2 | 2 |
| Aliases, order and attendance | 3 | 3 | 3 | 3 |
| Total | 36 | 42 | 17 | 23 |

Each count miss was one event. The app lost priority at equal final count in seven cases. Across all steps, 322 had a cheaper feasible solution at the same count and at least the same priority. See [case results](phase8/measurements.csv). The misses column lists step numbers under the app’s history. The alternative schedules were checked against capacities, staff, slot bounds, closure and cancellation history and recalculated costs.

The reference enumerates event subsets for each slot, allocates the cheapest suitable rooms largest audience first and combines slot choices by count, priority and minimum spend. Room prices were cross-checked by exhaustive assignment on ten small groups. The generated cases have fixed single-slot starts, distinct speakers and interchangeable staff without binding cross-slot caps. The second round changes timetable and roster structure. These deliberately restricted cases cannot prove optimality for flexible starts, overlapping intervals, scarce skills or restarts. The separate public and randomized suites add coverage there.

### Scoring limits

These figures use the approved practice formulas. Klymb publishes weights and does not specify these exact denominators for Crisis Manager.

| Internal panel | Completion /30 | Budget /20 | Achievable recovery /10 |
|---|---:|---:|---:|
| Round 1 qualifying | 29.907 | 19.985 | 9.985 |
| Round 1 browser | 29.566 | 19.980 | 9.961 |
| Round 2 qualifying | 29.788 | 19.983 | 9.965 |
| Round 2 browser | 29.824 | 19.985 | 9.964 |

Completion assumes the final feasible bookings run to festival close. Across 140 cases this averaged 29.804/30 against the sequential reference. Counting retained events out of the original 30 instead yields 26.493/30. Counting only events completed by the final update yields 11.936/30. Capped priority retention against the reference gives 29.975/30. These are different interpretations, so the denominator matters.

**Reviewer opinion on the submitted experience** — Product judgment 9/10 for clear recovery and accounting with an unclear workshop demonstration. Prompting 8/10 for concrete decisions and testing, with the latest work missing from the public log. Polish and deployment 7/10 for a working live walkthrough with a different local candidate and a throughput risk. At 24/30, perfect automated marks would give 94/100. This is a subjective ceiling under those marks, not an official score.

Independent human marks, least possible changes at every tie, broad blind cases and exact deployed revision parity remain unverified. The rehearsal author knew the goals. A second independent reviewer must control fresh cases and mark them separately. Physical device, screen-reader, live cloud recovery across two clients and optional-provider failure checks are still outstanding. The 96+ goal remains unproven.

### Local timing

One warmup per group. Timing excludes input parsing, HTTP and rendering. The workload recreates the original eight group descriptions. Sample counts below 20 make the nearest-rank p95 the maximum. Every timed solve equalled its warmup and every warmup reported valid snapshots.

| Events / workload | Runs | Median ms | p95 ms | Worst ms |
|---|---:|---:|---:|---:|
| 30 | 100 | 2.38 | 4.06 | 5.43 |
| 60 | 50 | 5.06 | 6.40 | 7.22 |
| 120 | 30 | 31.21 | 56.49 | 59.09 |
| 240 | 10 | 474.86 | 490.02 | 490.02 |
| 30 with 30 updates | 30 | 8.87 | 10.32 | 10.97 |
| 30 dense | 30 | 2.19 | 2.60 | 3.27 |
| 60 dense | 15 | 5.23 | 6.47 | 6.47 |
| 120 dense | 10 | 52.06 | 53.29 | 53.29 |

The separate local batch returned 16/16 matching concurrent sample responses. The 45% pre-opening cut in the dense workload differs from the repository’s 120-event threshold fixture.

## Reproduce locally

Use Node 26.13.1 and the locked dependencies. Run from the repository root in this order. The stress script uses loopback servers and reports actual status codes. Inspect the sequential results even when the measurement script exits successfully.

```sh
npm ci
npm test
npm run test:audit
npm run check-data
npm run typecheck
npm run lint
npm run build
node --import tsx scripts/phase8/panel.mjs
node scripts/phase8/verify.mjs
node --import tsx scripts/phase8/api.mjs
node --import tsx scripts/phase8/classify.mjs
node --import tsx scripts/phase8/stress.mjs
```

The scripts write disposable evidence under `node_modules/.cache/phase8`. In `panels`, cases.json contains every input, records.json contains snapshots and both reference schedules, results.json gives per-step counts, priority and cost bounds, measurements.csv gives case summaries and api.json records response parity. To reproduce the browser review, use the 40 cases whose names contain `-L-`, import each into the local demo, compare every step to the corresponding record and download the full result at the last step. On the first case edit the starting cap to ₹5,10,000 and confirm baseline remaining funds rise by ₹10,000.

