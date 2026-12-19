# Report 08 — Optional Server-Only AI Crisis Parser & Executive Briefing (Gemini → NVIDIA NIM → Offline Fallback)

## Files Created / Modified
- `api/_lib/localCrisisParser.ts` (262 lines) — Zod schemas (`CrisisContextSchema`, `BriefingInputSchema`), deterministic offline `parseDisruptionLocally` (linear `charCodeAt` word/percent/INR scanners, zero unsafe regexes), `sanitizeUpdateStrings`, and `buildLocalBriefing`
- `api/_lib/aiProviders.ts` (203 lines) — server-only `callAiJsonWithFailover` (Gemini `x-goog-api-key` header → NVIDIA NIM `Authorization: Bearer` header → offline fallback), `<UNTRUSTED_DATA>` prompt boundary, `AbortSignal.timeout(8_000)`, SHA-256 bounded LRU cache (`maxEntries = 100`) storing ONLY verified remote responses
- `api/ai/parse-disruption.ts` (91 lines) — `createParseDisruptionHandler` + default export (`POST`, Zod request/response validation, text re-sanitization)
- `api/ai/briefing.ts` (81 lines) — `createBriefingHandler` + default export (`POST`, Zod request/response validation, summary re-sanitization)
- `vite.config.ts` (74 lines) — mounts `/api/ai/parse-disruption` and `/api/ai/briefing` in `localApiParityPlugin`
- `src/lib/apiClient.ts` (134 lines) — typed Zod-validated client helpers `requestParsedDisruptions`, `requestCrisisBriefing`, and `formatProviderLabel` with offline fallback
- `src/components/modals/NlCrisisParserBox.tsx` (118 lines) — compact optional natural-language parser UI with provider pill, preview list, and Apply button
- `src/components/modals/AddDisruptionModal.tsx` (273 lines) — embeds `NlCrisisParserBox` and supports atomic `onAddUpdates`
- `src/components/changelog/AuditSidebar.tsx` (180 lines) — adds compact `Briefing` button displaying 2-sentence executive summary with provider tag
- `src/App.tsx` (240 lines) — adds atomic `handleAddUpdates` callback
- `src/engine/plannerBudget.ts` (140 lines) — replaced `toLocaleString('en-IN')` in `formatInr` with a pure deterministic Indian-grouping formatter (eliminating ~34 ms V8 ICU cold-init overhead & locale nondeterminism)
- `tests/api/aiFallback.test.ts` (204 lines) — 4 tests verifying keyless offline parsing, XSS/prompt-injection stripping, canary secret non-leak + no fallback caching + remote LRU cache hit, and keyless `/api/ai/briefing`
- `docs/reports/08-report.md` — this execution report

## Verification Output
- `npm run typecheck`: exit 0 (`tsc --noEmit`, 0 errors)
- `npm run lint`: exit 0 (`eslint . --max-warnings 0`, `eslint-plugin-security` + `react-hooks` + `react-refresh` + `no-console`, 0 errors, 0 warnings)
- `npm test`: exit 0 (16 test files passed, **74 tests passed** in 5.86s)
- `npm run check-data`: exit 0
  - `default-scenario.json    | S0: 30/30 spend=₹4,80,300 rem=₹19,700 VALID 99/100 | Final(S3): 23 act/7 cxl spend=₹3,35,900 rem=₹14,100 VALID 91/100`
  - `demo-case.json           | S0: 6/6 spend=₹4,63,250 rem=₹36,750 VALID 97/100 | Final(S2): 5 act/1 cxl spend=₹3,35,750 rem=₹14,250 VALID 97/100`
  - `cascade-recovery.json    | S0: 5/5 spend=₹2,84,750 rem=₹15,250 VALID 97/100 | Final(S3): 5 act/0 cxl spend=₹2,78,250 rem=₹26,750 VALID 97/100`
- `npm run build`: exit 0 (`tsc --noEmit && vite build`, 167 modules transformed)
  - `dist/index.html`: `0.67 kB` (`gzip: 0.37 kB`)
  - `dist/assets/index-BsZjM8uv.css`: `38.91 kB` (`gzip: 7.33 kB`)
  - `dist/assets/ApiInfoModal-v1RgMi8c.js`: `4.35 kB` (`gzip: 1.56 kB`)
  - `dist/assets/AddDisruptionModal-BUfRwiKn.js`: `14.78 kB` (`gzip: 4.08 kB`)
  - `dist/assets/ImportExportModal-DUB1fBNu.js`: `19.24 kB` (`gzip: 6.06 kB`)
  - `dist/assets/zod-vendor-Dxl-OBfN.js`: `91.31 kB` (`gzip: 26.04 kB`)
  - `dist/assets/index-paoRguug.js`: `131.47 kB` (`gzip: 33.15 kB`)
  - `dist/assets/react-vendor-CI6SGl1L.js`: `223.08 kB` (`gzip: 69.17 kB`)
- `npm audit --omit=dev`: exit 0 (`found 0 vulnerabilities`)

## Notes / Edge Cases Observed
- Replaced `new RegExp(...)`, `PERCENT_RE`, and `AMOUNT_RE` in `api/_lib/localCrisisParser.ts` with pure linear `charCodeAt` / `indexOf` scanners to satisfy `eslint-plugin-security` cleanly (`0` warnings, zero ReDoS exposure).
- Eliminated a ~34 ms V8 ICU cold-init spike in `src/engine/plannerBudget.ts` by replacing `toLocaleString('en-IN')` with pure integer Indian comma grouping; this fixed parallel test-suite contention on `tests/engine/updates.test.ts` (`< 100 ms`) without weakening any assertion.
- Zero new packages, keys strictly server-side via headers (`x-goog-api-key` and `Authorization: Bearer`), never cached on fallback/error, zero `console.*` in `api/` or `src/`, every `.ts`/`.tsx` file strictly under 300 lines (largest: `AddDisruptionModal.tsx` at 273 lines).
