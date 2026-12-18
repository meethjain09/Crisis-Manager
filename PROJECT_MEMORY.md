# PROJECT_MEMORY — Crisis Manager (Klymb AI Hackathon 2026, Vibe Coding track)

> Every agent: read this file FIRST. Never read `node_modules/` or `dist/`.

## Problem (short)
Planner for a fictional college fest: 5,000 attendees, 50 volunteers, 10 venues, 30 events, INR 5,00,000 budget.
Produce a feasible starting plan, then process disruption updates IN ORDER (speaker cancels, venues close, sponsor
withdraws, ...). Completed/in-progress events are frozen. Respect venue capacity, min staffing, time conflicts, budget.
An event counts only if ALL its requirements are met. Output after each update: schedule (eventId, slot, room,
staffing, status, cost), total spend, remaining funds, unassigned volunteers, change log with reasons, impact.

Demo case: budget 5L -> 3.5L; a 200-person workshop loses its room; replacements seat 120 and 220.
Use 220 if affordable+available+staffed, else move to feasible slot, else cancel. NEVER put 200 people in the 120 room.

## Judging
- 50 pts qualifying test cases + 20 pts fresh live cases (run against our LIVE product) -> engine correctness first.
- 10 product judgment, 10 prompting skill (PROMPTS.md), 10 polish & deploy.
- Per case: 30 completed events, 20 budget efficiency, 20 resource allocation, 20 adapting, 10 consistency.
  Infeasible assignment = zero completion credit.
- Deadline: Sun 20 Dec 2026, 20:45 IST. Submit: public GitHub repo, live URL, AI-usage log (PROMPTS.md).

## Key decisions (do not change without orchestrator approval)
1. Planner = deterministic TypeScript algorithm. NO LLM in decision loop. Same input -> same output.
2. AI (Gemini, optional, server-side only) = parse free-text disruptions to structured updates + narrative summary.
   NVIDIA NIM = optional fallback. App must work 100% with no keys. Keys only in Vercel env vars, never in client code.
3. Stack: Vite + React 19 + TypeScript (strict) + Tailwind CSS v4 + Vitest. Deployed on Vercel.
   Serverless functions in `/api` (Vercel Node runtime): `/api/solve` (deterministic), `/api/ai/*` (optional).
4. Engine in `src/engine/` is PURE (no React, no DOM, no fetch). Shared by UI and `/api/solve`.
5. Independent validator (`src/engine/validator.ts`) re-checks every snapshot. Tests fail on any violation.
6. Money = integer INR. Time = discrete slots.

## Folder layout (target)
```
api/                 Vercel serverless functions
src/engine/          types.ts, cost.ts, planner.ts, updates.ts, validator.ts, normalize.ts, index.ts
src/data/            synthetic generator (seeded RNG)
src/components/      UI components
src/lib/             UI helpers
samples/             default-scenario.json, demo-case.json, edge cases
tests/               vitest specs (engine-heavy)
docs/prompts/        orchestrator prompts NN-*.md (writer executes these)
docs/reports/        writer reports NN-report.md
```

## Team workflow
- Orchestrator (Antigravity, other teammate) writes `docs/prompts/NN-title.md` and reviews.
- Writer (Antigravity, Gemini) executes ONE prompt at a time, then writes `docs/reports/NN-report.md`,
  commits, pushes. Writer never starts the next prompt on its own.
- PROMPTS.md is the public AI-usage log, maintained by orchestrator.

## Status
- [ ] P01 scaffold + types + synthetic data
- [ ] P02 validator
- [ ] P03 initial planner
- [ ] P04 update processor + demo case
- [ ] P05 normalizer + /api/solve
- [ ] P06 UI core
- [ ] P07 upload/export + disruption injector + deploy
- [ ] P08 AI layer (optional)
- [ ] P09 hardening, README, final deploy
