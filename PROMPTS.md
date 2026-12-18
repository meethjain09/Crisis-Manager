# PROMPTS.md — AI-usage log

Team workflow: an **Orchestrator** agent (Antigravity, Claude) plans the architecture and writes every prompt;
a **Writer** agent (Antigravity, Gemini) implements one prompt at a time. Humans relay, review and test.
Full prompts live in [`docs/prompts/`](docs/prompts/); the Writer's reports live in [`docs/reports/`](docs/reports/).

Each entry: goal → prompt file → what we tested → what we revised and why.

---

## 00 — Planning (Orchestrator, before any code)
- **Goal:** Pick an approach that wins on automated test cases (70/100 points run against the live product).
- **Key steering decisions:**
  - Rejected "LLM plans the festival": non-deterministic and prone to infeasible assignments, which earn zero credit.
  - Chose a deterministic TypeScript constraint engine + independent validator; Gemini only for optional
    free-text disruption parsing and narrative summaries.
  - Defined the full type contract up front so every later prompt builds against a fixed interface.
- **Artifacts:** `PROJECT_MEMORY.md`, `docs/prompts/README.md`.

## 01 — Scaffold, types, sample data
- **Prompt:** [`docs/prompts/01-scaffold-types-data.md`](docs/prompts/01-scaffold-types-data.md)
- **Tested:** _pending_
- **Revised:** _pending_
