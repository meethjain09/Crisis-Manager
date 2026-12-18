# Prompt 05 — Hardened Serverless API Pipeline (`/api/health`, `/api/solve`), Vite Dev Parity & `vercel.json`

## Role & Rules
You are the **Writer** (code executor). Follow `PROJECT_MEMORY.md` and `docs/prompts/README.md` strictly.
- **Zero new runtime dependencies** — use Node built-ins (`node:http`, `node:crypto`) + existing `zod` so `npm audit --omit=dev` stays `0` vulnerabilities.
- **Security Lint Active (`eslint-plugin-security` + `no-console` on `src/**` and `api/**`):**
  - Never use `console.log`/`console.error` in `api/` or `src/`, never use dynamic bracket indexing `obj[key]`, never use `Math.random()`, never use `any`, never use nested regex quantifiers.
- **Zero placeholders**, every `.ts` file **under 300 lines**.
- Do **not** implement `/api/ai/*` or full React UI yet (those belong to P06–P08).

## Read First
- `PROJECT_MEMORY.md`
- `docs/prompts/README.md`
- `vite.config.ts`
- `.env.example`
- `src/engine/index.ts`
- `src/engine/normalize.ts`
- `src/engine/sanitize.ts`

---

## Task 1 — Startup Env Validator (`api/_lib/env.ts`, < 140 lines)

Exports `ServerEnv` interface and `parseServerEnv(rawEnv: Record<string, string | undefined> = process.env): ServerEnv`:

- Validate with Zod v4:
  - `nodeEnv`: `'development' | 'test' | 'production'` from `NODE_ENV` (default `'development'`).
  - `port`: integer `1..65535` from `PORT` (default `3000`); throw if non-integer or out of range (e.g. `99999`, `0`, `'abc'`).
  - `strictAuthLockdown`: strict boolean from `STRICT_AUTH_LOCKDOWN` — accept ONLY `undefined` (`false`), `'true'`, `'1'`, `'false'`, `'0'` (case-insensitive trimmed). Reject arbitrary strings like `'yes'` or `'maybe'`.
  - `rateLimitMax`: integer `1..10000` from `RATE_LIMIT_MAX` (default `60`). Reject `0` or negative.
  - `rateLimitWindowMs`: integer `1000..3600000` from `RATE_LIMIT_WINDOW_MS` (default `60000`).
  - `allowedOrigins`: comma-separated `ALLOWED_ORIGINS` (default `[]`). For each non-empty trimmed entry:
    - Reject `'*'`, `'null'`.
    - Parse via `new URL(entry)`: require `protocol === 'http:' || protocol === 'https:'`, require `username === '' && password === ''`, require `parsed.origin === entry` (no trailing slash/path).
  - `apiBearerToken`, `geminiApiKey`, `nvidiaNimApiKey`: optional trimmed strings (`API_BEARER_TOKEN`, `GEMINI_API_KEY`, `NVIDIA_NIM_API_KEY`). Treat empty strings or placeholders (`placeholder`, `changeme`, `your_*`, `demo_*`, `<...>`) as `undefined`.
  - Use safe `Reflect.get(rawEnv, key)` so `eslint-plugin-security` produces `0` warnings.

Update `.env.example` with blank optional values:
```dotenv
# Optional server-side configuration (NEVER prefix secrets with VITE_).
# The deterministic Crisis Manager solver works 100% offline without AI keys.
GEMINI_API_KEY=
NVIDIA_NIM_API_KEY=
STRICT_AUTH_LOCKDOWN=false
API_BEARER_TOKEN=
ALLOWED_ORIGINS=
RATE_LIMIT_MAX=60
RATE_LIMIT_WINDOW_MS=60000
```

---

## Task 2 — Secret-Redacting Error Helper (`api/_lib/errors.ts`, < 110 lines)

Exports:
- `ApiErrorCode`: `'BAD_REQUEST' | 'UNAUTHORIZED' | 'FORBIDDEN' | 'METHOD_NOT_ALLOWED' | 'PAYLOAD_TOO_LARGE' | 'RATE_LIMITED' | 'INTERNAL_ERROR'`
- `sanitizeErrorMessage(input: unknown): string`:
  1. Convert `Error` -> `input.message`, string -> `input`, else `'Unexpected server error'`.
  2. Take **first line only** (split on `\r` or `\n`, strip any trailing `at ... (` stack frame fragments).
  3. Redact secret patterns to `[REDACTED]`:
     - `AIza[0-9A-Za-z\-_]{8,}`
     - `nvapi-[0-9A-Za-z\-_]{8,}`
     - `sk-[0-9A-Za-z\-_]{8,}`
     - `ghp_[0-9A-Za-z]{8,}`
     - `Bearer\s+[A-Za-z0-9\-._~+/]+=*` (case-insensitive)
     - `\b(?:GEMINI_API_KEY|NVIDIA_NIM_API_KEY|API_BEARER_TOKEN|SECRET|PASSWORD)\s*=\s*[^\s,;]+` (case-insensitive)
  4. Trim and cap at `240` characters (fallback `'Unexpected server error'` if empty).
- `sendJson(res: ServerResponse, status: number, payload: unknown): void` — sets `Content-Type: application/json; charset=utf-8` and ends response with JSON string.
- `sendError(res: ServerResponse, status: number, code: ApiErrorCode, message: unknown, requestId: string): void` — sends `{ ok: false, error: { code, message: sanitizeErrorMessage(message) }, requestId }`.

---

## Task 3 — 6-Stage HTTP Security Pipeline (`api/_lib/security.ts` + `api/_lib/rateLimit.ts`)

Split into two clean files (< 200 lines each):

### 3.1 `api/_lib/rateLimit.ts` (< 130 lines)
- Export `normalizeClientIp(req: IncomingMessage): string`:
  - Priority: `x-vercel-forwarded-for` -> `x-real-ip` -> first comma-separated entry of `x-forwarded-for` -> `req.socket?.remoteAddress` -> `'unknown'`.
  - Strip leading `::ffff:`.
- Export `class SlidingWindowRateLimiter`:
  - Constructor `(maxRequests: number, windowMs: number, maxEntries = 2000)`.
  - `check(ip: string, now = Date.now()): { allowed: boolean; limit: number; remaining: number; resetEpochSec: number; retryAfterSec: number }`.
  - Prunes timestamps older than `now - windowMs`; evicts oldest map key if `map.size >= maxEntries` (bounded LRU); periodically sweeps expired entries.

### 3.2 `api/_lib/security.ts` (< 230 lines)
- Export `API_SECURITY_HEADERS: ReadonlyArray<readonly [string, string]>` containing all 11 headers:
  1. `X-Content-Type-Options`: `nosniff`
  2. `X-Frame-Options`: `DENY`
  3. `Referrer-Policy`: `strict-origin-when-cross-origin`
  4. `Permissions-Policy`: `camera=(), microphone=(), geolocation=()`
  5. `Cache-Control`: `no-store`
  6. `X-DNS-Prefetch-Control`: `off`
  7. `X-Permitted-Cross-Domain-Policies`: `none`
  8. `Content-Security-Policy`: `default-src 'none'; frame-ancestors 'none'`
  9. `Strict-Transport-Security`: `max-age=63072000; includeSubDomains; preload`
  10. `Cross-Origin-Opener-Policy`: `same-origin`
  11. `Cross-Origin-Resource-Policy`: `same-origin`
- Export `applySecurityHeaders(res: ServerResponse, requestId: string): void` — removes `X-Powered-By`, sets `X-Request-Id: requestId`, sets all 11 headers.
- Export `enforceCors(req: IncomingMessage, res: ServerResponse, env: ServerEnv, requestId: string): 'ok' | 'handled'`:
  - Always sets `Vary: Origin`.
  - If `Origin` header absent: returns `'ok'`.
  - Rejects `'*'`, `'null'`, or invalid URL.
  - Allows if `env.allowedOrigins.includes(origin)`, OR (`process.env.VERCEL_URL` set and `origin === \`https://${process.env.VERCEL_URL}\``), OR (`env.nodeEnv !== 'production'` and `origin` is `http://localhost(:port)?` or `http://127.0.0.1(:port)?`).
  - If allowed: sets `Access-Control-Allow-Origin: origin`, `Access-Control-Allow-Methods: GET, POST, OPTIONS`, `Access-Control-Allow-Headers: Content-Type, Authorization`. If `req.method === 'OPTIONS'`: sends `204` and returns `'handled'`; else returns `'ok'`.
  - If NOT allowed: never sets `Access-Control-Allow-Origin`; sends `403` `FORBIDDEN` JSON envelope and returns `'handled'`.
- Export `enforceBearerAuth(req: IncomingMessage, res: ServerResponse, env: ServerEnv, requestId: string): boolean`:
  - If `!env.strictAuthLockdown`: returns `true`.
  - Parses `Authorization` header (`Bearer <token>`), checks `env.apiBearerToken` defined, `token.length >= 8 && token.length <= 4096`, `/^[A-Za-z0-9\-._~+/]+=*$/`, compares `Buffer.from(token, 'utf8')` and `Buffer.from(env.apiBearerToken, 'utf8')` checking `byteLength` first then `timingSafeEqual`.
  - On failure: sets `WWW-Authenticate: Bearer`, sends `401` `UNAUTHORIZED`, returns `false`.
- Export `readJsonObjectBody(req: IncomingMessage, maxBytes = 1_048_576): Promise<Record<string, unknown>>`:
  - Note: in Vercel Node runtime, `req` may already have a pre-parsed `(req as { body?: unknown }).body`; handle BOTH pre-parsed `body` AND raw `IncomingMessage` stream!
  - Checks `Content-Length` header (`> maxBytes` -> throws tagged `{ status: 413, code: 'PAYLOAD_TOO_LARGE' }`), enforces cumulative byte limit while reading chunks, parses JSON (`400 BAD_REQUEST` on syntax error), rejects non-plain-object / array (`400 BAD_REQUEST`).
- Export `runApiPipeline(req, res, options: { allowedMethods: readonly string[]; env?: ServerEnv; limiter?: SlidingWindowRateLimiter; skipAuth?: boolean }, handler: (ctx: { requestId: string; env: ServerEnv }) => Promise<void> | void): Promise<void>`:
  - Generates `requestId = randomUUID()`, applies security headers, runs CORS, checks method (`405` + `Allow`), runs Bearer auth (unless `skipAuth === true`, e.g. `/api/health`), checks rate limiter (`X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, `429` + `Retry-After`), invokes `handler`, and catches any error returning sanitized `sendError` (mapping `ScenarioInputError` to `413` for `PAYLOAD_TOO_LARGE` or `400` for other codes).

---

## Task 4 — Endpoints (`api/health.ts`, `api/solve.ts`), Vite Dev Parity & `vercel.json`

1. `api/health.ts` (< 60 lines):
   - Exports `createHealthHandler(deps?: { env?: ServerEnv; limiter?: SlidingWindowRateLimiter })` and default Vercel handler `export default createHealthHandler()`.
   - Allows `GET`, skips Bearer auth (`skipAuth: true`), returns `200`:
     `{ ok: true, status: 'healthy', engine: 'deterministic', aiConfigured: { gemini: Boolean(env.geminiApiKey), nvidiaNim: Boolean(env.nvidiaNimApiKey) }, requestId }`.
2. `api/solve.ts` (< 130 lines):
   - Exports `createSolveHandler(deps?: { env?: ServerEnv; limiter?: SlidingWindowRateLimiter })` and default Vercel handler `export default createSolveHandler()`.
   - Allows `GET, POST`.
   - `GET`: returns `200` self-documenting schema & curl usage guide (`{ ok: true, endpoint: '/api/solve', methods: ['GET', 'POST'], accepts: 'Canonical Scenario JSON or aliased JSON (wrapped in { scenario } or root object)', examplePayload: { ... }, requestId }`).
   - `POST`: reads JSON object body via `readJsonObjectBody`, unwraps `Reflect.get(body, 'scenario')` if present else uses `body`, calls `normalizeScenarioInput(payload)` -> `solveScenario(scenario)`, returns `200` `{ ok: true, requestId, warnings, result }`.
3. `vite.config.ts`:
   - Add a lightweight local Vite plugin mounting `/api/health` and `/api/solve` in both `configureServer` and `configurePreviewServer` using the exact same `createHealthHandler()` and `createSolveHandler()` functions!
4. `vercel.json`:
   - Configure `"functions": { "api/**/*.ts": { "maxDuration": 30 } }`.
   - Mirror all 11 `API_SECURITY_HEADERS` 1:1 on `source: "/api/(.*)"`.
   - Add safe SPA security headers on `source: "/(.*)"` (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`).

---

## Task 5 — API Integration & Security Tests (`tests/api/solveEndpoint.test.ts`, < 260 lines)

Spin up an ephemeral local `node:http` server (`port: 0`) wrapping `createHealthHandler` and `createSolveHandler` and test:
1. `parseServerEnv`: accepts valid config, rejects port `99999`, rejects boolean `'yes'`, rejects `RATE_LIMIT_MAX=0`, rejects `ALLOWED_ORIGINS=*` and `null`, converts placeholder keys (`your_key_here`, `placeholder`) to `undefined`.
2. `GET /api/health`: returns `200`, all 11 security headers present, `x-powered-by` absent, `X-Request-Id` present, `aiConfigured` contains booleans only.
3. `GET /api/solve`: returns `200` usage schema; `DELETE /api/solve` returns `405` + `Allow` header.
4. `POST /api/solve` with `samples/demo-case.json`: returns `200`, `result.final.totalSpend === 335750`, `WS200` in `V_220`, `result.final.validation.valid === true`.
5. `POST /api/solve` with aliased JSON (`rooms`, `"3.5 lakh"`, `<script>` stripped): returns `200` with `warnings.length > 0` and valid `SolveResult`.
6. Malformed JSON -> `400` with `X-Request-Id` and zero stack frames (`at ... (`); oversized body -> `413`.
7. Strict CORS: disallowed `Origin: https://evil.example` on `OPTIONS` returns `403`, omits `Access-Control-Allow-Origin`, sets `Vary: Origin`; allowlisted origin returns `204` with exact echoed origin.
8. Rate limiting: burst past `rateLimitMax: 2` returns `429` + `Retry-After` + `X-RateLimit-Remaining: 0`.
9. `STRICT_AUTH_LOCKDOWN=true`: missing or wrong Bearer token returns `401` + `WWW-Authenticate: Bearer`; valid token returns `200`.
10. `sanitizeErrorMessage`: redacts canary `AIzaSyCanarySecret12345`, `nvapi-canary12345`, `Bearer mySecretTok99`, and strips stack traces.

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
1. Write `docs/reports/05-report.md`.
2. Commit all changes with message:
   `feat(p05): add hardened /api/health and /api/solve endpoints, vite dev parity, and vercel.json`
3. Push: `git push origin main`
4. Stop and wait for Prompt 06.
