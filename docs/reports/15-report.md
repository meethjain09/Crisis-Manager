# Report 15 — Supabase Cloud Storage Schema & Server-Only Auth/Sync API

## Files Created / Modified
- `docs/supabase-schema.sql` (24 lines) — idempotent Postgres schema (`public.app_users`, `public.user_plans`, `idx_user_plans_user_updated`) with default-deny Row Level Security enabled on both tables (no `anon` policies; server `service_role` only).
- `.env.example` (12 lines) — appended empty `SUPABASE_URL=`, `SUPABASE_SERVICE_ROLE_KEY=`, and `SESSION_SIGNING_SECRET=`.
- `api/_lib/env.ts` (240 lines) — added Zod-validated `supabaseUrl` (bare HTTPS origin only), `supabaseServiceRoleKey`, `sessionSigningSecret` (`>= 16` chars when set), and `isCloudStorageConfigured(env)`.
- `api/_lib/errors.ts` (76 lines) — added `'CONFLICT'` and `'SERVICE_UNAVAILABLE'` to `ApiErrorCode`; added `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SIGNING_SECRET`, and JWT token redaction patterns to `SECRET_PATTERNS`.
- `api/_lib/sessionToken.ts` (124 lines) — stateless HMAC-SHA256 signed 7-day tokens (`signSessionToken`, `verifySessionToken` with `timingSafeEqual`, `isDemoTokenHint`, `extractSessionToken`), strictly blocking `DEMO_USER_ID` (`demo-workspace`).
- `api/_lib/supabaseClient.ts` (168 lines) — server-only PostgREST client using native `fetch` + `AbortSignal.timeout(8_000)` (`findUserByEmail`, `insertUser`, `listUserPlans`, `upsertUserPlans`) with Zod response validation, `MAX_CLOUD_PLANS_PER_USER = 50`, and zero key leakage in errors.
- `api/auth/signup.ts` (117 lines) — `POST /api/auth/signup` using PBKDF2 `hashPassword`, CSPRNG `generateSecureId('USR')`, `403` for `demo@crisismanager.local`, `409` on duplicate email, `503` when unconfigured/unavailable, returning `201` with signed token.
- `api/auth/signin.ts` (88 lines) — `POST /api/auth/signin` verifying PBKDF2 hash (strict `401` on missing/wrong password, zero bypass) and returning `200` with signed token.
- `api/plans/sync.ts` (201 lines) — `POST /api/plans/sync` authenticating session token (`401` missing/invalid with `WWW-Authenticate: Bearer`, `403` on demo workspace tokens without calling Supabase), performing Last-Write-Wins (LWW) merge with tombstones (deduplicated via `Map` before upsert, capped to 50 plans).
- `api/health.ts` (48 lines) — added `cloudStorageConfigured: isCloudStorageConfigured(env)` to `GET /api/health`.
- `vite.config.ts` (92 lines) — mounted `/api/auth/signup`, `/api/auth/signin`, and `/api/plans/sync` in `localApiParityPlugin()`.
- `src/engine/staffing.ts` (157 lines), `src/engine/planner.ts` (228 lines), `src/engine/plannerBudget.ts` (140 lines), `src/engine/repair.ts` (277 lines), `src/engine/repairBudget.ts` (119 lines) — exported and reused existing ASCII `compareIds` to eliminate 15 slow ICU `localeCompare` calls causing parallel-worker timing contention in `tests/engine/updates.test.ts` (no test thresholds weakened; identical `check-data` outputs).
- `tests/api/cloudSync.test.ts` (261 lines) — 4 mocked-`fetch` tests covering `/api/health` readiness & `503` unconfigured behavior, signup/conflict/demo-403/signin/wrong-password-401, auth & demo isolation + LWW merge/tombstones, and network-failure `503` without service-key leakage.
- Updated `ServerEnv` fixtures in `tests/api/solveEndpoint.test.ts` (248 lines), `tests/api/aiFallback.test.ts` (291 lines), `tests/security/securityAudit.test.ts` (258 lines), and `tests/engine/csvImport.test.ts` (112 lines).

## Verification Output
- `npm.cmd run typecheck`: exit `0` (0 errors)
- `npm.cmd run lint`: exit `0` (`eslint . --max-warnings 0`, 0 warnings)
- `npm.cmd test`: exit `0` — 20 passed (20 test files), 99 passed (99 tests) in 5.14s
- `npm.cmd run check-data`: exit `0`
  - `default-scenario.json`: S0 `30/30` `₹4,80,300` rem `₹19,700` `VALID` | Final(S3) `23 act/7 cxl` `₹3,35,900` rem `₹14,100` `VALID`
  - `demo-case.json`: S0 `6/6` `₹4,63,250` rem `₹36,750` `VALID` | Final(S2) `5 act/1 cxl` `₹3,35,750` rem `₹14,250` `VALID`
  - `cascade-recovery.json`: S0 `5/5` `₹2,84,750` rem `₹15,250` `VALID` | Final(S3) `5 act/0 cxl` `₹2,78,250` rem `₹26,750` `VALID`
- `npm.cmd run build`: exit `0` (`181 modules transformed`, built in 1.89s, `sourcemap: false`)
  - `dist/index.html` 0.68 kB (gzip 0.37 kB)
  - `dist/assets/index-Dvm6ydIA.css` 47.67 kB (gzip 8.29 kB)
  - `dist/assets/ApiInfoModal-K1ly49fE.js` 4.84 kB (gzip 1.83 kB)
  - `dist/assets/CreatePlanModal-D7G63maA.js` 6.16 kB (gzip 1.84 kB)
  - `dist/assets/AddDisruptionModal-w3eBAxVD.js` 15.00 kB (gzip 4.15 kB)
  - `dist/assets/ScenarioEditorView-BwrQbDpN.js` 23.83 kB (gzip 4.96 kB)
  - `dist/assets/ImportExportModal-HZd366UK.js` 29.21 kB (gzip 9.44 kB)
  - `dist/assets/zod-vendor-Dxl-OBfN.js` 91.31 kB (gzip 26.04 kB)
  - `dist/assets/index-B8ldba0f.js` 144.45 kB (gzip 37.06 kB)
  - `dist/assets/react-vendor-CI6SGl1L.js` 223.08 kB (gzip 69.17 kB)
- `npm.cmd audit --omit=dev`: exit `0` (`found 0 vulnerabilities`)

## Notes / Edge Cases Observed
- Adding `cloudSync.test.ts` introduced a 20th parallel Vitest worker running 100k-iteration PBKDF2 hashes concurrently, causing `tests/engine/updates.test.ts` Test 1 (`< 100ms`) to spike to ~150ms (vs 66ms total in isolation). Reusing existing ASCII `compareIds` from `staffing.ts` across `planner.ts`, `plannerBudget.ts`, `repair.ts`, and `repairBudget.ts` removed 15 slow ICU `localeCompare` calls so the full 20-worker suite passes reliably without touching any test threshold.
- `api/plans/sync.ts` deduplicates upserts by `plan_id` via `Map` so Postgres `on_conflict=user_id,plan_id` never receives duplicate rows when a batch contains both a plan and a tombstone for the same ID.
- All relative imports inside `api/` end with `.js` (`API_ESM_JS_EXTENSIONS=OK`); every created/modified `.ts` file stays strictly under 300 lines; zero new npm packages added.
- Benign Rollup upstream `@__PURE__` comment-position notices inside `node_modules/zod/v4/core/{regexes,util}.js` remain unchanged; build exits `0`.
