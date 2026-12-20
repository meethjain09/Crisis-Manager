# Crisis Manager AI usage log

## What the team decided

We asked AI to turn our scheduling rules into code and tests. We chose to keep as many feasible events as possible, charge each started slot in full, charge the fixed event fee once, and require approval before restarting an interrupted event. A deterministic TypeScript solver computes placements and charges. The app uses AI for optional disruption parsing and briefings. [Architecture](ARCHITECTURE.md)

## How a test changed the AI’s first fix

**The failure.** A venue closure moved a talk from S1 to S3. At S2, its audience grew from 100 to 180. The solver reported 180, but the dashboard and CSV still showed 100. They used the original start time and treated the talk as finished.

**What we asked the coding agent to prove.** Prompt 22 required a failing test first. Earlier snapshots had to keep 100, the new snapshot and CSV had to show 180, and a talk that really had finished had to retain its original count. [Original prompt](docs/prompts/22-view-export-parity-and-tamper-detection.md)

**What we corrected.** The first fix reused saved attendance for running events too. An earlier test caught the risk of leaving 190 people in a 150-seat room. We restricted that rule to completed events and rechecked running events against current attendance. The four Prompt 22 tests passed after the fixes. [Test report](docs/reports/22-report.md), [capacity check](tests/engine/physicalTimeAndRunningRecheck.test.ts), [CSV and replay checks](tests/engine/viewExportParityAndTamper.test.ts)

## What testing changed

| Finding | What we changed | Evidence |
| --- | --- | --- |
| The review checker flagged a valid attendance change when the room, staff and cost stayed the same. | We reproduced the mismatch, fixed the checker and verified that it still caught a missing log entry and an incorrect attendance value. | [Audit findings and rerun](docs/reports/24-report.md#measurements) |
| The planner missed achievable recoveries in fixed-start cases. | We added a bounded search for alternate sets of events and compatible rooms. The search ranks event count, then priority, then spend. | Two saved cases retained **23 vs. 22** and **27 vs. 26** events. [Regression tests](tests/audit/phase8Recovery.spec.ts), [panel results](docs/reports/25-report.md) |
| One local solve handler rejected its last 40 requests in a 100-request batch. | We gave the solve endpoint its own configurable limit. | **100 of 100** sequential requests succeeded in the local rerun. [API regression](tests/api/solveEndpoint.test.ts), [measurements](docs/reports/25-report.md) |
| CSV import dropped the speaker ID and left upcoming talks booked. | We added the optional speaker column and resolved event targets after reading all rows. | The regression checks two cancellations, a completed event that stays locked, and the HTTP result. [CSV regression](tests/engine/csvImport.test.ts) |

The saved recovery panel covers 140 internally generated fixed-start cases and 700 snapshots. It measures those cases and leaves open how the solver performs on unseen flexible schedules. [Reproduction commands](docs/reports/24-report.md#reproduce-locally), [method and limits](docs/reports/25-report.md)

## See the result

Open the live app and choose **Open local demo**. At U2, E25 moves from V07 to V06. At U3, the schedule has **16 completed and 8 upcoming events**, with **₹1,200 remaining**. Use **Import / Export** to download the full replay. For a separate case where no room fits, import the 120-seat-only fixture and check the 200-person workshop's cancellation. [Live app](https://crisis-manager-six.vercel.app/), [walkthrough](README.md), [120-seat-only fixture](tests/audit/inputs/12-no-fitting-room.json)

## Development record

In Antigravity, one agent drafted specifications and reviewed changes. A second agent implemented one specification at a time and ran the checks. We later used Codex for the release review. The entries below describe successive builds. Early scores came from an internal estimator that we removed in step 12. [Specifications](docs/prompts/), [reports](docs/reports/)

---

## 00 — Architecture & Forensic Problem Audit (Pre-Code Steering)
- **Goal:** Maximize score on automated qualifying test cases (50 pts), fresh live cases (20 pts), and the 100-pt per-case rubric (`30` completed events, `20` budget efficiency, `20` resource allocation, `20` adapting, `10` consistency; `0` credit for infeasible assignments).
- **Deliberate Steering Decisions:**
  1. **Rejected LLM-in-the-loop scheduling:** LLMs cannot guarantee hard constraint satisfaction or reproducibility across automated test runs. Designed a pure deterministic TypeScript solver + independent 19-rule validator; restricted Gemini (with NVIDIA NIM + local parser fallback) strictly to optional server-side natural-language disruption parsing and executive summaries.
  2. **Caught 8 Hidden Wordplay & Edge-Case Traps Before Coding:**
     - *Infeasible starting timetables:* Step 0 must repair conflicts/missing staff/budget overruns rather than assuming the input timetable is already valid.
     - *Sunk spend vs revised budget:* Completed events consume irreversible funds from the revised ₹3.5L budget (`remainingForUpcoming = revisedBudget - fixedOverhead - lockedSpend`).
     - *No time-travel repairs:* Sequential update processing with monotonic clock freeze; unlocked events can never relocate into past slots (`PAST_SLOT_ASSIGNMENT` check).
     - *Speaker time conflicts & multi-event speakers:* Added `SPEAKER_DOUBLE_BOOKED` and partial-slot vs full-festival speaker unavailability.
     - *1-hop room chain-swaps & room downsizing:* Frees a 220-seat room occupied by a `<=120` event (moving the small event to the 120-seat room so a 200-seat workshop fits) and downsizes oversized rooms before cancelling events for budget cuts.
     - *Dual unassigned volunteer reporting:* Reports both full-festival idle volunteers (`unassignedVolunteerIds`) and per-slot idle on-shift volunteers (`unassignedBySlot`).
     - *3-Way Consistency Invariant:* `changeLog` is computed via 1:1 snapshot assignment diff + causal metadata and verified against `totalSpend` so schedule, costs, and logs never drift.
  3. **Split Old Draft Prompt 01 Before Execution:** Replaced `01-scaffold-types-data.md` (which risked LLM truncation by asking the Writer to hand-author a 900-line 30-event JSON file alongside project scaffolding) with [`01-scaffold-contracts-core.md`](docs/prompts/01-scaffold-contracts-core.md) (scaffold + strict TS/ESLint/Tailwind Light+Dark + exact contracts + Zod schemas + slot/cost math) and moved deterministic sample generation + validator to Prompt 02.

---

## 01 — Scaffold, Strict Tooling, Domain Contracts, Schemas, Slot & Cost Math
- **Prompt:** [`docs/prompts/01-scaffold-contracts-core.md`](docs/prompts/01-scaffold-contracts-core.md) · **Report:** [`docs/reports/01-report.md`](docs/reports/01-report.md)
- **Tested:** Pulled `56ee97f` and ran `npm run typecheck`, `npm run lint`, `npm test` (21/21 passing), `npm run build`, and `npm audit --omit=dev`.
- **Revised (Orchestrator Audit):**
  1. `npm audit --omit=dev` flagged `zod <4.6.6` (`GHSA-mrhx-c7xc-m3w5`); upgraded immediately to `zod@^4.6.7` so production vulnerabilities = `0` before building downstream modules.
  2. Found `ScenarioSchema` checked `Update.atSlotId` against `Scenario.slots` but did not validate nested `slotIds` inside `VENUE_CLOSE`, `SPEAKER_CANCEL`, `VOLUNTEER_UNAVAILABLE`, `VENUE_ADD`, and `EVENT_ADD`. Split refinements into `src/engine/schemaRefinements.ts` (~180 lines each, well below 300-line cap) and added nested slot reference checks + regression test.

---

## 02 — WorldState Mutator, 19-Rule + 3-Way Consistency Validator, 100-Pt Scorer & Calibrated Samples
- **Prompt:** [`docs/prompts/02-validator-scorer-and-samples.md`](docs/prompts/02-validator-scorer-and-samples.md) · **Report:** [`docs/reports/02-report.md`](docs/reports/02-report.md)
- **Tested:** Pulled `020aa5f` and ran `npm run check-data`, `npm run typecheck`, `npm run lint`, `npm test` (34/34 passing), `npm run build`, and `npm audit`. Verified baseline calibration across all 3 samples (`default-scenario.json` ₹4,80,300 `99/100`; `demo-case.json` ₹4,63,250 `97/100`; `cascade-recovery.json` ₹2,84,750 `97/100`).
- **Revised (Orchestrator Audit & Security Standard Integration):**
  1. Installed `eslint-plugin-security@^3.0.1` (`0` vulnerabilities across full `npm audit`), enabled `security.configs.recommended`, `no-eval`, `no-implied-eval`, and `no-console: error` on `src/**` & `api/**`, and eliminated all 6 dynamic-indexing / non-literal-fs warnings using `.entries()`, `.at()`, `Reflect.get`/`Reflect.set`, and literal sample path switches (zero rule suppressions).
  2. Strengthened `validatorConsistency.ts` to also enforce `entry.from` parity against `prevSnapshot`, `entry.updateId === snapshot.updateId`, and duplicate `changeLog` entry rejection, with an added regression assertion in `validator.test.ts`.

---

## 03 — Linear Sanitizer, Scarcity-First Staffing, Step-0 Starting Planner & Lenient Judge Normalizer
- **Prompt:** [`docs/prompts/03-planner-staffing-normalizer.md`](docs/prompts/03-planner-staffing-normalizer.md) · **Report:** [`docs/reports/03-report.md`](docs/reports/03-report.md)
- **Tested:** Pulled `f47aea7` and ran all 6 local gates (`typecheck`, `lint` with `eslint-plugin-security` & `no-console`, `test` 47/47 passing in 310ms, `check-data` using `buildInitialPlan` directly, `build`, `npm audit --omit=dev` 0 vulnerabilities).
- **Revised:** Zero defects found; Writer cleanly split `plannerBudget.ts` and `normalizeHelpers.ts` under 280 lines and replaced unsafe regexes with linear `charCodeAt`/`endsWith` helpers.

---

## 04 — Sequential Disruption Engine, 6-Rung Repair Ladder, Demo Case & Fuzz Proof
- **Prompt:** [`docs/prompts/04-disruption-engine-and-demo-proof.md`](docs/prompts/04-disruption-engine-and-demo-proof.md) · **Report:** [`docs/reports/04-report.md`](docs/reports/04-report.md)
- **Tested:** Pulled `111cc44` and ran all 6 local gates (`typecheck`, `lint` 0 warnings, `test` 54/54 passing in 385ms incl. 25/25 LCG fuzz cases, `check-data` across all 3 scenarios, `build`, `npm audit --omit=dev` 0 vulnerabilities).
- **Revised / Reviewed:** Confirmed keeping greedy `priority / savings` budget pruning over naive `priority ASC` — preserves 23/30 events (`16` completed, `7` scheduled, `7` cancelled) on `default-scenario.json` after a 30% budget drop + 2 venue closures + speaker cancel, `WS200 -> V_220` at exact ₹3,35,750 spend on `demo-case.json`, and 1-hop chain swap + grant reinstatement on `cascade-recovery.json`. *(Historical note: the `91/100` and `97/100` figures cited in §02–§11 came from an internal proxy `src/engine/scorer.ts` that we deliberately removed in §12 (`8dfb76e`) so the application never self-scores against the judges' external rubric.)*

---

## 05 — Hardened Serverless API Pipeline (`/api/health`, `/api/solve`), Vite Dev Parity & `vercel.json`
- **Prompt:** [`docs/prompts/05-api-endpoints-and-dev-parity.md`](docs/prompts/05-api-endpoints-and-dev-parity.md) · **Report:** [`docs/reports/05-report.md`](docs/reports/05-report.md)
- **Tested:** Pulled `5b6b623` and ran all 6 local gates (`typecheck`, `lint` 0 warnings, `test` 64/64 passing in 557ms, `check-data`, `build` 453ms, `npm audit --omit=dev` 0 vulnerabilities). Verified 11 security headers, strict CORS 403 preflight, sliding-window rate limiter 429 + `Retry-After`, constant-time Bearer lockdown 401, 400/405/413 envelopes, and canary secret redaction.
- **Revised:** Zero defects found; zero extra runtime packages added.

---

## 06 — Simple Light + Dark Operational UI Workspace
- **Prompt:** [`docs/prompts/06-ui-light-dark-workspace.md`](docs/prompts/06-ui-light-dark-workspace.md) · **Report:** [`docs/reports/06-report.md`](docs/reports/06-report.md)
- **Tested:** Pulled `fac7eef` and ran all 6 local gates (`typecheck`, `lint` 0 warnings, `test` 64/64 passing, `check-data`, `build` 1.23s, `npm audit --omit=dev` 0 vulnerabilities). Verified skip-link, Light/Dark class toggle with Zod-validated `localStorage`, keyboard `←`/`→` stepping, 5 KPI cards, Schedule Table with inline diffs, Venue×Slot Grid, Volunteers View, Audit Rail, and `ValidationModal`.
- **Revised:** Zero defects found; planned `manualChunks` vendor splitting and `custom` preset option label for Prompt 07.

---

## 07 — JSON/CSV Import & Formula-Safe Export, Live Disruption Injector, API Drawer & UI/Theme Tests
- **Prompt:** [`docs/prompts/07-import-export-and-disruption-modal.md`](docs/prompts/07-import-export-and-disruption-modal.md) · **Report:** [`docs/reports/07-report.md`](docs/reports/07-report.md)
- **Tested:** Pulled `8c0661b`, ran `npm install` (devDeps `jsdom` + `@testing-library/react` only), and passed all 6 local gates (`typecheck`, `lint` 0 warnings, `test` 70/70 passing, `check-data`, `build` 828ms with split `react-vendor` / `zod-vendor` / lazy modal chunks, `npm audit` 0 vulnerabilities).
- **Revised:** Zero defects found; every `.ts`/`.tsx` file stays under 290 lines.

---

## 08 — Optional Server-Only AI Crisis Parser & Executive Briefing (Gemini -> NVIDIA NIM -> Offline Fallback)
- **Prompt:** [`docs/prompts/08-optional-ai-crisis-layer.md`](docs/prompts/08-optional-ai-crisis-layer.md) · **Report:** [`docs/reports/08-report.md`](docs/reports/08-report.md)
- **Tested:** Pulled `8edbb11`, ran all 6 local gates (`typecheck`, `lint` 0 warnings, `test` 74/74 passing, `check-data`, `build` 820ms, `npm audit --omit=dev` 0 vulnerabilities), AND smoke-tested the live Vercel deployment (`https://crisis-manager-six.vercel.app/`).
- **Revised (Live Vercel Smoke-Test Catch):**
  - Live SPA returned `200 OK` with `X-Frame-Options: DENY`, while `/api/health` and `/api/solve` returned Vercel `FUNCTION_INVOCATION_FAILED` because `package.json` sets `"type": "module"` and Node ESM on Vercel requires explicit `.js` extensions on relative imports across `api/` and `src/engine/`.
  - Added `.js` extensions to all relative imports in `api/**/*.ts` and `src/engine/**/*.ts`, verified all 74 tests + `typecheck` + `lint` + `build` green locally, and pushed for live Vercel re-verification.

---

## 09 — Automated Security & Quality Audit Suite (`securityAudit.test.ts`) + Judge-Ready `README.md`
- **Prompt:** [`docs/prompts/09-final-audit-and-docs.md`](docs/prompts/09-final-audit-and-docs.md) · **Report:** [`docs/reports/09-report.md`](docs/reports/09-report.md)
- **Tested:** Pulled `8a5005f` and ran all 6 local gates (`typecheck`, `lint` 0 warnings with `eslint-plugin-security`, `test` **81/81 passing** across 17 test files including 7/7 automated security & quality audit checks, `check-data`, `build` 847ms, `npm audit --omit=dev` 0 vulnerabilities). Verified live Vercel production endpoints:
  - `GET https://crisis-manager-six.vercel.app/` -> `200 OK`, `X-Frame-Options: DENY`.
  - `GET https://crisis-manager-six.vercel.app/api/health` -> `200 OK`, `engine: "deterministic"`, `aiConfigured: { gemini: true, nvidiaNim: true }`, all 11 security headers & `X-Request-Id`.
  - `POST https://crisis-manager-six.vercel.app/api/solve` with `samples/demo-case.json` -> `200 OK`, `totalSpend: 335750`, `remainingFunds: 14250`, `valid: true`, `score: 97/100`, `WS200` placed in `S3 / V_220`.
- **Revised (Live Vercel Malformed-Body Catch):** Wrapped `Reflect.get(req, 'body')` in `api/_lib/security.ts` inside `try/catch` so Vercel's lazy `req.body` getter maps malformed JSON strictly to `400 BAD_REQUEST` instead of `500 INTERNAL_ERROR`.

---

## 10 — NVIDIA NIM-First AI Failover + Full CSV Scenario Upload / Paste
- **Goal:** Prioritize NVIDIA NIM before Gemini on optional AI endpoints (`NVIDIA NIM -> Gemini -> Offline`), and enable judges to upload or paste fresh test cases as **CSV** (both full multi-section CSV and flat events timetable CSV) alongside JSON.
- **Prompt:** [`docs/prompts/10-nim-first-and-csv-import.md`](docs/prompts/10-nim-first-and-csv-import.md) · **Report:** [`docs/reports/10-report.md`](docs/reports/10-report.md)
- **Tested:** Pulled `4b820dc` and ran all 6 local gates (`typecheck`, `lint` 0 warnings, `test` **86/86 passing** across 18 test files in 1.85s, `check-data`, `build` 795ms, `npm audit --omit=dev` 0 vulnerabilities). Verified NIM runs first (`calls === 1`) and fails over to Gemini on `503`, plus full & flat CSV import in UI and `POST /api/solve`.
- **Revised:** Zero defects found; Writer cleanly extracted `csvFlatFormat.ts` and `ImportTabPanel.tsx` under 250 lines each.

---

## 11 — Non-Hardcoded Quick-Form Scenario Editor & Accessibility Polish
- **Goal:** Ensure Budget, Attendees, Operating Costs, Time Slots, Venues, Events, and Volunteer Shifts default to the problem statement values yet remain 100% live-editable via a clean, lazy-loaded `Edit Scenario` tab, plus final ARIA `tabpanel`/`progressbar` polish and `README.md` sync.
- **Prompt:** [`docs/prompts/11-interactive-scenario-editor-and-a11y-polish.md`](docs/prompts/11-interactive-scenario-editor-and-a11y-polish.md) · **Report:** [`docs/reports/11-report.md`](docs/reports/11-report.md)
- **Tested:** Pulled `4b401b9`, passed all 6 local gates (`typecheck`, `lint` 0 warnings, `test` **90/90 passing** across 19 test files in 1.91s, `check-data`, `build` 834ms with lazy `ScenarioEditorView` 22.9 kB, `npm audit --omit=dev` 0 vulnerabilities), and verified all 4 live Vercel production endpoints (`/api/health` 200, `POST /api/solve` JSON Demo Case `97/100`, `POST /api/solve` CSV `100/100`, and `POST /api/ai/parse-disruption` 200).
- **Revised:** Zero defects found; ready for final Klymb AI Hackathon 2026 submission.

---

## 12 — Remove 100-Pt Judge Rubric, Centralize Defaults, Fix Cancellation Reason & Remove Artificial UI Caps
- **Goal:** Strip meta judge scoring rubric out of the product, preserve original cancellation causes across steps, centralize all constants/defaults in `src/engine/defaults.ts`, remove artificial UI caps/hardcoded IDs, and make flat CSV defaults user-editable.
- **Prompt:** [`docs/prompts/12-remove-rubric-centralize-defaults-and-bugfixes.md`](docs/prompts/12-remove-rubric-centralize-defaults-and-bugfixes.md) · **Report:** [`docs/reports/12-report.md`](docs/reports/12-report.md)
- **Tested:** Pulled `8dfb76e` and passed all 6 local gates (`typecheck`, `lint` 0 warnings, `test` **88/88 passing** across 18 test files in 2.55s, `check-data`, `build` 879ms, `npm audit --omit=dev` 0 vulnerabilities). Verified zero remaining rubric/score references, centralized `src/engine/defaults.ts`, `SPEAKER_CANCELLED` reason preservation test, dynamic day-shifts, and user-editable CSV defaults.
- **Revised:** Zero defects found; net -45 lines across codebase.

---

## 13 — Multi-User PBKDF2 Login System, Per-User Scenario Workspaces & `+ New Plan` Wizard
- **Goal:** Add secure multi-user Sign-Up / Sign-In (`PBKDF2-HMAC-SHA256`, 100k iterations, 16B CSPRNG salt, constant-time compare, zero wrong-password bypass) plus a 1-click Demo Workspace for evaluators, per-user isolated multi-scenario storage (`College Tech Fest`, `Cultural Event`, etc.), and a `+ New Plan` creation wizard pre-filled with safe defaults.
- **Prompt:** [`docs/prompts/13-multiuser-auth-and-scenario-workspaces.md`](docs/prompts/13-multiuser-auth-and-scenario-workspaces.md) · **Report:** [`docs/reports/13-report.md`](docs/reports/13-report.md)
- **Tested:** Pulled `28f0118` and passed all 6 local gates (`typecheck`, `lint` 0 warnings, `test` **94/94 passing** across 19 test files in 2.06s, `check-data`, `build` 849ms with lazy `CreatePlanModal` 6.2 kB, `npm audit --omit=dev` 0 vulnerabilities). Verified unique-salt PBKDF2 hashing, wrong-password rejection, duplicate-email rejection, strict per-user plan isolation, and `+ New Plan` wizard creation.
- **Revised:** Zero defects found; every file strictly under 300 lines.

---

## 14 — Calm, Decluttered Light + Dark UI Redesign & Final Audit
- **Goal:** Remove visual clutter and cramped 8/4 permanent split rail: sleek single-row header, compact step bar, 3 clean summary cards (Budget, Events, Status), full-width workspace tabs (`Schedule`, `Venue Grid`, `Changes`, `Volunteers`, `Edit Setup`) with expandable event row details, and synced `README.md`.
- **Prompt:** [`docs/prompts/14-decluttered-ui-redesign-and-final-audit.md`](docs/prompts/14-decluttered-ui-redesign-and-final-audit.md) · **Report:** [`docs/reports/14-report.md`](docs/reports/14-report.md)
- **Tested:** Pulled `bfb800e`, passed all 6 local gates (`typecheck`, `lint` 0 warnings, `test` **95/95 passing** across 19 test files in 2.01s, `check-data`, `build` 879ms with main JS shrunk `146.5 -> 144.6 kB`, `npm audit --omit=dev` 0 vulnerabilities), and verified live Vercel production (`GET /` 200 `X-Frame-Options: DENY`, `GET /api/health` 200, `POST /api/solve` Demo Case 200 `spend=335750 valid=true`).
- **Revised:** Zero defects found; ready for final Klymb AI Hackathon 2026 submission.

---

## 15 — Server-Only Supabase Cloud Storage Schema & Auth/Sync API Proxy
- **Goal:** Enable cross-device registered user accounts and scenario plan persistence using Supabase Postgres without exposing client-side keys or adding npm dependencies, while strictly isolating the Demo Workspace to browser `localStorage` only.
- **Prompt:** [`docs/prompts/15-supabase-cloud-api-and-schema.md`](docs/prompts/15-supabase-cloud-api-and-schema.md) · **Report:** [`docs/reports/15-report.md`](docs/reports/15-report.md)
- **Tested:** Pulled `8c9fa07` and passed all 6 local gates (`typecheck`, `lint` 0 warnings, `test` **99/99 passing** across 20 test files in 2.49s, `check-data`, `build` 888ms, `npm audit --omit=dev` 0 vulnerabilities). Verified default-deny RLS SQL (`docs/supabase-schema.sql`), HMAC-SHA256 `timingSafeEqual` session tokens blocking `demo-workspace` (`403`), PBKDF2 password verification, LWW merge + tombstones (`limit <= 50`), and graceful `503` when Supabase is unconfigured/unreachable.
- **Revised:** Zero defects found; Writer also reused existing ASCII `compareIds` to eliminate 15 ICU `localeCompare` calls under 20-worker parallel Vitest load without altering any test threshold or solver output.

---

## 16 — Hybrid Offline-First Client Sync, Cloud Auth Integration & Sync Status Pill
- **Goal:** Connect the browser SPA to `/api/auth/{signup,signin}` and `/api/plans/sync` with strict Demo Workspace local-only isolation (zero network calls), zero wrong-password bypass on `401`, offline-first `localStorage` queue + tombstones with automatic reconnect flush, and a calm sync status pill in `HeaderBar`.
- **Prompt:** [`docs/prompts/16-hybrid-offline-first-client-sync.md`](docs/prompts/16-hybrid-offline-first-client-sync.md) · **Report:** [`docs/reports/16-report.md`](docs/reports/16-report.md)
- **Tested:** Pulled `3845493`, passed all 6 local gates (`typecheck`, `lint` 0 warnings, `test` **102/102 passing** across 20 test files in 2.00s, `check-data`, `build` 877ms with `sourcemap: false`, `npm audit --omit=dev` 0 vulnerabilities), and verified live Vercel `/api/health` (`200 OK`, `X-Frame-Options: DENY`, `cloudStorageConfigured` flag active).
- **Revised:** Zero defects found; every `.ts`/`.tsx` file stays strictly under 300 lines.

---

## Adversarial Audit & Concrete Counterexamples Where a Passing 102-Test Suite Hid Design Flaws (`23c3721` -> `3a72503`)

At commit `23c3721`, all `102/102` repository tests across `20` files passed (`0` lint warnings, `0` type errors). Running an adversarial evaluation harness (37 targeted checks, 135 venue-closure × budget-cut combinations, 300 exact-enumerated small festivals, storage-reload probes, and delayed-transport sync races) exposed five structural blind spots where passing tests had masked real failures — forcing concrete design revisions across Prompts 17–20:

1. **Counterexample 1 — Pre-Validator Input Mutation (`csv-120.csv`):**
   - *Failing input:* `WS200,Workshop,S1,R120,120,200,1,1000` (a 200-person workshop in an explicit 120-seat room).
   - *Why 102 passing tests missed it:* `csvFlatFormat.ts` computed `Math.max(existing.capacity, capacity ?? attendance)` and coerced `capacity = 200` *before* `solveScenario` and `validateSnapshot` ran. The solver and validator certified `VALID ✓` against the mutated 200-seat room while the equivalent JSON (`json-120.json`) cancelled `WS200`.
   - *Design revision (P17):* Banned attendance-driven capacity inflation (`explicitCap ?? defaultVenueCapacity`), rejected conflicting duplicate venue capacities/costs and slot times in flat CSV, fixed Format-A shift parsing when volunteer name is blank, rolled synthesized flat-CSV slots across 4 slots/day (`slotIdx / 4 + 1`) instead of repeating Day-1 `09:00` on the 5th slot, and hardened numeric/INR parsing (`normalizeStrict.ts`) so non-empty unparseable costs like `"TBD"` throw `400 SCHEMA_INVALID` instead of becoming `₹0`.
2. **Counterexample 2 — Slot-ID Conflict Checks vs Physical Time Intervals (`time-overlap.json`):**
   - *Failing input:* Two Day-1 slots `S1` (`09:00–10:30`) and `S2` (`10:00–11:00`) sharing Room `A`, Volunteer `P`, and Speaker `Q`.
   - *Why 102 passing tests missed it:* Existing tests used disjoint grid slots; conflict maps keyed strictly on `(resourceId, slotId)` pairs.
   - *Design revision (P17 — challenging naive global grid ban):* Instead of rejecting overlapping slot definitions globally (which would break legitimate multi-track festivals running staggered workshops in separate rooms), we enforced strict `00:00–23:59` `start < end` validation (`time-reversed` rejected) and precomputed a physical `[startMin, endMin)` interval-intersection map (`world.slotOverlaps`) enforced across every venue, volunteer, and speaker booking in both solver and validator (`time-overlap` -> `1` active, `time-adjacent` `10:00` boundary -> `2` active).
3. **Counterexample 3 — Premature Running-Event Lock Shortcut (`running-closure.json`):**
   - *Failing input:* A 2-slot workshop (`S2, S3`) in Room `A` receives a `delta: 0` budget update at `S2`, followed by `VENUE_CLOSE(A)` at `S2`.
   - *Why 102 passing tests missed it:* `getFrozenExpectedStatus` returned early whenever `prev.locked === true`, and `validator.ts` skipped resource checks on locked assignments — allowing an `in_progress` workshop to survive its room closing, its volunteer leaving, or its speaker cancelling in `S3`, while `eventsCompletedLocked` counted `in_progress` work as already completed.
   - *Design revision (P18):* Removed the `prev.locked` shortcut; every update re-verifies all remaining slots (`slot.index >= clockIdx`) of `in_progress` events against open rooms, available volunteers, and active speakers, interrupting uncontinuable work (`status: 'cancelled'`, charging `sunkCostOnCancel`) and counting only `status === 'completed'` in `eventsCompletedLocked`. Also kept pre-completed conflicting historical placements locked in their declared room (`completed-conflict` -> `valid: false` `CAPACITY`) and froze completed events' attendance/costs against retroactive `ATTENDANCE_CHANGE`/`COST_CHANGE` (`late-attendance`).
4. **Counterexample 4 — Intermediate Mutation Corrupting Published Savings Prose (`default-scenario` U2 -> U3):**
   - *Failing input:* Default 30-event scenario at `U3` (`30%` cut from `₹4,62,700` to `₹3,35,900`, actual reduction `₹1,26,800`).
   - *Why 102 passing tests missed it:* `validatorConsistency.ts` checked `totalSpend` and `from/to` placements, but `repairBudget.ts` downsized `E26` and `E30` by `₹500` each before pruning them and computed the cancellation prose from the temporary downsized cost (`₹17,900` and `₹14,900` instead of `₹18,400` and `₹15,400`), leaving `₹1,25,800` explained vs `₹1,26,800` actual (`₹1,000` missing).
   - *Design revision (P18):* Built `src/engine/stepAccounting.ts` to derive every `ChangeLogEntry`'s `costBefore`, `costAfter`, `costDelta`, `action`, and rupee prose strictly from consecutive published snapshots (`sum(costDelta) + overheadDelta === spendDelta`), and upgraded `validatorConsistency.ts` so tampering with `action`, `impact`, `reason`, or `cost` is independently flagged (`4/4` probes).
5. **Counterexample 5 — Array-Wide Storage Parse & Unversioned Sync Ack (`ui-review.mjs` & `sync-review.mjs`):**
   - *Failing input:* Editing Plan B's first slot to Day 2 (while Slot 2 is Day 1) and reloading; or editing budget `430000 -> 420000` while an older `430000` `/api/plans/sync` request is in flight.
   - *Why 102 passing tests missed it:* Unit tests saved valid plans and mocked synchronous responses. `scenarioStore.ts` parsed the entire `StoredScenarioPlan[]` array with one `z.array(...)` call (wiping all 4 plans back to 3 default presets when 1 plan failed refinement!), and `syncManager.ts` cleared `pendingSyncIds` unconditionally when the older HTTP response resolved.
   - *Design revision (P19):* Validated each stored plan entry independently, isolated invalid live edits into `planDraftStore.ts` (`useWorkspaceSolve.ts` surfaces immediate `INVALID` violations without overwriting the last valid saved plan), added an import preview + `"Import as New Plan"` workflow disclosing synthesized CSV fields before commit, and added monotonic per-plan local revision counters in `syncManager.ts` so delayed responses never clobber newer local edits or tombstones and automatically chain a follow-up sync.

---

## 17 — Track 1: Import Fidelity, Strict Numeric Boundaries, Sequential References & Physical Time-Overlap Enforcement
- **Prompt:** [`docs/prompts/17-import-fidelity-and-time-overlaps.md`](docs/prompts/17-import-fidelity-and-time-overlaps.md) · **Report:** [`docs/reports/17-report.md`](docs/reports/17-report.md)
- **Tested:** Wrote failing regression suite `tests/engine/importAndTimeFidelity.test.ts` first (`8` failing cases reproduced), implemented fixes (`5d612bc`), and ran all 6 repo gates (`110/110` tests) + `kit/judge.mjs` (`19/37 -> 27/37`) + `kit/api-review.mjs`.
- **Verified Outcomes:** `csv-120` preserves `capacity: 120` (`0` active, `valid: true`), `csv-fifth-slot` rolls `S5` to Day 2 `09:00–11:00`, `csv-shift` keeps `VOL` on `['S2']`, `json-invalid-cost` & `unknown-room` reject with `400`, `time-reversed` (`10:00–09:00`) rejects, `time-overlap` schedules `1` active with zero overlap, and `time-adjacent` (`09:00–10:00` + `10:00–11:00`) schedules `2` active.

---

## 18 — Track 2: Running-Event Interruption, Historical Immutability, Exact Rupee Snapshot Accounting & Recovery Optimization
- **Prompt:** [`docs/prompts/18-running-locks-history-and-accounting.md`](docs/prompts/18-running-locks-history-and-accounting.md) · **Report:** [`docs/reports/18-report.md`](docs/reports/18-report.md)
- **Tested:** Wrote failing regression suite `tests/engine/locksAccountingAndRecovery.test.ts` first, implemented fixes (`d5fab64`), and ran all 6 repo gates (`116/116` tests) + `kit/judge.mjs`.
- **Deliberate Tradeoff Decision (Priority-Non-Decreasing 1-for-2 Exchange):** Added Step-0 1-hop room swaps, cross-slot cheaper relocation before pruning, post-pruning refill (`prune-refill`, `prune-vs-reslot`), scarce-skill preservation + 1-volunteer skill swaps (`scarce-staff`), and a general 1-for-2 budget exchange (`budgetExchange.ts`) gated by `r1.priority + r2.priority >= dropEv.priority`. On `default-scenario` U3, this preserves flagship priority-8 `E22` (`460` seats, `23` retained, upcoming priority `47`, `₹3,35,900`) rather than trading it for two priority-2 events (`E20 + E30`, `215` seats, priority `43`), while cutting 300-seed exact-benchmark count misses from **`87 -> 27` (Step 0)**, **`56 -> 30` (Step 1)**, and **`30 -> 11` (Step 2)** (solving `worst-case.json` Seed 11011 `2 -> 3` active at `₹5,000`).
- **Revised (Orchestrator Independent Kit Catch -> Folded into P19):** Independent `judge.mjs` run (`27/37 -> 36/37`, `actualCut === explained === 126800`, `4/4` consistency probes) caught `Array.prototype.reduce` passing numeric index `0` as the 3rd parameter `actualCompletedIds` to `applyUpdateToWorldState` on `late-attendance`, plus quadratic `4x` (120-event) probing overhead in `runOneForTwoExchange`. Folded both into Prompt 19.

---

## 19 — Track 3: Per-Plan Storage & Draft Isolation, Import Preview Disclosure & Revision-Safe Cloud Sync Concurrency
- **Prompt:** [`docs/prompts/19-draft-isolation-and-sync-concurrency.md`](docs/prompts/19-draft-isolation-and-sync-concurrency.md) · **Report:** [`docs/reports/19-report.md`](docs/reports/19-report.md)
- **Tested:** Wrote failing regression suite `tests/lib/persistenceAndSyncRace.test.ts` first, implemented fixes (`ce28f5f`), and verified all 6 repo gates (`121/121` tests) + all 4 strict evaluation scripts (`judge.mjs --strict` **`37/37` `failed: []`**, `api-review.mjs` exit `0`, `ui-review.mjs --strict` exit `0` `otherEditsPreserved: true`, `sync-review.mjs --strict` exit `0`).
- **Revised (Orchestrator Code-Audit Catch -> Folded into P20):** Line-by-line review of `budgetExchange.ts` caught `state.bookActive(v1.ev, ...)` being called during probing (L242) and again on commit (L250) without `state.unbook(v1.ev)` in between, double-incrementing `volUsage.assignedSlotCount` for `v1`'s volunteers. Added `state.unbook(v1.ev)` + failing-first shift-cap regression test to Prompt 20.

---

## 20 — Track 4: Clause-Ordered Offline/Online NL Parser, Full-Steps Event History, Exact KPI/Staffing Labels & Modal Focus Trap
- **Prompt:** [`docs/prompts/20-nl-parser-ui-history-and-focus-trap.md`](docs/prompts/20-nl-parser-ui-history-and-focus-trap.md) · **Report:** [`docs/reports/20-report.md`](docs/reports/20-report.md)
- **Tested:** Wrote failing regression suite `tests/ui/nlParserHistoryAndModals.test.tsx` first (`6/6` failing assertions reproduced), implemented fixes (`3a72503`), passed all 6 repo gates (**`24/24` test files, `127/127` tests**, `0` lint warnings, `0` audit vulns, every `.ts`/`.tsx` file `< 300` lines), passed all 4 unchanged `--strict` kit scripts (`judge.mjs --strict` `37/37`, `135/135` closure pairs `0` errors, `4/4` consistency probes, all `5/5` multi-clause/grant/drops-to parser checks, `offline.ok: true`, `ui-review.mjs --strict` exit `0`, `sync-review.mjs --strict` exit `0`, `api-review.mjs` exit `0`), passed `5/5` fresh held-out adversarial cases, and verified the live Vercel deployment (`https://crisis-manager-six.vercel.app/`, bundle `assets/index-DeDiGmPV.js`) on `csv-120`, `json-invalid-cost` (`400`), `default-scenario` (`costDelta` sum `-126800`), and `/api/ai/parse-disruption` (`"Budget drops to INR 3.5 lakh"` -> `newBudget: 350000`).

---

## Second Hardening Pass (`aff969a` -> `ee219a0`) — Physical Day/Time Progress, View/Export Parity & Contention Runtime

Following an independent review of `aff969a`, we audited the codebase for deeper structural defects across physical time, running-event rechecks, post-move view/export agreement, single-figure tamper detection, and 120-event contention latency — executing Prompts 21–23 with failing-first regression suites and zero fixture-ID branching.

## 21 — Physical Day+Time Event Progress, Physical Outage Propagation & Complete Running-Event Rechecks
- **Prompt:** [`docs/prompts/21-physical-time-and-running-rechecks.md`](docs/prompts/21-physical-time-and-running-rechecks.md) · **Report:** [`docs/reports/21-report.md`](docs/reports/21-report.md)
- **Root Causes Reproduced on `aff969a`:**
  1. `classifyEventLockAtClock` and `isSlotBeforeClock` compared `slot.index` instead of physical `(day, startMin, endMin)`, granting false `completed` credit to a staggered `09:00–11:00` session at `10:00` and to a simultaneous `09:00–10:00` parallel track at `09:00`.
  2. `getOccupiedSlots` picked `startSlot.index + 1` even when that slot overlapped `startSlot` on a multi-track grid.
  3. Partial/clocked outages (`VENUE_CLOSE`, `VOLUNTEER_UNAVAILABLE`, `SPEAKER_CANCEL`) did not propagate across physically overlapping slot IDs (`S_MID` `10:00–11:00` failed to close `S_LONG` `09:00–11:00`).
  4. `canInProgressContinue` and `validator.ts` skipped `CAPACITY` checks on `in_progress` events (allowing a running `ATTENDANCE_CHANGE` overflow to stay `VALID`), and `completed-conflict` turned `valid: true` at Step 1+ because `isFrozen` skipped structural checks.
- **Tested (`914003d`):** Failing-first suite `tests/engine/physicalTimeAndRunningRecheck.test.ts` (`5/5` failed before fix -> `5/5` passed after); all 6 repo gates (`25/25` files, `132/132` tests) and all 4 unchanged strict kit scripts exited `0`.

---

## 22 — True Interruption Causes, Post-Move View/Export Parity & 18-Figure Tamper Detection
- **Prompt:** [`docs/prompts/22-view-export-parity-and-tamper-detection.md`](docs/prompts/22-view-export-parity-and-tamper-detection.md) · **Report:** [`docs/reports/22-report.md`](docs/reports/22-report.md)
- **Root Causes Reproduced on `914003d`:**
  1. `checkPreviousStillValid` rejected `prev.slotId < clock` before inspecting remaining slots, masking EVERY running-event interruption cause with `'NO_SLOT: Previous slot S1 is before clock S2'`.
  2. `useWorkspaceSolve.ts` rebuilt `activeWorld` without `completedBeforeUpdate` from solved snapshots, causing post-move `ATTENDANCE_CHANGE` updates to diverge between Solver JSON (`180`) and UI/CSV (`100`).
  3. `UpdateStepper`, `ScheduleTable`, `VenueSlotGrid`, `csv.ts`, `buildLocalBriefing`, and `scripts/check-data.ts` still mixed `locked`/`active` counts in places instead of separating `completed`, `scheduled`, and `cancelled` everywhere.
  4. `validatorConsistency.ts` did not flag single-figure mutations to `costBefore`, `costAfter`, `costDelta`, `eventsCompletedLocked`, `eventsKept`, `attendanceServedDelta`, or `priorityScoreDelta`.
- **Rejected Shortcut & Self-Caught Regression:** Initial P22 draft applied `assignment.effectiveAttendance` to `in_progress` assignments in `validatorResources.ts`; our P21 Test 5 caught that a stale `effectiveAttendance` would mask a live `ATTENDANCE_CHANGE` overflow, so we restricted `effectiveAttendance` fallback strictly to `completed` assignments while checking live `event.expectedAttendance` on `in_progress`/`scheduled`.
- **Tested (`7741369`):** Failing-first suite `tests/engine/viewExportParityAndTamper.test.ts` (`4/4` failed before fix -> `4/4` passed, including `18/18` single-figure tamper probes); all 6 repo gates (`26/26` files, `136/136` tests) and all 4 unchanged strict kit scripts exited `0`.

---

## 23 — 76x Contention Exchange Speedup, Cross-Slot 1-Hop Augmenting Relocation & Invariance Benchmarks
- **Prompt:** [`docs/prompts/23-exchange-runtime-and-invariance-benchmarks.md`](docs/prompts/23-exchange-runtime-and-invariance-benchmarks.md) · **Report:** [`docs/reports/23-report.md`](docs/reports/23-report.md)
- **Root Causes Reproduced on `7741369`:**
  1. On 120-event (`4x`) room- and volunteer-saturated contention, `runOneForTwoExchange` spent `~3.2–6.3 s` repeatedly probing `O(|C|^2)` pairs outside `freedSlots` even when zero volunteer-slots or rooms were freed elsewhere.
  2. 1-hop swaps (`tryInitialOneHopSwap` / `tryOneHopSwap`) only checked same-slot alternative rooms and missed cross-slot augmenting relocations.
- **Measured Before (`aff969a`) vs. After (`ee219a0`):**
  - **Runtime (`kit/judge.mjs`):** `4x` (120 events, 3 updates) dropped from **`3,271.6 ms` median (`3,490.6 ms` p95)** to **`42.7 ms` median (`57.0 ms` p95)** (**76.7x faster**) with `0` dropped events and `valid: true`; `2x` (60 events) dropped `6.43 ms -> 2.69 ms`; `Main` (30 events) stayed **`2.01 ms` median (`3.00 ms` p95)**; `History` (30 updates) stayed **`8.44 ms` median (`10.68 ms` p95)**.
  - **300-Seed Exact Comparisons (`kit/judge.mjs`):** Missed-maximum counts dropped **`27 -> 8` (Step 0: `292/300`, `99.3%` optimal events)**, **`30 -> 5` (Step 1: `295/300`, `99.5%`)**, and **`11 -> 7` (Step 2: `293/300`, `99.2%`)**; Step-2 equal-count extra spend dropped `₹78,500 -> ₹52,500`; `0` invalid schedules.
  - **Gates & Live Verification:** All 6 repo gates (`27/27` files, `140/140` tests, `0` lint warnings, `0` audit vulns, `0` files `>= 300` lines), all 4 unchanged `--strict` kit scripts (`37/37` named checks, `135/135` closure pairs `0` errors), and `5/5` fresh held-out cases exited `0`. Live Vercel production (`https://crisis-manager-six.vercel.app/`) verified serving matching `ee219a0` bundle (`assets/index-Ce5swkOc.js`, `200 OK`, `X-Frame-Options: DENY`).

---

## 24 — Phase 8 judge rehearsal and release decision

The project owner chose event count first, full charges for started slots, one fixed fee at first start, and explicit approval for a restart. The UI direction came from a supplied motion reference and later feedback on graph values, wide margins and replay transitions.

The final request was “fine finish phase 8” and “be honest and judge”. I froze the local application, checked the public clone and demo, and compared the planner with a separate reference on two internally generated rounds. A correct attendance-only change initially failed the checker. I reproduced that with a small test and added negative controls for a missing log and incorrect attendance. I rejected counting those four checker errors as planner failures. I also withheld the 96+ claim because the cases were authored during the review.

The [report and rerun commands](docs/reports/24-report.md) include two reproducible recovery misses, a separate sequential API failure, the local browser comparison and the limits of the evidence. The [case results](docs/reports/phase8/measurements.csv) preserve the misses. The public log above describes prior revisions.

## 25 — Release fixes and judge rehearsal

The project owner asked Codex to fix the gaps found during the rehearsal. The fixed-start recovery pass compares feasible room and event combinations against one shared budget. It accepts a change only when it improves retained event count, then retained priority, then spend. Its search is bounded and applies only when the staffing and slot constraints allow the groups to be planned independently. The API fix assigns a separate limit to `/api/solve`. The documented 100-request judging check was rerun locally against one instance, going from 60 to 100 successful responses.

The project owner then asked for the remaining major correctness fix. A failing CSV regression showed two upcoming events still scheduled after their speaker cancelled. Another reproduced the same symptom with an event-ID target whose update row appeared first. Codex added the optional speaker column and resolved event IDs after reading all rows. The regressions then passed, including the HTTP path, and confirmed that the completed event stayed locked.

The [release follow-up](docs/reports/25-report.md) records what the fixed-start panel and local load checks establish. The [judge walkthrough](README.md) uses the default demo's E25 venue move and the sponsor cut.

---

## 26 — Input and submission review

The review found that writing a new case often required reading the schema source. We expanded the examples in the README and the optional API response. We added aliases such as `totalBudget` and `newAttendance`. One added test covers the aliases and checks that a sponsor withdrawal with no amount, percentage or revised cap is rejected. [Input examples](README.md#inputs-outputs--live-rest-api), [normalization test](tests/engine/normalize.test.ts)

We added explicit update shapes to the optional AI parser prompt and adjusted how provider responses are read. We also gave the test worker one warmup solve before applying the existing 100 ms threshold. That measures warm solver runtime. [Release changes](https://github.com/meethjain09/Crisis-Manager/commit/b6147bc11e59c933da61a389c83d7ae455136fea)

The submission README records the verified deployment commit and links to the public app and this log. [Submission README](README.md)
