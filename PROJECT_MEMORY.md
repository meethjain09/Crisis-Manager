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
   - Summary metrics: `totalSpend`, `remainingFunds`, `unassignedVolunteerIds` (full-fest idle) + `unassignedBySlot` (per-slot idle), `impact` delta vs previous step, `changeLog` with quantitative plain-English `reason`s, independent `validation`, and 100-pt `score` (`30 + 20 + 20 + 20 + 10`).

## 2. Architecture & Code Quality Rules (Do Not Deviate)
1. **Deterministic Core (`src/engine/`):** Pure TypeScript. Zero LLM calls, zero React/DOM/fetch, zero `Math.random()`, zero wall-clock nondeterminism. Same input -> identical output.
2. **3-Way Consistency Invariant (`validator.ts`):** Every snapshot is verified so Schedule, Costs (`totalSpend = fixedOverhead + sum(cost.total)`), and `ChangeLog` (1:1 diff with previous step) can never drift.
3. **Optional Server-Only AI (`api/ai/*`):** Gemini (`GEMINI_API_KEY`) primary -> NVIDIA NIM (`NVIDIA_NIM_API_KEY`) fallback -> deterministic local parser fallback. App works 100% offline/keyless. Keys NEVER use `VITE_` prefix and NEVER touch client code.
4. **Stack:** Vite 6 + React 19 + TypeScript 5.7 (strict, `noUncheckedIndexedAccess`, zero `any`) + Tailwind CSS v4 (class-based Light Mode + Dark Mode) + Zod v3 + Vitest 3 + ESLint 9 (`--max-warnings 0`). Deployed on Vercel (`api/` serverless functions also mounted in Vite dev/preview server).
5. **File Size Cap:** Soft cap **250–300 lines per file** (hard max 350 lines). Single responsibility per file. Complete code only — placeholders like `// ... rest of code` are strictly forbidden.

## 3. Target Directory Map
```text
api/                 health.ts, solve.ts, ai/{parse-disruption,briefing}.ts, _lib/{env,http,aiProviders,localCrisisParser}.ts
src/engine/          types.ts, schema.ts, slots.ts, cost.ts, validator.ts, scorer.ts, staffing.ts, planner.ts, normalize.ts, worldState.ts, repair.ts, updates.ts, index.ts
src/data/            presets.ts
src/lib/             theme.ts, format.ts, csv.ts, apiClient.ts
src/components/      layout/, timeline/, kpi/, schedule/, volunteers/, changelog/, modals/
samples/             default-scenario.json, demo-case.json, cascade-recovery.json, README.md
scripts/             build-samples.ts, check-data.ts
tests/               engine/, api/, ui/
docs/prompts/        01-*.md .. 09-*.md (Orchestrator specs)
docs/reports/        01-report.md .. 09-report.md (Writer execution reports)
```

## 4. Team Workflow
- **Orchestrator:** Owns all architecture, logic, edge cases, code reviews, and `PROMPTS.md`.
- **Writer (Gemini 4 Hydrogen):** Executes **one prompt at a time** literally as specified, runs all verification commands, writes `docs/reports/NN-report.md`, commits, pushes to `origin main`, and stops.

## 5. Build Status
- [x] P01 — Scaffold, strict TS/ESLint/Tailwind v4 (Light+Dark), domain types, Zod v4 schemas, slot & cost math
- [ ] P02 — WorldState mutator, 19-rule + 3-way consistency validator, 100-pt rubric scorer, calibrated sample scenarios
- [ ] P03 — Scarcity-first volunteer staffing, Step-0 starting planner, lenient judge input normalizer
- [ ] P04 — Sequential update engine, 6-rung repair ladder (incl. 1-hop swap & downsizing), Demo Case & fuzz tests
- [ ] P05 — `/api/health` & `/api/solve` endpoints, Vite local `/api` dev parity, `vercel.json`
- [ ] P06 — Simple Light + Dark operational UI (Header, Stepper, KPIs, Schedule Table, Venue×Slot Grid, Volunteers, Audit Rail)
- [ ] P07 — JSON/CSV Import & Export, Live Disruption Injector modal, API modal, UI requirement & theme tests
- [ ] P08 — Optional AI crisis parser & executive briefing (Gemini -> NIM -> offline fallback)
- [ ] P09 — Final adversarial audit, `README.md`, `PROMPTS.md`, production deploy verification
