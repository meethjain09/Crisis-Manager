# Report 03 — Linear Sanitizer, Scarcity-First Staffing, Step-0 Starting Planner & Lenient Judge Normalizer

## Files Created / Modified
- `src/engine/sanitize.ts` (231 lines) — `ScenarioInputError`, linear `charCodeAt` `stripControlChars`, entity decoding + linear `<script>`/`<...>` `sanitizeText`, formula-safe `escapeCsvCell` with linear `isPlainNegativeNumber`, `assertSafeUploadPayload`, and Web Crypto `generateSecureId`
- `src/engine/staffing.ts` (153 lines) — `VolunteerUsage`, `createVolunteerUsage`, `commitVolunteers`, `releaseVolunteers`, and scarcity-first skill-covering `allocateVolunteersForEvent`
- `src/engine/plannerBudget.ts` (129 lines) — extracted Pass-3 budget enforcement (`enforceInitialBudget`: same-slot room downsizing + value-per-rupee pruning) and resource booking helpers
- `src/engine/planner.ts` (231 lines) — deterministic 3-pass Step-0 `buildInitialPlan` orchestrator (baseline preservation, repair/scheduling, Pass-3 budget enforcement, validation & scoring)
- `src/engine/normalizeHelpers.ts` (279 lines) — `parseInrAmount` (linear suffix parsing, zero unsafe regex), `readProp` (`Object.hasOwn` + `Reflect.get`), and venue/event/update alias mappers
- `src/engine/normalize.ts` (123 lines) — `normalizeScenarioInput` with payload checks, alias warnings, XSS sanitization, and strict Zod validation
- `src/engine/index.ts` (12 lines) — re-exports `sanitize`, `staffing`, `planner`, and `normalize`
- `scripts/check-data.ts` (53 lines) — delegates Step-0 plan generation directly to `buildInitialPlan` (zero duplicated inline Step-0 logic)
- `tests/engine/sanitize.test.ts` (62 lines) — 5 unit tests covering control-char stripping, XSS sanitization, CSV formula neutralization, upload guards, and CSPRNG IDs
- `tests/engine/planner.test.ts` (155 lines) — 5 unit tests covering all 3 samples, unscheduled planning, broken baseline repair, room downsizing + budget pruning, and `requiredSkills`
- `tests/engine/normalize.test.ts` (84 lines) — 3 unit tests covering `parseInrAmount`, aliased judge JSON normalization + Step-0 solve, and disguised markup rejection
- `package-lock.json` — synced `eslint-plugin-security` added in commit `486407c`
- `docs/reports/03-report.md` — this execution report

## Verification Output
- `npm run typecheck`: exit 0 (`tsc --noEmit`, 0 errors)
- `npm run lint`: exit 0 (`eslint . --max-warnings 0`, `eslint-plugin-security` + `no-console` active, 0 errors, 0 warnings)
- `npm test`: exit 0 (9 test files passed, 47 tests passed in 865ms)
- `npm run check-data`: exit 0
  - `default-scenario.json    | events=30 | venues=10 | vols=50 | spend= ₹4,80,300 | rem=   ₹19,700 | VALID | score=99/100`
  - `demo-case.json           | events= 6 | venues= 4 | vols=12 | spend= ₹4,63,250 | rem=   ₹36,750 | VALID | score=97/100`
  - `cascade-recovery.json    | events= 5 | venues= 4 | vols=10 | spend= ₹2,84,750 | rem=   ₹15,250 | VALID | score=97/100`
- `npm run build`: exit 0 (`tsc --noEmit && vite build`; `dist/index.html` 0.50 kB, `dist/assets/index-qo1cOQnD.css` 7.00 kB, `dist/assets/index-DTfzUA9e.js` 224.36 kB)
- `npm audit --omit=dev`: exit 0 (`found 0 vulnerabilities`)

## Notes / Edge Cases Observed
- Replaced `PLAIN_NEGATIVE_NUMBER_RE` and `INR_AMOUNT_RE` with pure linear `charCodeAt` / `endsWith` helpers to clear both `security/detect-unsafe-regex` warnings cleanly without disabling any lint rule.
- Split `plannerBudget.ts` from `planner.ts` and `normalizeHelpers.ts` from `normalize.ts` so every module stays focused and strictly under 300 lines (largest file: `normalizeHelpers.ts` at 279 lines).
- In `sanitize.ts`, updated `data:text/html` stripping to consume an optional trailing comma so `data:text/html,<script>x</script>safe` sanitizes cleanly to `safe`.
- In `planner.test.ts`, placed `E_LO` in `S2` so `V_CH` is open in `S1` during Pass 3a, exercising both `ROOM_DOWNSIZED_FOR_BUDGET` and `OVER_BUDGET` pruning in the same run.
- Zero dynamic bracket indexing, zero `console.log` in `src/`, zero `Math.random()`, zero `any`.
- Ran `npm install` once to install `eslint-plugin-security@^3.0.1` already declared in `package.json` (commit `486407c`).
