# Crisis Manager — Festival Disruption Planner

**Klymb AI Hackathon 2026 · Vibe Coding Track (The Crisis Manager)**

- **Live Deployed App:** https://crisis-manager-six.vercel.app/
- **Public GitHub Repo:** https://github.com/meethjain09/Crisis-Manager
- **AI-Usage & Steering Log:** [`PROMPTS.md`](PROMPTS.md)

A deterministic college festival scheduler and sequential disruption-recovery engine built for **5,000 attendees, 50 volunteers, 10 venues, 30 events, and a ₹5,00,000 budget** — complete with an independent 19-rule + 3-way consistency validator, formula-safe CSV/JSON exports, Light/Dark accessible UI, hardened REST API, and optional server-only AI crisis parsing.

---

## Why Deterministic First (Not LLM-in-the-Loop)

In automated scoring, **infeasible assignments earn 0 completion credit** and schedule/cost/log drift fails consistency checks. Instead of asking an LLM to assign rooms and budgets, Crisis Manager runs a **pure, side-effect-free TypeScript solver** (`src/engine/`) with zero randomness, zero network calls, and zero input mutation:

- **Step 0 starting plan:** honors feasible baseline placements, repairs broken rooms/conflicts/missing staff, downsizes oversized rooms before cancelling, and prunes over-budget schedules by value-per-rupee.
- **Sequential update engine:** advances a monotonic clock (`completed` and running events stay `locked: true`, unlocked events never move into past slots).
- **6-rung repair ladder:** (1) same-slot alternative venue, (2) 1-hop room chain-swap, (3) same-venue nearest upcoming slot, (4) upcoming slot + tightest fitting room, (5) 1-event priority bump, (6) clean cancellation with quantitative `reason`.
- **Independent 19-rule & 3-way consistency validator:** verifies capacity, shift availability, `maxSlots`, `requiredSkills`, venue/volunteer/speaker conflicts, day boundaries, `allowedSlotIds`, budget cap, lock immutability, exact INR cost totals, and 1:1 `changeLog` diff.
- **Optional server-only AI:** **NVIDIA NIM (Primary)** (`Authorization: Bearer`) → **Gemini 2.5 Flash (Fallback)** (`x-goog-api-key`) → **Offline Local Parser**. Works **100% offline and keyless**.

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
| [`samples/default-scenario.json`](samples/default-scenario.json) | 30/30 scheduled · `₹4,80,300` (rem `₹19,700`) | `U1` speaker cancel, `U2` close `V04` & `V07`, `U3` `-30%` budget (`₹3,50,000`) | 23 retained (`16` completed, `7` scheduled) / 7 cancelled · `₹3,35,900` (rem `₹14,100`) | `0` |
| [`samples/demo-case.json`](samples/demo-case.json) | 6/6 active · `₹4,63,250` (rem `₹36,750`) | `U1` `-30%` budget (`₹3,50,000`), `U2` close `V_300` (`V_120` vs `V_220`) | `WS200 → V_220` (never `V_120`) · `₹3,35,750` (rem `₹14,250`) | `0` |
| [`samples/cascade-recovery.json`](samples/cascade-recovery.json) | 5/5 active · `₹2,84,750` (rem `₹15,250`) | `U1` 1-hop swap (`C3: V_220→V_120`, `C2: V_300→V_220`), `U2` `-₹80k`, `U3` `+₹85k` | 5/5 active (`C5` reinstated) · `₹2,78,250` (rem `₹26,750`) | `0` |

---

## Inputs, Outputs & Live REST API

- **Inputs (JSON, CSV & Live Editor):** Canonical `Scenario` JSON, lenient aliased JSON (`rooms`, `timetable`, `minStaff`, `"3.5 lakh"`, `"30%"`, `disruptions`), **full Format-A multi-record or Format-B flat timetable CSV upload/paste** (with a downloadable `crisis-manager-template.csv`, user-editable CSV fallback defaults, and `{ csv }` support on `POST /api/solve`), or live edits inside the lazy-loaded **`Edit Setup` Quick-Form Editor** (editable Budget, Attendees, Operating Costs, Slots, Venues, Events, and Volunteers). All inputs pass linear sanitization and strict Zod v4 validation via `normalizeScenarioInput`.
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

---

## Local Setup & Verification Gates

```bash
npm install
npm run dev          # Vite + local /api/* parity middleware
npm run typecheck    # tsc --noEmit (strict + noUncheckedIndexedAccess)
npm run lint         # eslint . --max-warnings 0 (eslint-plugin-security + no-console)
npm test             # Vitest unit, API, UI/WCAG, LCG fuzz & security audit suites
npm run check-data   # End-to-end solve + validation across all 3 sample JSONs
npm run build        # Production build (sourcemap: false, split vendor/modal chunks)
npm audit --omit=dev # Production dependency vulnerability scan (0 vulns)
```

---

## UI, Accessibility & Security Posture

- **Multi-User Auth & Workspaces:** **PBKDF2-HMAC-SHA256** Sign-Up / Sign-In (`100,000` iterations, random 16-byte CSPRNG salt, constant-time verification, zero wrong-password bypass) plus a **1-click local-only Demo Workspace**. Each user owns per-plan isolated multi-scenario workspaces (with recoverable drafts so an invalid intermediate edit in one plan never resets sibling plans) and a **`+ New Plan` creation wizard**. Registered accounts sync across devices via the server-only Supabase PostgREST proxy with revision-safe LWW + tombstone concurrency.
- **UI & Accessibility:** Calm, full-width **Light + Dark mode** layout (`localStorage` Zod-validated, system preference fallback) with a single-row header, compact timeline stepper, 3-card summary strip (reporting `completed`, `scheduled`, and `cancelled` counts separately), 5 full-width tabs (`Schedule`, `Venue Grid`, `Changes`, `Volunteers`, `Edit Setup`), 1-click full-steps per-event history drill-down, import preview disclosing synthesized CSV estimates before applying, native `<button type="button">` semantics, `<label htmlFor>` on all controls, ARIA `role="tablist"`/`role="tabpanel"` and `role="progressbar"` trackers, full keyboard focus-trapped & focus-restoring lazy modals (`Escape` + `Tab`/`Shift+Tab` containment), `aria-live` step announcer, and `ArrowLeft`/`ArrowRight` timeline stepping.
- **Security Hardening:** 11 HTTP security headers mirrored 1:1 in `vercel.json`, strict CORS origin allowlist (never `*` or `null`), sliding-window IP rate limiter (`429` + `Retry-After`), `1 MB` body & upload caps (`413`), optional `STRICT_AUTH_LOCKDOWN` (`timingSafeEqual` Bearer check), secret-redacting error envelopes (zero stack traces), linear `charCodeAt` XSS/control-char sanitizer, CSV formula neutralization, Web Crypto CSPRNG IDs (zero `Math.random()`), and server-only AI keys validated via Zod at startup.

---

- **Pre-Built Disclosure:** *None — built completely from scratch during Klymb AI Hackathon 2026 (Dec 18–20, 2026).*
- **Deployed Branch & Verified Commit:** `main` (remediation implementation commit `3a72503`, auto-deployed to `https://crisis-manager-six.vercel.app/`, verified live on `/`, `/api/health`, `/api/solve`, and `/api/ai/parse-disruption`; full adversarial audit and steering log in [`PROMPTS.md`](PROMPTS.md) and [`docs/reports/20-report.md`](docs/reports/20-report.md)).
