# PROJECT_MEMORY — Crisis Manager (Klymb AI Hackathon 2026, Vibe Coding Track)

> **MANDATORY RULE FOR ALL AGENTS:** Read this file FIRST before scanning directories or editing code. NEVER scan, search, or read `node_modules/` or `dist/`.

## 1. Problem & Required Outputs
Build a planner for a fictional college festival: **5,000 attendees, 50 volunteers, 10 venues, 30 events, INR 5,00,000 remaining budget**.
1. Read timetable, venue capacities, volunteer shifts, event priorities, available budget, and operating costs -> produce a **100% feasible starting plan (Step 0)** (repairing/pruning if input timetable has conflicts, missing staff, or budget overruns).
2. Process disruption updates **strictly in order** (speaker cancels, two venues close, sponsor withdraws, etc.). Revise **upcoming** events while keeping **completed** (and running) past events fixed (`locked: true`). Never place/move an unlocked event into a past slot (`slot.index < clock.index`).
3. Enforce hard constraints: venue capacity (`capacity >= expectedAttendance`), minimum staffing (`assigned >= minVolunteers`, shift availability across all event slots, `maxSlots`, optional `requiredSkills`), time conflicts (no venue, volunteer, or speaker double-booking; consecutive slots on same day; `allowedSlotIds`), and revised budget (`totalSpend <= budget`). **Count an event ONLY if all requirements are met. Infeasible assignments earn 0 completion credit.**
4. **Demo Case:** Budget drops 30% (`5,00,000 -> 3,50,000`). A 200-person workshop loses its room; replacements seat `120` and `220`. Use `220` if affordable, available, and staffed (including 1-hop swap freeing `220` by moving a `<=120` event into `120`); else move to a feasible upcoming slot; else cancel cleanly. **Never place 200 people in the 120-seat room.**
5. **Required Output After EVERY Update:**
   - Schedule rows: `eventId`, `slotId` / `slotIds`, `venueId` (room), `volunteerIds` (staffing), `status` (`completed | in_progress | scheduled | cancelled`), `disposition`, `cost` (`base, venue, staff, sunk, total`).
   - Summary metrics: `totalSpend`, `remainingFunds`, `unassignedVolunteerIds` (full-fest idle) + `unassignedBySlot` (per-slot idle), `impact` delta vs previous step, `changeLog` with quantitative plain-English `reason`s, and independent `validation` (`valid` + `violations`). *(Do NOT expose judge 100-pt scoring rubrics in the product.)*

## 2. Architecture, Security & Static-Analysis Standards (Do Not Deviate)
1. **Deterministic & Pure Core (`src/engine/`):** Pure TypeScript. Zero LLM calls, zero React/DOM/fetch, zero `Math.random()`, zero wall-clock nondeterminism, zero input mutation. Solve time `< 50 ms` for 30-event multi-update scenarios.
2. **3-Way Consistency Invariant (`validator.ts` + `validatorConsistency.ts`):** Every snapshot verifies Schedule, Costs (`totalSpend = fixedOverhead + sum(cost.total)`), and `ChangeLog` (`from` and `to` 1:1 diff with previous step).
3. **Secrets & Server Hardening (`api/`):**
   - `NVIDIA_NIM_API_KEY` (primary) and `GEMINI_API_KEY` (fallback) stay strictly server-side (`api/_lib/env.ts`, validated at startup with Zod ranges/booleans/allowlists). Never use `VITE_` / `NEXT_PUBLIC_` secret prefixes. Cascade order: **NVIDIA NIM -> Gemini -> Deterministic Offline Fallback**. App works 100% offline/keyless.
   - API endpoints enforce security headers (HSTS, CSP, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cache-Control: no-store`, mirrored in `vercel.json`), strict CORS origin allowlist (never `*` or `null`), IP sliding-window rate limit (`429` + `Retry-After`), body size cap (`413`), method check (`405`), optional `STRICT_AUTH_LOCKDOWN` (`timingSafeEqual` Bearer check), `X-Request-Id`, and secret-redacting error envelopes (zero stack traces, `sourcemap: false`, no `x-powered-by`).
4. **Input, Output & AI Boundary Defense:**
   - Validate all boundaries (JSON/CSV user input, API body, `localStorage`, env, AI output) with Zod.
   - Sanitize all text (`sanitize.ts`) with linear `charCodeAt` control-char stripping (no control-char regexes) and linear `<script>`/`on*=`/`javascript:` stripping. Zero `innerHTML` / `dangerouslySetInnerHTML` / `eval`.
   - Reject oversized (`> 1 MB`) or disguised HTML/SVG/XML uploads. Neutralize CSV formula injection (`=`, `+`, `-`, `@`, `\t`, `\r` cells prefixed with `'`).
   - Use Web Crypto CSPRNG (`crypto.randomUUID()` / `crypto.getRandomValues()`) for all generated IDs — never `Math.random()`.
   - AI prompts mark user text as untrusted data, require structured JSON output re-validated by Zod + `sanitizeText`, and never cache fallback/error outputs.
5. **Code Quality & Lint Gates:**
   - Strict TypeScript (`noImplicitAny`, `noUncheckedIndexedAccess`, zero `any`), typed error codes, UI `ErrorBoundary`, zero silent `catch`, zero `console.log` in `src/` or `api/` (`no-console: error`), zero dead code.
   - ESLint 9 + `eslint-plugin-security` (`--max-warnings 0`): avoid `obj[key]` dynamic indexing (use `Map`, `switch`, `.at()`, or `Reflect.get`/`Reflect.set`) and avoid nested regex quantifiers.
   - `npm audit --omit=dev` (and full `npm audit`) must report `0` vulnerabilities. Never weaken/delete tests or lint rules.
   - File size cap: **soft cap 250–300 lines/file** (hard max 350 lines). Complete code only — placeholders forbidden.

## 3. Target Directory Map
```text
api/                 health.ts, solve.ts, auth/{signup,signin}.ts, plans/sync.ts, ai/{parse-disruption,briefing}.ts, _lib/{env,http,security,rateLimit,aiProviders,localCrisisParser,sessionToken,supabaseClient}.ts
src/engine/          defaults.ts, types.ts, schema.ts, schemaRefinements.ts, sanitize.ts, slots.ts, cost.ts, worldState.ts, validator.ts, validatorResources.ts, validatorConsistency.ts, stepAccounting.ts, staffing.ts, planner.ts, plannerBudget.ts, plannerSwaps.ts, plannerSwapsCross.ts, budgetExchange.ts, budgetOneForTwo.ts, normalize.ts, normalizeHelpers.ts, normalizeStrict.ts, csvImport.ts, csvFlatFormat.ts, localCrisisParser.ts, repair.ts, repairOneHop.ts, repairState.ts, repairBudget.ts, updateChecks.ts, updates.ts, index.ts
src/data/            presets.ts
src/lib/             theme.ts, format.ts, csv.ts, apiClient.ts, useModalFocusTrap.ts, auth/, workspace/{scenarioStore,planDraftStore,useWorkspaceSolve,syncManager,useCloudSync}.ts
src/components/      common/ErrorBoundary.tsx, auth/, layout/, timeline/, kpi/, schedule/, volunteers/, changelog/, editor/, modals/
samples/             default-scenario.json, demo-case.json, cascade-recovery.json, README.md
scripts/             build-samples.ts, check-data.ts, samples/
tests/               engine/, api/, lib/, ui/, security/securityAudit.test.ts
docs/prompts/        01-*.md .. 23-*.md
docs/reports/        01-report.md .. 25-report.md, phase8/
```

## 4. Build Status
- [x] P01 — Scaffold, strict TS/ESLint/Tailwind v4 (Light+Dark), domain types, Zod v4 schemas, slot & cost math
- [x] P02 — WorldState mutator, 19-rule + 3-way consistency validator, 100-pt rubric scorer, calibrated sample scenarios (`eslint-plugin-security` enabled, 0 vulns)
- [x] P03 — Linear sanitizer & CSPRNG helper, scarcity-first volunteer staffing, Step-0 starting planner, lenient judge input normalizer
- [x] P04 — Sequential update engine, 6-rung repair ladder (incl. 1-hop swap & downsizing), Demo Case & fuzz tests
- [x] P05 — Hardened `/api/health` & `/api/solve` pipeline (headers, CORS, rate limit, lockdown, redaction), Vite dev parity, `vercel.json`
- [x] P06 — Simple Light + Dark operational UI (`ErrorBoundary`, Header, Stepper, KPIs, Schedule Table, Venue×Slot Grid, Volunteers, Audit Rail)
- [x] P07 — JSON/CSV Import & formula-safe CSV Export, Live Disruption Injector modal, API modal, UI & theme tests
- [x] P08 — Optional AI crisis parser & executive briefing (Gemini -> NIM -> offline fallback, untrusted-data boundary) + Vercel ESM `.js` relative import fix
- [x] P09 — Full automated security audit (`tests/security/securityAudit.test.ts`), final docs (`README.md`, `PROMPTS.md`), live deploy verification (`https://crisis-manager-six.vercel.app/`)
- [x] P10 — NVIDIA NIM-first AI failover (`NIM -> Gemini -> Offline`) + CSV scenario upload/paste & template (`csvImport.ts`, `/api/solve`, `ImportExportModal`)
- [x] P11 — Non-hardcoded interactive Quick-Form Scenario Editor (edit Budget, Attendees, Costs, Venues, Events, Volunteers, Slots live) + ARIA `tabpanel`/`progressbar` polish (`90/90` tests, live JSON + CSV + AI verified)
- [x] P12 — Remove 100-pt rubric everywhere, fix prior-cancellation reason preservation, centralize `defaults.ts`, remove artificial UI caps & hardcoded IDs, user-editable CSV defaults (`88/88` tests)
- [x] P13 — Multi-user PBKDF2 login system (+ 1-click Judge Demo Workspace), per-user multi-scenario storage & switcher, and `+ New Plan` creation wizard (`94/94` tests)
- [x] P14 — Calm, decluttered Light + Dark UI redesign (minimal header, 3-card summary, full-width 5-tab layout with Changes tab & expandable event details) + final audit & README sync (`95/95` tests, live Vercel verified)
- [x] P15 — Server-only Supabase PostgREST proxy (`docs/supabase-schema.sql`, `api/_lib/{sessionToken,supabaseClient}.ts`, `api/auth/{signup,signin}.ts`, `api/plans/sync.ts`) with strict demo isolation & LWW merge (`99/99` tests)
- [x] P16 — Hybrid offline-first client sync (`src/lib/workspace/{syncManager,useCloudSync}.ts`, cloud+offline `authService.ts`, HeaderBar sync status pill, demo-is-local-only tests) (`102/102` tests, live Vercel verified)
- [x] P17 — Import fidelity (`csv-120`, `csv-fifth-slot`, `csv-shift`, `json-invalid-cost`, conflicting CSV rows), sequential reference validation (`unknown-room`), & physical time-overlap enforcement (`time-overlap`, `time-reversed`, `time-adjacent`) (`110/110` tests, `27/37` kit judge checks)
- [x] P18 — Running-event interruption (`running-closure/staff/speaker`), historical immutability (`completed-conflict`, `clock-regression`, `add-event`, `shift-limit-idle`), snapshot-delta accounting (`₹1,26,800` exact + 4/4 consistency probes), & recovery optimization (`prune-refill`, `prune-vs-reslot`, `scarce-staff`, 1-for-2 exchange: `289/300` Step-2 exact match) (`116/116` tests, `36/37` kit judge checks)
- [x] P19 — Isolated per-plan storage & recoverable drafts (`ui-review.mjs --strict` exit 0), import preview with synthesized-data disclosure, & delayed-response LWW sync concurrency (`sync-review.mjs --strict` exit 0, `judge.mjs --strict` **`37/37`** `failed: []`, `121/121` tests)
- [x] P20 — Multi-clause offline/online NL crisis parser (order, per-clause clock, grant vs cut vs set/drops-to, ambiguity block), full-steps event history navigation, baseline labels, resource/staffing labels, modal focus containment, & 1-for-2 volunteer load fix (`127/127` tests across `24` files; all 4 strict kit scripts exit `0`; live Vercel `3a72503` verified)
- [x] P21 — Physical `(day, start, end)` completion/running progress, multi-track `getOccupiedSlots`, overlap outage propagation across slot IDs, running-event capacity/staffing rechecks, & persistent `completed-conflict` validation (`132/132` tests across `25` files, `914003d`)
- [x] P22 — True interruption causes with affected resource & physical time, post-move `ATTENDANCE_CHANGE` view/export parity (`buildStepWorlds` + `effectiveAttendance`), separated `completed / scheduled / cancelled` counts everywhere, & 18-figure single-mutation tamper detection (`136/136` tests across `26` files, `7741369`)
- [x] P23 — 76x contention speedup in `runOneForTwoExchange` (`3,272 ms -> 42.7 ms` median on 120 events via `baseCandMap`, `freedSlots`, and Pigeonhole volunteer bounds), cross-slot 1-hop augmenting relocation, targeted budget-unlocking refill, & reordered/renamed/exhaustive-reference invariance benchmarks (`140/140` tests across `27` files, `292/295/293` of 300 exact matches, `ee219a0`)

## 5. Phased implementation and release

- [x] `0bdfbe0` shipped the planner hardening and responsive dashboard. See the [architecture](ARCHITECTURE.md) for current runtime boundaries.
- [x] `178561f` added dashboard motion and the Phase 8 audit. The [audit report](docs/reports/24-report.md) records the known-case recovery and API rate-limit failures found during rehearsal.
- [x] `081d7cc` shipped bounded fixed-start recovery, a separate solve request limit, and speaker-ID support for multi-record CSV. The signed-out production rehearsal checked 3 cases, 10 replay steps, 9 downloads and 3 matching API results. The [follow-up](docs/reports/25-report.md) records the local measurements and remaining flexible-schedule limits.
- [x] Pre-submission polish (`§26`): added [ARCHITECTURE.md](ARCHITECTURE.md), complete JSON/CSV input & output schema tables in [README.md](README.md) and `GET /api/solve`, safe judge input aliases, structured-output hardening for optional NIM/Gemini endpoints, cold-worker timing warmup in `tests/engine/updates.test.ts` (`32/32` files, `197/197` tests green), and verified live Vercel parity.
