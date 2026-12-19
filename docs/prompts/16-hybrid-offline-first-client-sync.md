# Prompt 16 — Hybrid Offline-First Client Sync, Cloud Auth Integration & Sync Status Pill

> **Role:** Pure Code Writer. Follow every specification below literally. Do not add npm packages, weaken any security/lint/test rule, or exceed the 300-line file cap.
> **Before editing:** Read `PROJECT_MEMORY.md` first. Never scan `node_modules/` or `dist/`.

---

## Goal

Connect the browser SPA to our server-only Supabase endpoints (`/api/auth/signup`, `/api/auth/signin`, `/api/plans/sync`) so that:
1. **Demo Workspace (`session.isDemo === true`):** Strictly **localStorage only**. Zero `fetch` calls ever hit `/api/auth/*` or `/api/plans/sync` — enforced directly in `authService.ts` and `syncManager.ts`.
2. **Registered Users (`session.isDemo === false`):** **Hybrid Cloud + Offline-First LocalStorage**:
   - Sign-Up and Sign-In authenticate with `/api/auth/signup` and `/api/auth/signin` (storing signed `token` + local PBKDF2 offline mirror).
   - If the server rejects credentials (`401`) or duplicate email (`409`), throw `AuthError('INVALID_CREDENTIALS')` / `AuthError('EMAIL_IN_USE')` immediately — **NEVER fall back to local on `401`/`409` (zero wrong-password bypass)**.
   - ONLY when offline or server returns `503` / network error, fall back to local PBKDF2 auth so the user can keep working locally.
   - Every plan create/edit/duplicate/delete writes to `localStorage` immediately, records deletion tombstones, marks `pendingSync = true`, and automatically syncs to `POST /api/plans/sync` on sign-in, debounced after edits (`1200ms`), on `window.online`, and via a manual `Retry` button in `HeaderBar`.

---

## Step-by-Step Implementation

### 1. Upgrade `src/lib/auth/authService.ts` (< 240 lines)

- Extend `UserSession`:
  ```ts
  export interface UserSession {
    userId: string;
    name: string;
    email: string;
    isDemo: boolean;
    token?: string;
    authMode?: 'cloud' | 'local';
  }
  ```
- Update `UserSessionSchema` to validate optional `token: z.string().min(1).max(4096).optional()` and `authMode: z.enum(['cloud', 'local']).optional()`.
- Add `const CloudAuthResponseSchema = z.object({ ok: z.literal(true), session: z.object({ userId: z.string().min(1).max(64), name: z.string().min(1).max(80), email: z.string().email().max(160), isDemo: z.literal(false) }), token: z.string().min(1).max(4096) });`
- Add helper `upsertLocalAccountMirror(account: StoredAccount): void` that replaces/adds the account by `email` in `crisis-manager-accounts-v1` (wrapping `localStorage` errors cleanly so restricted browsers never crash cloud login).
- Update `signUp(input: { name: string; email: string; password: string }, options?: { fetchImpl?: typeof fetch }): Promise<UserSession>`:
  1. Perform the exact same client-side name/email/password validation first. Reject `normalizedEmail === 'demo@crisismanager.local'` with `AuthError('INVALID_INPUT', 'Demo email is reserved for Demo Workspace')`.
  2. Attempt `POST /api/auth/signup` using `const fetchFn = options?.fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch : undefined)` with `AbortSignal.timeout(8_000)`:
     - If `res.status === 201` (or `res.ok`): parse JSON with `CloudAuthResponseSchema`. If valid, hash password locally and call `upsertLocalAccountMirror(...)`, save & return `{ ...parsed.data.session, token: parsed.data.token, authMode: 'cloud' }`.
     - If `res.status === 409`: throw `new AuthError('EMAIL_IN_USE', 'An account with this email already exists')`.
     - If `res.status === 400 || res.status === 403`: extract safe `error.message` if present and throw `new AuthError('INVALID_INPUT', msg)`.
     - If `res.status === 503` or `fetch` throws (offline / jsdom / server unreachable): fall through to the existing local PBKDF2 signup path (still checking local duplicate email -> `EMAIL_IN_USE`, returning `{ userId, name: cleanName, email: normalizedEmail, isDemo: false, authMode: 'local' }`).
- Update `signIn(input: { email: string; password: string }, options?: { fetchImpl?: typeof fetch }): Promise<UserSession>`:
  1. Perform email/password presence check first.
  2. Attempt `POST /api/auth/signin` (8s timeout):
     - If `res.ok`: parse JSON with `CloudAuthResponseSchema`. If valid, hash password locally and call `upsertLocalAccountMirror(...)`, save & return `{ ...parsed.data.session, token: parsed.data.token, authMode: 'cloud' }`.
     - If `res.status === 401`: throw `new AuthError('INVALID_CREDENTIALS', 'Invalid email or password')` — **NEVER fall back to local on `401`**.
     - If `res.status === 503` or `fetch` throws (offline / jsdom / server unreachable): fall through to local PBKDF2 verification (still strictly checking `verifyPassword`, throwing `INVALID_CREDENTIALS` on mismatch).
- Keep `signInDemoWorkspace()` strictly local (`isDemo: true`, `authMode: 'local'`, no `token`, zero `fetch` calls).

### 2. Create `src/lib/workspace/syncManager.ts` (< 190 lines)

Pure, testable offline-first sync module:
- Export types:
  ```ts
  export interface PlanTombstone {
    id: string;
    deletedAt: string;
  }

  export interface UserSyncMeta {
    pendingSync: boolean;
    tombstones: PlanTombstone[];
    lastSyncedAt?: string;
  }

  export type SyncStatus = 'demo-local' | 'synced' | 'syncing' | 'offline-pending' | 'local-only';

  export interface SyncPlansResult {
    status: SyncStatus;
    plans: SavedPlan[];
    syncedAt?: string;
    message?: string;
  }
  ```
- Storage key: `const SYNC_META_KEY_PREFIX = 'crisis-manager-sync-v1:';`
- Zod schemas validating `UserSyncMeta` and the `/api/plans/sync` 200 response (`ok: true`, `plans: z.array(SavedPlanSchema)`, `syncedAt: z.string()`).
- Export helpers:
  - `loadSyncMeta(userId: string): UserSyncMeta` (returns `{ pendingSync: false, tombstones: [] }` on missing/corrupt data).
  - `saveSyncMeta(userId: string, meta: UserSyncMeta): void`
  - `markPendingSync(userId: string): void`
  - `recordPlanTombstone(userId: string, planId: string, deletedAt = new Date().toISOString()): void` (appends/updates tombstone for `planId`, caps at 50 entries, sets `pendingSync = true`).
  - `syncUserPlans(session: UserSession, localPlans: readonly SavedPlan[], options?: { fetchImpl?: typeof fetch; isOnline?: boolean }): Promise<SyncPlansResult>`:
    1. **HARD DEMO GUARD:** If `session.isDemo || session.userId === 'demo-workspace'`, return `{ status: 'demo-local', plans: [...localPlans] }` immediately — **never call `fetch`**.
    2. If `!session.token`, return `{ status: 'local-only', plans: [...localPlans] }`.
    3. Check online status: `const online = options?.isOnline ?? (typeof navigator === 'undefined' ? true : navigator.onLine !== false);`. If `!online`, call `markPendingSync(session.userId)` and return `{ status: 'offline-pending', plans: [...localPlans], message: 'Offline — saved locally' }`.
    4. Load `meta = loadSyncMeta(session.userId)`.
    5. Call `POST /api/plans/sync` (`AbortSignal.timeout(8_000)`) with:
       - Headers: `'Content-Type': 'application/json'`, `Authorization: Bearer ${session.token}`
       - Body: `JSON.stringify({ plans: localPlans, tombstones: meta.tombstones })`
    6. On `res.ok`: validate response with Zod. If `parsed.data.plans.length > 0`, persist `saveUserPlans(session.userId, parsed.data.plans)`. Clear tombstones & `pendingSync = false`, set `lastSyncedAt = parsed.data.syncedAt`, return `{ status: 'synced', plans: parsed.data.plans.length > 0 ? parsed.data.plans : [...localPlans], syncedAt: parsed.data.syncedAt }`.
    7. On `res.status === 401 || res.status === 403`: return `{ status: 'local-only', plans: [...localPlans], message: 'Sign in again to resume cloud sync' }`.
    8. On `res.status === 503` or any network error: call `markPendingSync(session.userId)` and return `{ status: 'offline-pending', plans: [...localPlans], message: 'Offline — saved locally' }`.

### 3. Create `src/lib/workspace/useCloudSync.ts` (< 95 lines)

React hook keeping `WorkspaceView.tsx` clean and under 300 lines:
- Signature:
  ```ts
  export function useCloudSync(params: {
    session: UserSession;
    plans: readonly SavedPlan[];
    onApplyMergedPlans: (merged: SavedPlan[]) => void;
  }): {
    syncStatus: SyncStatus;
    triggerSync: () => void;
    markLocalMutation: () => void;
    markPlanDeleted: (planId: string) => void;
  }
  ```
- Behavior:
  - Initial `syncStatus`: `session.isDemo ? 'demo-local' : session.token ? 'syncing' : 'local-only'`.
  - Keep a `plansRef` synced to latest `plans` and an `inFlightRef` guard against overlapping syncs.
  - Run an initial `syncUserPlans` on mount ONLY when `!session.isDemo && Boolean(session.token)`. If merged plans differ (by length or IDs/`updatedAt`), call `onApplyMergedPlans(result.plans)`.
  - When `markLocalMutation()` is called (non-demo user with token): call `markPendingSync(session.userId)`, schedule a debounced `1200ms` sync timer (clean up timer on unmount).
  - When `markPlanDeleted(planId)` is called (non-demo user): call `recordPlanTombstone(session.userId, planId)` and schedule the debounced sync timer.
  - Register `window.addEventListener('online', handleOnline)` and `window.addEventListener('offline', handleOffline)` ONLY when `!session.isDemo && Boolean(session.token)`:
    - `online`: immediately call `triggerSync()`.
    - `offline`: set `syncStatus('offline-pending')`.

### 4. Wire into `src/components/WorkspaceView.tsx` (< 295 lines) and `src/components/layout/HeaderBar.tsx` (< 165 lines)

- **`WorkspaceView.tsx`**:
  - Use `useCloudSync({ session, plans, onApplyMergedPlans })`.
  - In `updateActiveScenario`, `handleCreatePlan`, `handleDuplicatePlan`: call `markLocalMutation()`.
  - In `handleDeletePlan`: call `markPlanDeleted(resolvedPlanId)`.
  - Pass `syncStatus` and `onRetrySync={triggerSync}` to `<HeaderBar />`.
- **`HeaderBar.tsx`**:
  - Accept `syncStatus: SyncStatus` and `onRetrySync: () => void`.
  - Render one compact, accessible status pill right beside the user chip:
    - `'demo-local'`: `<span className="...">Demo · Local</span>`
    - `'synced'`: `<button type="button" onClick={onRetrySync} title="Synced to cloud — click to refresh" ...>Synced</button>` (with subtle emerald indicator dot `aria-hidden="true"`)
    - `'syncing'`: `<span ...>Syncing…</span>`
    - `'offline-pending'`: `<button type="button" onClick={onRetrySync} title="Saved locally — click to retry cloud sync" ...>Offline · Retry</button>` (subtle amber styling)
    - `'local-only'`: `<span ...>Local Only</span>`

### 5. Update `tests/lib/authAndWorkspace.test.ts` (< 270 lines) and `README.md`

- **`tests/lib/authAndWorkspace.test.ts`**: Keep all 4 existing tests passing AND add 3 focused tests:
  1. **Demo Workspace strict local-only isolation:** Call `signInDemoWorkspace()`, pass a spy `fetchImpl` to `syncUserPlans(demoSession, plans, { fetchImpl })` -> assert `fetchImpl` was called `0` times and `result.status === 'demo-local'`.
  2. **Cloud Auth + zero wrong-password bypass + offline fallback:**
     - Mock `fetchImpl` returning `201` on `/api/auth/signup` -> assert `session.token` is set and `session.authMode === 'cloud'`.
     - Mock `fetchImpl` returning `401` on `/api/auth/signin` -> assert `AuthError('INVALID_CREDENTIALS')` is thrown (NO local fallback even though local mirror exists!).
     - Mock `fetchImpl` throwing `TypeError('Failed to fetch')` on `/api/auth/signin` -> assert offline local PBKDF2 fallback succeeds ONLY for the correct password and STILL throws `INVALID_CREDENTIALS` for a wrong password.
  3. **Offline queue + tombstone sync on reconnect:**
     - Call `recordPlanTombstone(user.userId, deletedId)` and `syncUserPlans(cloudSession, [localPlan], { isOnline: false, fetchImpl })` -> assert `status === 'offline-pending'` and `loadSyncMeta(user.userId).pendingSync === true`.
     - Re-run `syncUserPlans` with `isOnline: true` and mock `200` response returning `[localPlan, remotePlan]` -> assert request sent `Authorization: Bearer <token>`, included the tombstone, returned `status === 'synced'`, updated `localStorage` with both plans, and cleared `tombstones` + `pendingSync`.
- **`README.md`**: Add a short, clear **Hybrid Storage & Cloud Sync** section documenting:
  - Demo Workspace = 100% browser `localStorage` (never touches cloud).
  - Registered Accounts = Supabase Postgres via server-only proxy (`docs/supabase-schema.sql`) + offline-first `localStorage` queue with automatic reconnect sync.
  - Optional server env vars: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SIGNING_SECRET`.

---

## Verification Gates (All Must Exit 0)

1. `npm.cmd run typecheck`
2. `npm.cmd run lint` (`--max-warnings 0`, `eslint-plugin-security` clean, zero `console.*`)
3. `npm.cmd test` (all existing + new hybrid sync tests pass)
4. `npm.cmd run check-data`
5. `npm.cmd run build` (no chunk warnings, `sourcemap: false`)
6. `npm.cmd audit --omit=dev` (0 vulnerabilities)
7. Verify every created/modified `.ts`/`.tsx` file is under 300 lines (hard max 350).

## Report & Commit

1. Write a concise summary in `docs/reports/16-report.md` listing files created/modified and verification results.
2. Commit with message `feat(sync): wire hybrid Supabase cloud sync with offline-first queue and strict demo isolation` and push to `origin main`.
3. Stop after pushing.
