# Crisis Manager — Festival Disruption Planner

**Klymb AI Hackathon 2026 · Vibe Coding Track (The Crisis Manager)**

- **Live Deployed App:** https://crisis-manager-six.vercel.app/
- **Public GitHub Repo:** https://github.com/meethjain09/Crisis-Manager
- **AI-Usage & Steering Log:** [`PROMPTS.md`](PROMPTS.md)
- **Architecture:** [`ARCHITECTURE.md`](ARCHITECTURE.md)
- **Verified deployed commit:** [`081d7cc`](https://github.com/meethjain09/Crisis-Manager/commit/081d7cc7d4881c83eb048b91d46fc9af31ec55bf)

**Judge walkthrough** — Open the live app and choose **Open local demo**. Replay U1 for the speaker cancellation, then U2 for the two venue closures. In **Changes**, inspect E25 moving from V07 to V06. At U3 the budget is ₹3,50,000, with ₹3,48,800 spent and ₹1,200 left. The schedule has 16 completed and 8 upcoming events. Open **Import / Export** to load a new case or download the schedule, change log and full replay. See the [Phase 8 review](docs/reports/24-report.md) for reproducible cases and the [follow-up](docs/reports/25-report.md) for the release fixes.

A deterministic college festival scheduler and sequential disruption-recovery engine built for **5,000 attendees, 50 volunteers, 10 venues, 30 events, and a ₹5,00,000 budget** — complete with an independent 19-rule + 3-way consistency validator, formula-safe CSV/JSON exports, Light/Dark accessible UI, hardened REST API, and optional server-only AI crisis parsing.

---

## Why Deterministic First (Not LLM-in-the-Loop)

In automated scoring, **infeasible assignments earn 0 completion credit** and schedule/cost/log drift fails consistency checks. Instead of asking an LLM to assign rooms and budgets, Crisis Manager runs a **pure, side-effect-free TypeScript solver** (`src/engine/`) with zero randomness, zero network calls, and zero input mutation:

- **Step 0 starting plan:** honors feasible baseline placements, repairs broken rooms/conflicts/missing staff, downsizes oversized rooms before cancelling, and ranks feasible recoveries by event count, priority, cost and disruption. Full festivals use bounded search and may miss feasible recoveries.
- **Sequential update engine:** advances a monotonic clock (`completed` and running events stay `locked: true`, unlocked events never move into past slots).
- **6-rung repair ladder:** (1) same-slot alternative venue, (2) 1-hop room chain-swap, (3) same-venue nearest upcoming slot, (4) upcoming slot + tightest fitting room, (5) 1-event priority bump, (6) clean cancellation with quantitative `reason`.
- **Independent 19-rule & 3-way consistency validator:** verifies capacity, shift availability, `maxSlots`, `requiredSkills`, venue/volunteer/speaker conflicts, day boundaries, `allowedSlotIds`, budget cap, lock immutability, exact INR cost totals, and 1:1 `changeLog` diff.
- **Optional server-only AI:** **NVIDIA NIM (Primary)** (`Authorization: Bearer`) → **Gemini 2.5 Flash (Fallback)** (`x-goog-api-key`) → **Offline Local Parser**. Once loaded, the local demo can solve and export without a provider key.

```mermaid
flowchart LR
  UI["React 19 UI (Light + Dark)"] -->|"Local instant solve"| ENG["src/engine (Deterministic Solver)"]
  UI -->|"Optional NL parse / briefing"| AIAPI["/api/ai/* (Server-Only)"]
  CLIENT["External Judge / curl"] -->|"POST /api/solve (JSON or CSV)"| API["/api/solve (Hardened Pipeline)"]
  API --> NORM["normalizeScenarioInput (JSON/CSV + Zod)"] --> ENG
  ENG --> VAL["19-Rule Hard-Constraint Validator"]
  AIAPI --> NIM["NVIDIA NIM (Primary)"]
  NIM -.->|"failover"| GEM["Gemini 2.5 Flash (Fallback)"]
  GEM -.->|"failover"| LOCAL["Offline Local Parser"]
```

---

## Verified Benchmark Results

Run `npm run check-data` to reproduce these exact numbers locally:

| Sample Scenario | Step 0 Baseline | Disruptions Applied | Final Step Result | Violations |
| :--- | :--- | :--- | :--- | :---: |
| [`samples/default-scenario.json`](samples/default-scenario.json) | 30/30 scheduled · `₹4,73,300` (rem `₹26,700`) | `U1` speaker cancel, `U2` close `V04` & `V07`, `U3` `-30%` budget (`₹3,50,000`) | 24 retained (`16` completed, `8` scheduled) / 6 cancelled · `₹3,48,800` (rem `₹1,200`) | `0` |
| [`samples/demo-case.json`](samples/demo-case.json) | 6/6 active · `₹4,55,250` (rem `₹44,750`) | `U1` `-30%` budget (`₹3,50,000`), `U2` close `V_300` (`V_120` vs `V_220`) | `WS200 already in V_220 at baseline` (never `V_120`) · `₹3,35,750` (rem `₹14,250`) | `0` |
| [`samples/cascade-recovery.json`](samples/cascade-recovery.json) | 5/5 active · `₹2,78,250` (rem `₹21,750`) | `U1` venue closure, `U2` `-₹80k`, `U3` `+₹85k` | 5/5 active (`C5` reinstated) · `₹2,78,250` (rem `₹26,750`) | `0` |

---

### Accounting and replay

Retained includes completed, running and scheduled events. Completed counts only events already finished. Projected spend equals overhead plus all event charges, including charges retained on cancellation. Remaining funds equal the revised cap less projected spend. One fixed fee applies at the first start. Each started slot incurs its full room and staff charges. Completed placements stay fixed. A stopped event requires explicit organizer approval before a new attempt.

For a complete example import [the interrupted workshop](tests/audit/inputs/10-zero-change-restart.json). At step 2, ₹150 has been incurred and the workshop is stopped. Open **Charges and restarts** and approve the proposed booking in R2 for slots B and C. The [resulting scenario](docs/reports/phase8/approved-restart.json) books ₹300 more and leaves ₹9,550. For API replay append the current proposal unchanged in a RESTART_APPROVE update with a unique ID and the current clock. Re-solve the full scenario.

## Inputs, Outputs & Live REST API

- **Inputs (JSON, CSV & Live Editor):** Canonical `Scenario` JSON, lenient aliased JSON (`rooms`, `timetable`, `minStaff`, `"3.5 lakh"`, `"30%"`, `disruptions`), Format A multi-record or Format B flat timetable CSV upload/paste (with a downloadable `crisis-manager-template.csv`, user-editable CSV fallback defaults, and `{ csv }` support on `POST /api/solve`), or live edits inside the lazy-loaded **`Edit Setup` Quick-Form Editor** (editable Budget, Attendees, Operating Costs, Slots, Venues, Events, and Volunteers). All inputs pass linear sanitization and strict Zod v4 validation via `normalizeScenarioInput`.
- **CSV limits** — 1,048,576 bytes per upload, 2,000 non-empty rows, 32 columns. Format A uses positional records and supports an optional `speakerId` (or `speaker_id`) column after `col11`. Fill it on `EVENT` rows and use the same speaker ID in `col5` of a `SPEAKER_CANCEL` update. An exact event ID in `col5` targets that event, so use distinct speaker and event IDs for group cancellations. Flat CSV estimates volunteers and starts with no updates. Review import warnings. Use JSON for required skills, allowed slots, detailed history and approvals.
- **Outputs (every step):** Schedule assignments (`eventId`, `slotId`/`slotIds`, `venueId`, `volunteerIds`, `status`, `disposition`, `cost`), `totalSpend`, `remainingFunds`, `unassignedVolunteerIds` + `unassignedBySlot`, `impact` deltas, 1:1 `changeLog`, and independent `validation` (`valid` + `violations`).
- **Exports:** One-click Full `SolveResult` JSON, formula-safe Schedule CSV (with financial summary rows), Change Log CSV, and Active Scenario JSON.

```bash
# Health & readiness (never exposes secrets)
curl -s https://crisis-manager-six.vercel.app/api/health

# Self-documenting API schema
curl -s https://crisis-manager-six.vercel.app/api/solve

# Solve the official Demo Case
curl -s -X POST https://crisis-manager-six.vercel.app/api/solve \
  -H "Content-Type: application/json" \
  -d @samples/demo-case.json
```

---

## Hybrid Storage & Cloud Sync

- **Demo Workspace (`1-Click`):** 100% browser `localStorage` (`Demo · Local`). Zero network requests ever touch `/api/auth/*` or `/api/plans/sync`.
- **Registered Accounts:** Hybrid **Supabase Postgres** (via server-only proxy using [`docs/supabase-schema.sql`](docs/supabase-schema.sql) with default-deny RLS) + offline-first `localStorage` queue (`Synced` / `Offline · Retry` status pill in the header).
  - Wrong passwords (`401`) or duplicate emails (`409`) are rejected strictly with zero local bypass.
  - Edits and deletions (tombstones) persist locally right away and automatically sync on sign-in, debounced after edits (`1200ms`), on reconnect (`online`), or via manual `Retry`.
- **Optional Server Env Vars (never `VITE_*` prefixed):** `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SIGNING_SECRET` (when omitted, `/api/health` reports `cloudStorageConfigured: false` and accounts operate cleanly in offline local mode).
- The solve endpoint uses `SOLVE_RATE_LIMIT_MAX`, which defaults to 120 requests per client per window. Other endpoints default to 60 through `RATE_LIMIT_MAX`. Both use `RATE_LIMIT_WINDOW_MS`, which defaults to 60,000.

---

## Local Setup & Verification Gates

```bash
npm ci
npm run dev          # Vite + local /api/* parity middleware
npm run typecheck    # tsc --noEmit (strict + noUncheckedIndexedAccess)
npm run lint         # eslint . --max-warnings 0 (eslint-plugin-security + no-console)
npm test             # Vitest unit, API, UI/WCAG, LCG fuzz & security audit suites
npm run check-data   # End-to-end solve + validation across all 3 sample JSONs
npm run build        # Production build (sourcemap: false, split vendor/modal chunks)
npm run test:audit   # Additional scheduling and independent reconciliation checks
```

---

## UI, Accessibility & Security Posture

- **Multi-User Auth & Workspaces:** **PBKDF2-HMAC-SHA256** Sign-Up / Sign-In (`100,000` iterations, random 16-byte CSPRNG salt, constant-time verification, zero wrong-password bypass) plus a **1-click local-only Demo Workspace**. Each user owns per-plan isolated multi-scenario workspaces (with recoverable drafts so an invalid intermediate edit in one plan never resets sibling plans) and a **`+ New Plan` creation wizard**. Registered accounts sync across devices via the server-only Supabase PostgREST proxy with revision-safe LWW + tombstone concurrency.
- **UI and accessibility** — Overview has four metrics, planned seats by slot and booking evidence. Schedule, Venue Grid, Changes, Volunteers and Edit Setup are available through navigation. Use the step selector or Back and Next update for replay. Keyboard users can focus slot buttons for seat details.
- **Security Hardening:** 11 HTTP security headers mirrored 1:1 in `vercel.json`, strict CORS origin allowlist (never `*` or `null`), sliding-window IP rate limiter (`429` + `Retry-After`), `1 MB` body & upload caps (`413`), optional `STRICT_AUTH_LOCKDOWN` (`timingSafeEqual` Bearer check), secret-redacting error envelopes (zero stack traces), linear `charCodeAt` XSS/control-char sanitizer, CSV formula neutralization, Web Crypto CSPRNG IDs (zero `Math.random()`), and server-only AI keys validated via Zod at startup.

---

- **Pre-Built Disclosure:** *None — built completely from scratch during Klymb AI Hackathon 2026 (Dec 18–20, 2026).*
- **Deployment** — The [Phase 8 report](docs/reports/24-report.md#release-findings-and-retest-order) records the historical deployment check and links to the follow-up.
