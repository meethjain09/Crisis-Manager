# Report 16 — Hybrid Offline-First Client Sync, Cloud Auth Integration & Sync Status Pill

## Files Created / Modified
- `src/lib/workspace/scenarioStore.ts` (247 lines) — exported `SavedPlanSchema` so `syncManager.ts` reuses the exact single-source schema.
- `src/lib/auth/authService.ts` (266 lines) — extended `UserSession` with optional `token` and `authMode?: 'cloud' | 'local'`, added `CloudAuthResponseSchema` and `upsertLocalAccountMirror`; upgraded `signUp`/`signIn` to authenticate against `/api/auth/signup` and `/api/auth/signin` (8s timeout), rejecting `409`/`401`/`400`/`403` strictly with zero local bypass, and falling back to local PBKDF2 only on `503` or network failure. Kept `signInDemoWorkspace()` strictly local-only (`isDemo: true`, `authMode: 'local'`, zero `fetch`).
- `src/lib/workspace/syncManager.ts` (158 lines) — created offline-first sync module (`loadSyncMeta`, `saveSyncMeta`, `markPendingSync`, `recordPlanTombstone`, `syncUserPlans`) with Zod validation, 50-tombstone cap, hard demo guard (`demo-workspace` / `isDemo` never calls `fetch`), `Authorization: Bearer <token>` header, and `offline-pending` queueing on offline/`503`/network failure.
- `src/lib/workspace/useCloudSync.ts` (107 lines) — created React hook managing initial mount sync, `1200ms` debounced mutation sync, tombstone queueing, overlapping-sync guard, and `window.online`/`offline` listeners (all disabled when demo or keyless local-only).
- `src/components/WorkspaceView.tsx` (298 lines) — wired `useCloudSync`, calling `markLocalMutation` on plan edits/create/duplicate and `markPlanDeleted` on delete, and passing `syncStatus` and `onRetrySync` to `HeaderBar`.
- `src/components/layout/HeaderBar.tsx` (165 lines) — rendered compact sync status pill (`Demo · Local`, `Synced`, `Syncing…`, `Offline · Retry`, `Local Only`) beside the user chip.
- `tests/lib/authAndWorkspace.test.ts` (277 lines) — added 3 tests (7 total) covering strict Demo Workspace zero-`fetch` isolation, cloud signup + `401` zero wrong-password bypass + offline PBKDF2 fallback, and offline tombstone queueing + reconnect LWW merge.
- `README.md` (105 lines) — added Hybrid Storage & Cloud Sync section documenting demo-is-local-only, registered-account Supabase proxy + offline queue, optional server env vars, and updated report link `docs/reports/16-report.md`.

## Verification Output
- `npm.cmd run typecheck`: exit `0` (0 errors)
- `npm.cmd run lint`: exit `0` (`eslint . --max-warnings 0`, 0 warnings)
- `npm.cmd test`: exit `0` — 20 passed (20 test files), 102 passed (102 tests) in 3.16s
- `npm.cmd run check-data`: exit `0`
  - `default-scenario.json`: S0 `30/30` `₹4,80,300` rem `₹19,700` `VALID` | Final(S3) `23 act/7 cxl` `₹3,35,900` rem `₹14,100` `VALID`
  - `demo-case.json`: S0 `6/6` `₹4,63,250` rem `₹36,750` `VALID` | Final(S2) `5 act/1 cxl` `₹3,35,750` rem `₹14,250` `VALID`
  - `cascade-recovery.json`: S0 `5/5` `₹2,84,750` rem `₹15,250` `VALID` | Final(S3) `5 act/0 cxl` `₹2,78,250` rem `₹26,750` `VALID`
- `npm.cmd run build`: exit `0` (`183 modules transformed`, built in 1.90s, `sourcemap: false`)
  - `dist/index.html` 0.68 kB (gzip 0.38 kB)
  - `dist/assets/index-BQ6QFGED.css` 48.42 kB (gzip 8.36 kB)
  - `dist/assets/ApiInfoModal-K1ly49fE.js` 4.84 kB (gzip 1.83 kB)
  - `dist/assets/CreatePlanModal-CVteFOLt.js` 6.16 kB (gzip 1.84 kB)
  - `dist/assets/AddDisruptionModal-sdXphIAG.js` 15.00 kB (gzip 4.15 kB)
  - `dist/assets/ScenarioEditorView-BW7QyG9N.js` 23.83 kB (gzip 4.96 kB)
  - `dist/assets/ImportExportModal-B-k1k3nC.js` 29.21 kB (gzip 9.44 kB)
  - `dist/assets/zod-vendor-Dxl-OBfN.js` 91.31 kB (gzip 26.04 kB)
  - `dist/assets/index-DL-Y9Skn.js` 152.20 kB (gzip 39.16 kB)
  - `dist/assets/react-vendor-CI6SGl1L.js` 223.08 kB (gzip 69.17 kB)
- `npm.cmd audit --omit=dev`: exit `0` (`found 0 vulnerabilities`)

## Notes / Edge Cases Observed
- Demo workspace isolation is enforced both inside `authService.ts` (`signInDemoWorkspace` emits `isDemo: true`, `authMode: 'local'`, no `token`) and inside `syncManager.ts` / `useCloudSync.ts` (zero `fetch` calls, zero `online`/`offline` sync listeners).
- Wrong credentials (`401`) and duplicate email (`409`) never fall back to local storage; local PBKDF2 fallback triggers strictly on `503` or network errors (such as offline or unreachable `/api/auth/*`).
- Every created and modified `.ts`/`.tsx` file stays strictly under 300 lines (`WorkspaceView.tsx` 298, `tests/lib/authAndWorkspace.test.ts` 277, `authService.ts` 266, `scenarioStore.ts` 247, `HeaderBar.tsx` 165, `syncManager.ts` 158, `useCloudSync.ts` 107).
- All newly created files scanned clean for `Math.random(`, `dangerouslySetInnerHTML`, `eval(`, and `console.*`; zero new npm packages added.
- Benign Rollup upstream `@__PURE__` comment-position notices inside `node_modules/zod/v4/core/{regexes,util}.js` remain unchanged; build exits `0`.
