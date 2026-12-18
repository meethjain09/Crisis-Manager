# Report 05 — Hardened Serverless API Pipeline (`/api/health`, `/api/solve`), Vite Dev Parity & `vercel.json`

## Files Created / Modified
- `.env.example` — added blank optional server-side config keys (`STRICT_AUTH_LOCKDOWN`, `API_BEARER_TOKEN`, `ALLOWED_ORIGINS`, `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_MS`)
- `api/_lib/env.ts` (174 lines) — Zod v4 `parseServerEnv` validating `NODE_ENV`, `PORT`, strict boolean `STRICT_AUTH_LOCKDOWN`, rate-limit ranges, bare http(s) `ALLOWED_ORIGINS`, and placeholder-stripping optional secrets via `Reflect.get`
- `api/_lib/errors.ts` (73 lines) — `ApiErrorCode`, `sanitizeErrorMessage` (first line only, stack-frame strip, secret redaction to `[REDACTED]`), `sendJson`, `sendError`
- `api/_lib/rateLimit.ts` (100 lines) — `normalizeClientIp` (strips `::ffff:`) and bounded LRU `SlidingWindowRateLimiter`
- `api/_lib/security.ts` (254 lines) — all 11 `API_SECURITY_HEADERS`, `applySecurityHeaders`, strict `enforceCors`, constant-time `timingSafeEqual` `enforceBearerAuth`, pre-parsed/stream `readJsonObjectBody` with `413` cap, and `runApiPipeline`
- `api/health.ts` (47 lines) — `createHealthHandler` + default export (`GET`, skips Bearer auth, returns boolean `aiConfigured`)
- `api/solve.ts` (97 lines) — `createSolveHandler` + default export (`GET` usage schema, `POST` unwrap `{ scenario }` or root -> `normalizeScenarioInput` -> `solveScenario`)
- `vite.config.ts` (49 lines) — local Vite middleware plugin mounting `/api/health` and `/api/solve` in both `configureServer` and `configurePreviewServer`
- `vercel.json` — `functions["api/**/*.ts"].maxDuration = 30`, exact 1:1 mirror of all 11 `API_SECURITY_HEADERS` on `/api/(.*)`, and SPA security headers on `/(.*)`
- `tests/api/solveEndpoint.test.ts` (244 lines) — 10 integration & security tests over ephemeral local `node:http` server (`port: 0`)
- `docs/reports/05-report.md` — this execution report

## Verification Output
- `npm run typecheck`: exit 0 (`tsc --noEmit`, 0 errors)
- `npm run lint`: exit 0 (`eslint . --max-warnings 0`, `eslint-plugin-security` + `no-console`, 0 errors, 0 warnings)
- `npm test`: exit 0 (13 test files passed, 64 tests passed in 1.60s)
- `npm run check-data`: exit 0
  - `default-scenario.json    | S0: 30/30 spend=₹4,80,300 rem=₹19,700 VALID 99/100 | Final(S3): 23 act/7 cxl spend=₹3,35,900 rem=₹14,100 VALID 91/100`
  - `demo-case.json           | S0: 6/6 spend=₹4,63,250 rem=₹36,750 VALID 97/100 | Final(S2): 5 act/1 cxl spend=₹3,35,750 rem=₹14,250 VALID 97/100`
  - `cascade-recovery.json    | S0: 5/5 spend=₹2,84,750 rem=₹15,250 VALID 97/100 | Final(S3): 5 act/0 cxl spend=₹2,78,250 rem=₹26,750 VALID 97/100`
- `npm run build`: exit 0 (`tsc --noEmit && vite build`; `dist/index.html` 0.50 kB, `dist/assets/index-qo1cOQnD.css` 7.00 kB, `dist/assets/index-DTfzUA9e.js` 224.36 kB)
- `npm audit --omit=dev`: exit 0 (`found 0 vulnerabilities`)

## Notes / Edge Cases Observed
- Zero new runtime or dev packages installed.
- Every `.ts` file added/modified is strictly under 300 lines (largest: `api/_lib/security.ts` at 254 lines).
- Zero `console.*` in `api/` or `src/`, zero dynamic bracket indexing, zero `Math.random()`, zero `any`.
- Both pre-parsed `req.body` (Vercel Node runtime) and raw `IncomingMessage` streams (Vite / `node:http`) are handled identically in `readJsonObjectBody`.
