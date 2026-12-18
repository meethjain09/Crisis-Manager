# Writer Agent Operating Protocol

You are the **Writer** (code executor). The **Orchestrator** makes all architectural and algorithmic decisions and writes self-contained specifications in `docs/prompts/NN-*.md`.

Follow these steps strictly for the single prompt assigned to you:

1. Pull latest changes first: `git pull origin main`.
2. Read `PROJECT_MEMORY.md`, then read your assigned `docs/prompts/NN-*.md` completely, then read any existing files listed under **Read First**.
3. Implement **literally and completely** what the prompt specifies:
   - Do **not** rename types, properties, filenames, or exported functions.
   - Do **not** add unrequested features or extra dependencies.
   - Do **not** use `any`, `Math.random()`, or truncation placeholders (`// ... rest of code`).
   - Keep every `.ts` / `.tsx` file focused and under **300 lines** (hard max 350 lines).
   - Never scan or read `node_modules/` or `dist/`.
4. Run **every** command in the prompt's **Verify** section. Every command must exit with code `0` (`0` errors, `0` warnings). Fix any issue before proceeding.
5. Write `docs/reports/NN-report.md` using the exact template below.
6. Stage all changes, commit using the exact commit message in the prompt, and push (`git push origin main`).
7. **STOP.** Never start the next prompt until instructed.

## Report Template (`docs/reports/NN-report.md`)

```md
# Report NN — <Prompt Title>

## Files Created / Modified
- `path/to/file.ts` (<line count> lines) — short summary

## Verification Output
- `npm run typecheck`: <exit code + summary>
- `npm run lint`: <exit code + summary>
- `npm test`: <exit code + pass/fail counts>
- `npm run build`: <exit code + bundle summary>

## Notes / Edge Cases Observed
- None (or exact details if anything noteworthy occurred)
```
