# Prompt 13 — Multi-User PBKDF2 Login System, Per-User Scenario Workspaces & `+ New Plan` Wizard

## Role & Rules
You are the **Writer** (code executor). Follow `PROJECT_MEMORY.md` and `docs/prompts/README.md` strictly.
- **Zero new packages** — use native Web Crypto (`globalThis.crypto.subtle`, `crypto.getRandomValues`) and existing `zod`.
- **Strict Security Rules:**
  - **PBKDF2-HMAC-SHA256**, **`100,000` iterations**, **random 16-byte CSPRNG salt**, `256`-bit key, stored as `pbkdf2_sha256$<iterations>$<saltHex>$<hashHex>`.
  - **Constant-time verification:** XOR byte comparison (`diff |= a ^ b`), bound iterations (`10_000..1_000_000`), zero plaintext passwords in code or `localStorage`.
  - **Zero auth-bypass:** Wrong password for an existing account MUST ALWAYS throw `AuthError('INVALID_CREDENTIALS', ...)`. Never silently accept or overwrite an existing account.
  - Validate every `localStorage` read with Zod before trusting it.
  - Zero `Math.random()` (use `generateSecureId`), zero `any`, zero `console.*` in `src/` or `api/`, zero dynamic bracket indexing `obj[key]`, every `.ts` / `.tsx` file **strictly under 300 lines**.
- Do **not** do the full visual UI declutter redesign yet (that belongs to P14); keep P13 focused on rock-solid Auth + Multi-Plan Workspaces + `+ New Plan` Wizard!

## Read First
- `PROJECT_MEMORY.md`
- `docs/prompts/README.md`
- `src/engine/defaults.ts`
- `src/engine/sanitize.ts`
- `src/data/presets.ts`
- `src/App.tsx`
- `src/components/layout/HeaderBar.tsx`

---

## Task 1 — PBKDF2 Password Hasher & Multi-User Auth Service (`src/lib/auth/`)

### 1.1 `src/lib/auth/passwordHasher.ts` (< 120 lines)
Exports:
- `PBKDF2_ITERATIONS = 100_000`, `SALT_BYTES = 16`, `KEY_BITS = 256`.
- `constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean`:
  - Returns `false` if `a.byteLength !== b.byteLength`.
  - Loops `for (let i = 0; i < a.byteLength; i++) diff |= (a.at(i) ?? 0) ^ (b.at(i) ?? 0);` and returns `diff === 0`.
- `hashPassword(password: string): Promise<string>`:
  - Generates random `16`-byte salt via `globalThis.crypto.getRandomValues(new Uint8Array(16))`.
  - Derives 256-bit key via `globalThis.crypto.subtle.importKey('raw', ..., 'PBKDF2', false, ['deriveBits'])` + `deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, key, 256)`.
  - Returns `pbkdf2_sha256$100000$<saltHex>$<hashHex>`.
- `verifyPassword(password: string, storedHash: string): Promise<boolean>`:
  - Parses `pbkdf2_sha256$<iter>$<saltHex>$<hashHex>`; rejects malformed format or iterations outside `10_000..1_000_000`.
  - Re-derives key with stored salt & iterations and compares using `constantTimeEqualBytes`.

### 1.2 `src/lib/auth/authService.ts` (< 200 lines)
Exports:
- `AuthErrorCode = 'INVALID_INPUT' | 'EMAIL_IN_USE' | 'INVALID_CREDENTIALS'`
- `AuthError extends Error` with `readonly code: AuthErrorCode`.
- `UserSession = { userId: string; name: string; email: string; isDemo: boolean }`.
- Zod-validated `localStorage` store (`crisis-manager-accounts-v1` and `crisis-manager-session-v1`), wrapped safely in `try/catch`.
- `signUp(input: { name: string; email: string; password: string }): Promise<UserSession>`:
  - Sanitizes `name` via `sanitizeText(name, 80)` (`min 2` chars); normalizes `email = email.trim().toLowerCase()` (validated via Zod `.email()`); requires `password.length >= 8 && password.length <= 128`.
  - If an account with `email` already exists -> throw `new AuthError('EMAIL_IN_USE', 'An account with this email already exists')`.
  - Hashes password with `hashPassword`, creates `userId = generateSecureId('USR')`, persists account (`{ userId, name, email, passwordHash }`), sets active session, returns session.
- `signIn(input: { email: string; password: string }): Promise<UserSession>`:
  - Normalizes `email`; looks up account; if missing OR `!(await verifyPassword(password, account.passwordHash))` -> throw `new AuthError('INVALID_CREDENTIALS', 'Invalid email or password')`.
  - Sets active session and returns `{ userId, name, email, isDemo: false }`.
- `signInDemoWorkspace(): UserSession`:
  - Creates & persists `{ userId: 'demo-workspace', name: 'Demo Organizer', email: 'demo@crisismanager.local', isDemo: true }` (strictly isolated from any real registered user accounts).
- `getActiveSession(): UserSession | null` (Zod-validated read from `localStorage`).
- `signOut(): void` (removes `crisis-manager-session-v1`).

---

## Task 2 — Per-User Multi-Scenario Workspace Store (`src/lib/workspace/scenarioStore.ts`, < 210 lines)

Each signed-in user owns their own saved scenario plans (e.g. *College Tech Fest 2026*, *College Cultural Event*, *Official Demo Case*) stored strictly under `crisis-manager-plans-v1:${userId}`:

- `export interface SavedPlan { id: string; scenario: Scenario; updatedAt: string; }`
- `export interface CreatePlanInput { name: string; totalAttendees: number; budget: number; days: number; slotsPerDay: number; volunteerCostPerSlot: number; fixedOverhead: number; venueCount: number; volunteerCount: number; includeStarterEvents: boolean; }`
- Export:
  1. `loadUserPlans(userId: string): SavedPlan[]` — reads & validates via Zod (`z.array(SavedPlanSchema)` with `ScenarioSchema`). If missing/empty/corrupt, seeds 3 clean starter plans from `SCENARIO_PRESETS` (`College Tech Fest 2026`, `Official Demo Case`, `Cascade Recovery`), saves them, and returns them.
  2. `saveUserPlans(userId: string, plans: readonly SavedPlan[]): void`
  3. `createPlanFromWizard(input: CreatePlanInput): SavedPlan` — builds a 100% schema-valid, solver-`VALID` `Scenario`:
     - Generates `days × slotsPerDay` chronological slots (`D1S1`..`D{days}S{slotsPerDay}`, 90-min blocks starting `09:00`).
     - Generates `venueCount` realistic venues (`V01`..`V{n}`) with graduated capacities (`120..1200`) and costs.
     - Generates `volunteerCount` volunteers (`VOL01`..`VOL{n}`) covering all slots by default (editable afterwards).
     - If `includeStarterEvents` is true (default), creates 3 realistic starter events (`Opening Keynote`, `Hands-on Workshop`, `Main Showcase`) scaled safely to fit the chosen `budget` and `venues` (`parseScenarioStrict` validated!). If false, creates 1 editable placeholder event (`E01 — First Event`) so `ScenarioSchema` (`events.length >= 1`) is always satisfied and user can edit/add events immediately!
  4. `duplicatePlan(plans: readonly SavedPlan[], planId: string): { plans: SavedPlan[]; created: SavedPlan } | null`
  5. `deletePlan(plans: readonly SavedPlan[], planId: string): SavedPlan[]` (never deletes the last remaining plan).

---

## Task 3 — Auth Screen & `+ New Plan` Creation Wizard (`src/components/auth/` & `src/components/modals/`)

1. **`src/components/auth/AuthScreen.tsx` (< 210 lines):**
   - Clean, centered Light + Dark login/signup page with skip-to-main link, `<main id="main-content" tabIndex={-1}>`, and a top-right Light/Dark theme toggle button.
   - Brand header (`Crisis Manager — Multi-User Festival Disruption Planner`).
   - `Sign In` / `Create Account` tabs (`role="tablist"`, `role="tab"`, `aria-selected`).
   - Explicit `<label htmlFor>` inputs: `Full Name` (Create Account only), `Email Address`, `Password (min 8 chars)`.
   - Inline `role="alert"` error message on invalid input / `EMAIL_IN_USE` / `INVALID_CREDENTIALS`.
   - Divider + prominent secondary button: **`Continue with Demo Workspace (1-Click)`** calling `onDemoSignIn()` so evaluators/judges can enter immediately without typing credentials.

2. **`src/components/modals/CreatePlanModal.tsx` (< 240 lines, lazy-loaded):**
   - Accessible dialog (`role="dialog"`, `aria-modal="true"`, `aria-labelledby`, `Escape` closes).
   - Prompts the user for all key festival inputs, pre-filled cleanly from `DEFAULT_CSV_IMPORT_DEFAULTS` (so submitting with only a Plan Name works immediately without breaking!):
     - `Plan Name` (e.g. `"College Cultural Fest 2026"`)
     - `Total Attendees` (default `5000`)
     - `Available Budget (INR)` (default `500000`)
     - `Days` (`1..7`, default `2`) & `Slots / Day` (`1..8`, default `6`)
     - `Volunteer Cost / Slot (INR)` (default `200`) & `Fixed Overhead (INR)` (default `35000`)
     - `Initial Venues` (`1..20`, default `5`) & `Initial Volunteers` (`1..100`, default `20`)
     - Checkbox: `Seed 3 editable starter events` (default `true`).
   - Submit calls `createPlanFromWizard`, adds the new plan to the user's saved plans, switches to it, and opens the `Edit Scenario` tab (or stays on Schedule if starter events included) so the user can immediately create/edit events!

---

## Task 4 — Wire Auth Gate & Multi-Plan Switcher (`src/App.tsx`, `HeaderBar.tsx`) + Tests

1. **`src/App.tsx` & `src/components/layout/HeaderBar.tsx`:**
   - Initialize `session` from `getActiveSession()`. When `session === null`, render `<AuthScreen theme={theme} onToggleTheme={handleToggleTheme} onAuthenticated={...} />`.
   - When signed in: load `plans = loadUserPlans(session.userId)` and track `activePlanId`. Every edit in `Edit Scenario`, `Import`, or `+ Disruption` persists cleanly via `saveUserPlans(session.userId, nextPlans)`.
   - `HeaderBar.tsx` replaces the static preset dropdown with the user's **My Plans** `<select id="plan-select">` (listing all saved plans in `plans`), a `+ New Plan` button opening lazy `CreatePlanModal`, and a clean user chip (`session.name` + `Sign Out` button).
   - `ScenarioEditorView.tsx`: add `Duplicate Plan` and `Delete Plan` (disabled if `plans.length <= 1`) buttons alongside `Reset`.

2. **Tests:**
   - **Create `tests/lib/authAndWorkspace.test.ts`** (`// @vitest-environment jsdom`):
     - `hashPassword` produces unique salts for identical passwords; `verifyPassword` returns `true` for correct password, `false` for wrong password.
     - `signUp` -> `signOut` -> `signIn` succeeds; wrong password on existing account throws `AuthError('INVALID_CREDENTIALS')` (proving zero auth-bypass!); duplicate email throws `AuthError('EMAIL_IN_USE')`.
     - Per-user isolation: plans created under User A (`"College Cultural Fest"`) do NOT appear in `loadUserPlans(userB.userId)`.
     - `createPlanFromWizard` with custom values (`"Cultural Fest"`, `3000` attendees, `400000` budget, `3` days, `4` slots/day) produces a valid scenario passing `solveScenario` with `validation.valid === true`!
   - **Update `tests/ui/appRequirementsAndTheme.test.tsx` & `tests/ui/scenarioEditorAndCsv.test.tsx`:**
     - Because unauthenticated load now renders `AuthScreen` first, enter via clicking `Continue with Demo Workspace (1-Click)` in `beforeEach` / helper (and add a test verifying `AuthScreen` renders on cold start, supports switching to `Create Account`, and `Sign Out` returns to `AuthScreen`!), plus verify `+ New Plan` wizard creates and switches to a new scenario!

---

## Verify (All Must Exit `0` With `0` Warnings)

```bash
npm run typecheck
npm run lint
npm test
npm run check-data
npm run build
npm audit --omit=dev
```

## Commit & Push
1. Write `docs/reports/13-report.md`.
2. Commit all changes with message:
   `feat(p13): add multi-user PBKDF2 auth, per-user multi-scenario workspaces, and new-plan wizard`
3. Push: `git push origin main`
4. Stop and wait for Prompt 14.
