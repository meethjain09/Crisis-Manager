# Prompt 15 — Supabase Cloud Storage Schema & Server-Only Auth/Sync API

> **Role:** Pure Code Writer. Follow every specification below literally. Do not invent features, add npm packages, or weaken any security/lint/test rule.
> **Before editing:** Read `PROJECT_MEMORY.md` first. Never scan `node_modules/` or `dist/`.
> **CRITICAL ESM RULE:** Because `package.json` has `"type": "module"`, EVERY relative import inside `api/**` MUST end with `.js` (for example `'../_lib/env.js'`, `'../../src/lib/auth/passwordHasher.js'`, `'../../src/engine/index.js'`). Omitting `.js` breaks Vercel serverless functions at runtime.

---

## Goal

Add a server-only Supabase PostgREST proxy for cross-device user accounts and scenario plan sync with:
- **Zero new npm dependencies** (use built-in Node `fetch` + `AbortSignal.timeout(8_000)`).
- **Zero `VITE_*` secrets** (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SIGNING_SECRET` stay strictly server-side).
- **Strict Demo Workspace Isolation:** `userId === 'demo-workspace'` (or `isDemo === true`) is NEVER allowed to issue a cloud session token or access `/api/plans/sync` (`403 FORBIDDEN`).
- **Offline/Unconfigured Safety:** When Supabase env vars are absent, `/api/health` reports `cloudStorageConfigured: false` and `/api/auth/*` + `/api/plans/sync` cleanly return `503 SERVICE_UNAVAILABLE` so the client seamlessly stays local-only.

---

## Step-by-Step Implementation

### 1. Create `docs/supabase-schema.sql`

Write the exact idempotent Postgres schema with default-deny Row Level Security (no `anon` policies; only server `service_role` accesses the tables):

```sql
create table if not exists public.app_users (
  user_id text primary key,
  email text unique not null,
  name text not null,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.user_plans (
  user_id text not null references public.app_users(user_id) on delete cascade,
  plan_id text not null,
  scenario_json jsonb not null,
  updated_at timestamptz not null,
  deleted boolean not null default false,
  primary key (user_id, plan_id)
);

create index if not exists idx_user_plans_user_updated
  on public.user_plans (user_id, updated_at desc);

-- Default-deny all direct client/anon PostgREST access; only server service_role writes.
alter table public.app_users enable row level security;
alter table public.user_plans enable row level security;
```

### 2. Update `.env.example`, `api/_lib/env.ts`, and `api/_lib/errors.ts`

- **`.env.example`**: Append (with empty values):
  ```dotenv
  SUPABASE_URL=
  SUPABASE_SERVICE_ROLE_KEY=
  SESSION_SIGNING_SECRET=
  ```
- **`api/_lib/env.ts`**:
  - Add 3 optional fields to `ServerEnv`:
    - `supabaseUrl: string | undefined`
    - `supabaseServiceRoleKey: string | undefined`
    - `sessionSigningSecret: string | undefined`
  - Validate `supabaseUrl` with a Zod transform: if undefined/empty/placeholder -> `undefined`; otherwise parse with `new URL(...)`, require `protocol === 'https:'`, `username === ''`, `password === ''`, `search === ''`, `hash === ''`, and return `parsed.origin` (bare HTTPS origin without trailing slash).
  - Validate `supabaseServiceRoleKey` with `optionalSecretSchema`.
  - Validate `sessionSigningSecret` with `optionalSecretSchema` plus a refinement/check: if defined, require `length >= 16` (otherwise fail Zod validation with clear message).
  - Export helper:
    ```ts
    export function isCloudStorageConfigured(env: ServerEnv): boolean {
      return Boolean(env.supabaseUrl && env.supabaseServiceRoleKey && env.sessionSigningSecret);
    }
    ```
  - Read `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SIGNING_SECRET` inside `parseServerEnv`.
- **`api/_lib/errors.ts`**:
  - Add `'CONFLICT'` and `'SERVICE_UNAVAILABLE'` to `ApiErrorCode`.
  - Add `SUPABASE_SERVICE_ROLE_KEY` and `SESSION_SIGNING_SECRET` to the env-key redaction regex in `SECRET_PATTERNS`, plus a pattern for JWT-style tokens (`/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g`) so Supabase service keys are always redacted from error envelopes.

### 3. Create `api/_lib/sessionToken.ts` (< 120 lines)

Stateless HMAC-SHA256 signed session tokens using `node:crypto` (`createHmac`, `timingSafeEqual`):
- Define `export const DEMO_USER_ID = 'demo-workspace';`
- Define `export interface SessionTokenPayload`:
  ```ts
  export interface SessionTokenPayload {
    userId: string;
    email: string;
    name: string;
    isDemo: false;
    iat: number;
    exp: number;
  }
  ```
- `SESSION_TTL_SEC = 7 * 24 * 60 * 60` (7 days).
- `export function signSessionToken(user: { userId: string; email: string; name: string }, secret: string, nowMs = Date.now()): string`:
  - Throw an Error if `user.userId === DEMO_USER_ID` or `secret.length < 16`.
  - Encode JSON payload (`{ userId, email, name, isDemo: false, iat, exp }`) as `base64url`, compute HMAC-SHA256 over the encoded payload using `secret`, return `${encodedPayload}.${signatureBase64Url}`.
- `export function verifySessionToken(token: string, secret: string, nowMs = Date.now()): SessionTokenPayload | null`:
  - Split on `.` — must have exactly 2 non-empty parts.
  - Recompute expected HMAC-SHA256 signature and compare buffers with `timingSafeEqual` (checking equal `byteLength` first).
  - Decode JSON payload and validate with Zod (`userId`, `email`, `name`, `isDemo: z.literal(false)`, `iat`, `exp`).
  - Reject if `payload.userId === DEMO_USER_ID` or `payload.exp <= Math.floor(nowMs / 1000)`.
  - Return validated payload or `null`.
- `export function extractSessionToken(req: IncomingMessage): string | null`:
  - Read `x-session-token` header via `Reflect.get(req.headers, 'x-session-token')` first; if absent, read `authorization` header and strip leading `Bearer `.
  - Return trimmed non-empty string (max 4096 chars) or `null`.

### 4. Create `api/_lib/supabaseClient.ts` (< 180 lines)

Thin server-only PostgREST client using native `fetch` + `AbortSignal.timeout(8_000)` (no `@supabase/supabase-js`):
- `export const MAX_CLOUD_PLANS_PER_USER = 50;`
- `export class SupabaseRequestError extends Error` with `readonly status: number` and `readonly isConflict: boolean`.
- `export interface CloudUserRow { user_id: string; email: string; name: string; password_hash: string; }`
- `export interface CloudPlanRow { user_id: string; plan_id: string; scenario_json: unknown; updated_at: string; deleted: boolean; }`
- `export interface SupabaseClientConfig { url: string; serviceRoleKey: string; fetchImpl?: typeof fetch; }`
- Validate responses with Zod schemas (`CloudUserRowSchema`, `CloudPlanRowSchema`).
- Implement `export function createSupabaseClient(config: SupabaseClientConfig)` returning:
  - `findUserByEmail(email: string): Promise<CloudUserRow | null>`:
    `GET ${base}/rest/v1/app_users?email=eq.${encodeURIComponent(email)}&select=user_id,email,name,password_hash&limit=1`
  - `insertUser(row: CloudUserRow): Promise<void>`:
    `POST ${base}/rest/v1/app_users` with header `Prefer: return=minimal`. If status `409` (or body mentions duplicate key / `23505`), throw `SupabaseRequestError(409, true, 'Account already exists')`.
  - `listUserPlans(userId: string): Promise<CloudPlanRow[]>`:
    `GET ${base}/rest/v1/user_plans?user_id=eq.${encodeURIComponent(userId)}&select=user_id,plan_id,scenario_json,updated_at,deleted&order=updated_at.desc&limit=${MAX_CLOUD_PLANS_PER_USER}`
  - `upsertUserPlans(rows: readonly CloudPlanRow[]): Promise<void>`:
    If `rows.length === 0`, return immediately.
    `POST ${base}/rest/v1/user_plans?on_conflict=user_id,plan_id` with header `Prefer: resolution=merge-duplicates,return=minimal`.
- Always attach headers:
  - `apikey: config.serviceRoleKey`
  - `Authorization: Bearer ${config.serviceRoleKey}`
  - `Content-Type: application/json`
  - `Accept: application/json`
- Never include `serviceRoleKey` in any thrown error message.

### 5. Create Auth & Sync Endpoints

All three endpoints must:
- Use `runApiPipeline(req, res, { allowedMethods: ['POST'], env: resolvedEnv, limiter, skipAuth: true }, ...)`
- Accept optional `{ env?: ServerEnv; limiter?: SlidingWindowRateLimiter; fetchImpl?: typeof fetch }` in their `create*Handler(deps)` factory and export `default create*Handler();`.
- If `!isCloudStorageConfigured(env)`, return `sendError(res, 503, 'SERVICE_UNAVAILABLE', 'Cloud storage is not configured on this server', requestId)`.
- Use `.js` extensions on all relative imports!

#### A. `api/auth/signup.ts` (< 120 lines)
- Validate JSON body with Zod:
  - `name`: string (sanitized with `sanitizeText(raw, 80)`, require length >= 2)
  - `email`: string (trimmed, lowercased, `z.string().email().max(160)`)
  - `password`: string (length `8..128`)
- Reject `email === 'demo@crisismanager.local'` with `403 FORBIDDEN`.
- Hash password using `hashPassword` from `../../src/lib/auth/passwordHasher.js`.
- Generate `userId = generateSecureId('USR')` from `../../src/engine/index.js`.
- Check `findUserByEmail(email)` -> if exists, return `409 CONFLICT` (`An account with this email already exists`).
- Call `insertUser(...)` (catch `SupabaseRequestError` with `isConflict` -> `409 CONFLICT`; other Supabase errors -> `503 SERVICE_UNAVAILABLE`).
- Sign session token via `signSessionToken({ userId, email, name }, env.sessionSigningSecret!)`.
- Return `201`:
  ```json
  {
    "ok": true,
    "session": { "userId": "...", "name": "...", "email": "...", "isDemo": false },
    "token": "<signed-token>",
    "requestId": "..."
  }
  ```

#### B. `api/auth/signin.ts` (< 110 lines)
- Validate JSON body with Zod: `email` (trimmed, lowercased, email max 160), `password` (length `1..128`).
- Call `findUserByEmail(email)` (on Supabase failure -> `503 SERVICE_UNAVAILABLE`).
- If no user found OR `!(await verifyPassword(password, user.password_hash))` -> return `401 UNAUTHORIZED` (`Invalid email or password`). Never bypass password verification.
- Sign session token and return `200`:
  ```json
  {
    "ok": true,
    "session": { "userId": "...", "name": "...", "email": "...", "isDemo": false },
    "token": "<signed-token>",
    "requestId": "..."
  }
  ```

#### C. `api/plans/sync.ts` (< 180 lines)
- Authenticate request:
  - Extract token via `extractSessionToken(req)`.
  - If missing -> set `WWW-Authenticate: Bearer` and return `401 UNAUTHORIZED`.
  - If token payload decodes as demo OR `userId === DEMO_USER_ID` -> return `403 FORBIDDEN` (`Demo workspace is local-only and cannot sync to cloud storage`).
  - Verify token with `verifySessionToken(token, env.sessionSigningSecret!)` -> if `null`, set `WWW-Authenticate: Bearer` and return `401 UNAUTHORIZED`.
- Validate JSON body with Zod:
  ```ts
  const SyncPlanItemSchema = z.object({
    id: z.string().trim().min(1).max(64),
    scenario: ScenarioSchema,
    updatedAt: z.string().datetime({ offset: true }),
  });
  const SyncTombstoneSchema = z.object({
    id: z.string().trim().min(1).max(64),
    deletedAt: z.string().datetime({ offset: true }),
  });
  const SyncBodySchema = z.object({
    plans: z.array(SyncPlanItemSchema).max(50).default([]),
    tombstones: z.array(SyncTombstoneSchema).max(50).default([]),
  });
  ```
- Perform **Last-Write-Wins (LWW) Merge**:
  1. Fetch existing cloud rows via `supabase.listUserPlans(payload.userId)` (bounded `limit <= 50`).
  2. Put cloud rows in a `Map<string, CloudPlanRow>`.
  3. Build `toUpsert: CloudPlanRow[]` and `mergedActive: Map<string, { id: string; scenario: Scenario; updatedAt: string }>`:
     - Start with cloud rows: for each cloud row where `!row.deleted`, validate `row.scenario_json` with `ScenarioSchema.safeParse`; if valid, put into `mergedActive`.
     - Process client `plans`: parse timestamps (`Date.parse`). If no cloud row exists OR `clientTs > cloudTs`, record row in `toUpsert` (`deleted: false`) and set in `mergedActive`.
     - Process client `tombstones`: if no cloud row exists OR `tombstoneTs > existingTs` (comparing against both cloud row and any client plan with the same ID), record row in `toUpsert` (`deleted: true`, preserving existing `scenario_json` or `{}` if new) and delete from `mergedActive`.
  4. Cap `mergedActive` to the 50 most recently updated plans (sorted descending by `updatedAt`).
  5. If `toUpsert.length > 0`, call `supabase.upsertUserPlans(toUpsert)`.
  6. Return `200`:
     ```json
     {
       "ok": true,
       "plans": [ ... ],
       "syncedAt": "<ISO timestamp>",
       "pushedCount": 0,
       "requestId": "..."
     }
     ```
- Catch `SupabaseRequestError` / fetch network errors -> return `503 SERVICE_UNAVAILABLE` (`Cloud storage temporarily unavailable; changes remain saved locally`).

### 6. Update `api/health.ts` and `vite.config.ts`

- **`api/health.ts`**: Add `cloudStorageConfigured: isCloudStorageConfigured(env)` to the `200` JSON response (keep all existing fields intact).
- **`vite.config.ts`**: Import `createSignupHandler`, `createSigninHandler`, `createSyncPlansHandler` and mount `/api/auth/signup`, `/api/auth/signin`, `/api/plans/sync` in `localApiParityPlugin()`.

### 7. Add Tests (`tests/api/cloudSync.test.ts`, < 260 lines)

Use an in-memory mocked `fetchImpl` (no live network!) to test:
1. `GET /api/health` returns `cloudStorageConfigured: false` when Supabase env vars are missing, and `true` when `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SESSION_SIGNING_SECRET` are set.
2. `POST /api/auth/signup` + `POST /api/auth/signin`:
   - Creates account, stores PBKDF2 hash (not plaintext), returns signed token + `isDemo: false`.
   - Duplicate email returns `409 CONFLICT`.
   - Sign-in with correct password succeeds; wrong password returns `401 UNAUTHORIZED`.
   - Signup with `demo@crisismanager.local` returns `403 FORBIDDEN`.
3. `POST /api/plans/sync`:
   - Missing or invalid token returns `401 UNAUTHORIZED` with `WWW-Authenticate: Bearer`.
   - Forged/demo token or `demo-workspace` identity is rejected (`401`/`403`) and NEVER calls Supabase.
   - Last-write-wins merge: newer client plan overwrites older cloud plan; newer cloud plan is returned to client; tombstone with newer `deletedAt` deletes plan across devices and does not resurrect.
4. Graceful unconfigured/offline behavior:
   - Missing Supabase env vars -> `503 SERVICE_UNAVAILABLE` on signup/signin/sync.
   - Simulated Supabase network failure -> `503 SERVICE_UNAVAILABLE` without leaking `SUPABASE_SERVICE_ROLE_KEY` in the response body.

---

## Verification Gates (All Must Exit 0)

1. `npm.cmd run typecheck`
2. `npm.cmd run lint` (0 errors, 0 warnings, `eslint-plugin-security` clean, zero `console.*`)
3. `npm.cmd test` (all existing + new cloud sync tests pass)
4. `npm.cmd run build` (no chunk warnings, `sourcemap: false`)
5. `npm.cmd audit --omit=dev` (0 vulnerabilities)
6. Verify every created/modified `.ts` file is under 300 lines (hard max 350).

## Report & Commit

1. Write a concise summary in `docs/reports/15-report.md` listing files created/modified and verification results.
2. Commit with message `feat(api): add server-only Supabase cloud auth and LWW plan sync proxy` and push to `origin main`.
3. Stop after pushing.
