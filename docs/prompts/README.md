# How the Writer agent uses this folder

You are the **Writer**. The Orchestrator writes numbered prompts here. For each prompt:

1. `git pull` first.
2. Read `PROJECT_MEMORY.md`, then the prompt file `docs/prompts/NN-*.md` fully, then any files it lists under "Read first".
3. Implement exactly what the prompt asks. No extra features. No placeholders like `// ... rest of code` — complete code only.
4. Run every command in the prompt's "Verify" section. All must pass. If something cannot pass, stop and explain in the report.
5. Write `docs/reports/NN-report.md` using the template below.
6. Commit with a Conventional Commit message given in the prompt and `git push`.
7. Stop. Do not start the next prompt.

Never read or scan `node_modules/` or `dist/`.
If the prompt is ambiguous, choose the simplest interpretation that satisfies the acceptance criteria and record the choice under "Decisions" in the report.

## Report template (`docs/reports/NN-report.md`)

```md
# Report NN — <title>
## Done
- bullet list of what was implemented (files created/changed)
## Verify output
- paste the summary lines of test/typecheck/lint/build output (pass/fail counts)
## Decisions / deviations
- anything you interpreted or changed vs the prompt, and why
## Known issues / questions for Orchestrator
- ...
```
