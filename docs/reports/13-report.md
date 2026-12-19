# Report 13 — Multi-User PBKDF2 Login System, Per-User Scenario Workspaces & `+ New Plan` Wizard

## Files Created / Modified
- `src/lib/auth/passwordHasher.ts` (101 lines) — Web Crypto PBKDF2-HMAC-SHA256 (`100,000` iterations, random 16-byte CSPRNG salt, 256-bit key), `pbkdf2_sha256$<iter>$<saltHex>$<hashHex>` format, iteration bounds (`10_000..1_000_000`), and `constantTimeEqualBytes` XOR verifier.
- `src/lib/auth/authService.ts` (173 lines) — `AuthError` (`INVALID_INPUT` | `EMAIL_IN_USE` | `INVALID_CREDENTIALS`), `UserSession`, Zod-validated `localStorage` account/session stores (`crisis-manager-accounts-v1`, `crisis-manager-session-v1`), `signUp`, `signIn` (strict wrong-password rejection, zero bypass), `signInDemoWorkspace`, `getActiveSession`, and `signOut`.
- `src/lib/workspace/scenarioStore.ts` (247 lines) — per-user Zod-validated store (`crisis-manager-plans-v1:${userId}`), automatic seeding of 3 starter plans (`College Tech Fest 2026`, `Official Demo Case`, `Cascade Recovery`), `loadUserPlans`, `saveUserPlans`, `createPlanFromWizard`, `duplicatePlan`, and `deletePlan` (never deletes the last remaining plan).
- `src/components/auth/AuthScreen.tsx` (246 lines) — accessible Light + Dark login/signup screen with skip link, `<main>`, theme toggle, `Sign In` / `Create Account` ARIA tabs, explicit `<label htmlFor>` fields, `role="alert"` errors, and `Continue with Demo Workspace (1-Click)`.
- `src/components/modals/CreatePlanModal.tsx` (261 lines) — lazy-loaded accessible dialog pre-filled from `DEFAULT_CSV_IMPORT_DEFAULTS` for creating a new custom festival plan (name, attendees, budget, days, slots/day, volunteer cost/slot, fixed overhead, venues, volunteers, starter-events toggle).
- `src/components/WorkspaceView.tsx` (283 lines) — authenticated workspace container keyed by `session.userId` so cross-user React state can never leak; persists all edits/imports/disruptions via `saveUserPlans`, mounts lazy `CreatePlanModal`, and wires `duplicatePlan` / `deletePlan`.
- `src/App.tsx` (44 lines) — thin root owning `theme` and `session`, rendering `<AuthScreen>` when signed out and keyed `<WorkspaceView>` when signed in.
- `src/components/layout/HeaderBar.tsx` (184 lines) — replaced static preset dropdown with `My Plans` (`#plan-select`), added `+ New Plan` button, and added user chip (`session.name` + `Sign Out`).
- `src/components/editor/ScenarioEditorView.tsx` (123 lines) — added `Duplicate Plan` and `Delete Plan` (disabled when `plans.length <= 1`) buttons alongside `Reset to Preset Defaults`.
- `tests/lib/authAndWorkspace.test.ts` (148 lines) — 4 tests verifying unique-salt PBKDF2 hashing/constant-time verify/malformed hash rejection, `signUp`/`signOut`/`signIn` + `INVALID_CREDENTIALS` + `EMAIL_IN_USE`, strict per-user plan isolation + last-plan delete protection, and `createPlanFromWizard` validity with and without starter events.
- `tests/ui/appRequirementsAndTheme.test.tsx` (126 lines) — enters Demo Workspace in helper; added Test 0 (cold-start `AuthScreen`, `Create Account`, Demo login, `Sign Out`) and Test 6 (`+ New Plan` wizard creation).
- `tests/ui/scenarioEditorAndCsv.test.tsx` (81 lines) — enters Demo Workspace via `Continue with Demo Workspace (1-Click)` before editing/importing tests.

## Verification Output
- `npm run typecheck`: exit `0` (0 errors)
- `npm run lint`: exit `0` (`eslint . --max-warnings 0`, 0 warnings)
- `npm test`: exit `0` — 19 passed (19 test files), 94 passed (94 tests) in 3.36s
- `npm run check-data`: exit `0`
  - `default-scenario.json`: S0 `30/30` `₹4,80,300` rem `₹19,700` `VALID` | Final(S3) `23 act/7 cxl` `₹3,35,900` rem `₹14,100` `VALID`
  - `demo-case.json`: S0 `6/6` `₹4,63,250` rem `₹36,750` `VALID` | Final(S2) `5 act/1 cxl` `₹3,35,750` rem `₹14,250` `VALID`
  - `cascade-recovery.json`: S0 `5/5` `₹2,84,750` rem `₹15,250` `VALID` | Final(S3) `5 act/0 cxl` `₹2,78,250` rem `₹26,750` `VALID`
- `npm run build`: exit `0` (`181 modules transformed`, built in 1.88s)
  - `dist/index.html` 0.68 kB (gzip 0.37 kB)
  - `dist/assets/index-Cf6eDKkc.css` 42.44 kB (gzip 7.70 kB)
  - `dist/assets/ApiInfoModal-K1ly49fE.js` 4.84 kB (gzip 1.83 kB)
  - `dist/assets/CreatePlanModal-C8i1x8_Z.js` 6.16 kB (gzip 1.84 kB)
  - `dist/assets/AddDisruptionModal-CDMm4VCK.js` 15.00 kB (gzip 4.15 kB)
  - `dist/assets/ScenarioEditorView-LymHUofp.js` 23.83 kB (gzip 4.96 kB)
  - `dist/assets/ImportExportModal-CpSl6j73.js` 29.21 kB (gzip 9.44 kB)
  - `dist/assets/zod-vendor-Dxl-OBfN.js` 91.31 kB (gzip 26.04 kB)
  - `dist/assets/index-DwlkaZF0.js` 146.50 kB (gzip 37.26 kB)
  - `dist/assets/react-vendor-CI6SGl1L.js` 223.08 kB (gzip 69.17 kB)
- `npm audit --omit=dev`: exit `0` (`found 0 vulnerabilities`)

## Notes / Edge Cases Observed
- Extracted `WorkspaceView.tsx` keyed by `session.userId` so signing out or switching accounts completely resets in-memory workspace state alongside strict `crisis-manager-plans-v1:${userId}` storage isolation.
- `WorkspaceView.tsx` initially hit 303 lines and was compacted cleanly to 283 lines so every `.ts`/`.tsx` file stays strictly under 300 lines.
- `CreatePlanModal` code-splits into its own lazy chunk (`6.16 kB`, gzip `1.84 kB`).
- Zero plaintext passwords appear anywhere in code or `localStorage`; all newly created files scanned clean for `Math.random(`, `dangerouslySetInnerHTML`, `eval(`, and `console.*`; zero new packages added.
- Benign Rollup upstream `@__PURE__` comment-position notices inside `node_modules/zod/v4/core/{regexes,util}.js` remain unchanged; build exits `0`.
