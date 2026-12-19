# Prompt 09 — Automated Security & Quality Audit Suite + Judge-Ready `README.md`

## Role & Rules
You are the **Writer** (code executor). Follow `PROJECT_MEMORY.md` and `docs/prompts/README.md` strictly.
- **Zero new packages.**
- **ESM Relative Imports Rule:** Because `package.json` uses `"type": "module"` and Vercel runs Node ESM on `api/`, any new relative import inside `api/` or `src/engine/` MUST use `.js` extension (e.g. `./_lib/env.js`).
- **Zero placeholders**, zero `any`, zero `Math.random()`, zero `console.*` in `src/` or `api/`, every `.ts` file **under 300 lines**.

## Read First
- `PROJECT_MEMORY.md`
- `PROMPTS.md`
- `docs/prompts/README.md`
- `vercel.json`
- `vite.config.ts`
- `.env.example`
- `.gitignore`
- `api/_lib/security.ts`

---

## Task 1 — Comprehensive Automated Security & Quality Audit Suite (`tests/security/securityAudit.test.ts`, < 250 lines)

Create ONE consolidated audit test file asserting EVERY active security and static-analysis control in our project:

1. **Server-only secrets & `.env.example`:**
   - `.env.example` contains blank `GEMINI_API_KEY=` and `NVIDIA_NIM_API_KEY=` and zero `VITE_*KEY*` / `VITE_*SECRET*` / `VITE_*TOKEN*`.
   - Recursively scan `src/` and `index.html`: assert zero matches for `GEMINI_API_KEY`, `NVIDIA_NIM_API_KEY`, `API_BEARER_TOKEN`.
2. **`.gitignore` & tracked-file secret scan:**
   - `.gitignore` blocks `node_modules/`, `dist/`, `coverage/`, `.vercel/`, `.env`, `.env.*`, and allows `!.env.example`.
   - Run `execFileSync('git', ['ls-files'], { encoding: 'utf8' })` and scan tracked text files (excluding `package-lock.json` and `tests/security/securityAudit.test.ts` itself) confirming zero matches for real secret patterns (`AIzaSy[0-9A-Za-z\-_]{12,}`, `nvapi-[0-9A-Za-z\-_]{12,}`, `ghp_[0-9A-Za-z]{20,}`, `BEGIN (RSA|EC|OPENSSH|PRIVATE) KEY`).
3. **CSPRNG-only & code-quality static scan:**
   - Scan every `.ts` / `.tsx` file in `src/`, `api/`, `scripts/`, `tests/` confirming:
     - `0` occurrences of `Math.random(` (excluding this test file).
     - `0` occurrences of `dangerouslySetInnerHTML` or `eval(` in `src/` and `api/`.
     - Every `.ts` / `.tsx` file in `src/` and `api/` has `< 350` lines!
4. **11-Header 1:1 `vercel.json` parity, `index.html` referrer meta & `vite.config.ts` `sourcemap: false`:**
   - Parse `vercel.json` and assert every `[key, value]` in `API_SECURITY_HEADERS` exists identically under `source: "/api/(.*)"`.
   - Assert `index.html` contains `<meta name="referrer" content="strict-origin-when-cross-origin" />`.
   - Assert `vite.config.ts` contains `sourcemap: false`.
5. **Startup env Zod validation:**
   - `parseServerEnv` rejects `PORT=99999`, `STRICT_AUTH_LOCKDOWN=yes`, `RATE_LIMIT_MAX=0`, `ALLOWED_ORIGINS=*`, and `ALLOWED_ORIGINS=null`.
6. **Input/Output boundary defenses:**
   - `sanitizeText` strips `<script>`, `onerror=`, `javascript:`, encoded entities.
   - `assertSafeUploadPayload` rejects disguised `<svg>` / `<!DOCTYPE html>` and `> 1 MB` payloads.
   - `escapeCsvCell` neutralizes `=SUM(A1)`, `+cmd`, `@evil`, `-1+1` while preserving `-118400`.
7. **Live HTTP API hardening & canary secret leak check:**
   - Spin up ephemeral local `node:http` server mounting `/api/health`, `/api/solve`, and `/api/ai/parse-disruption` with canary `geminiApiKey: 'AIzaSyCanaryAudit99999'` and stubbed rejecting `fetchImpl` throwing the canary + `Bearer secret123` + stack line.
   - Verify: `GET /api/health` (`200` + all 11 headers + no `x-powered-by`), `OPTIONS` disallowed origin (`403` + `Vary: Origin` + no `Access-Control-Allow-Origin`), `DELETE /api/solve` (`405` + `Allow`), malformed JSON (`400` + `X-Request-Id` + no `at ... (`), `STRICT_AUTH_LOCKDOWN=true` (`401` + `WWW-Authenticate: Bearer`), burst rate limit (`429` + `Retry-After`), and `/api/ai/parse-disruption` fallback (`200` with zero canary/Bearer/stack leak in body or headers!).

---

## Task 2 — Complete Judge-Ready `README.md` (< 230 lines)

Create `README.md` at repo root covering every Klymb submission requirement clearly:
1. **Header & Links:**
   - **Live Deployed App:** `https://crisis-manager-six.vercel.app/`
   - **Public GitHub Repo:** `https://github.com/meethjain09/Crisis-Manager`
   - **AI-Usage Log:** [`PROMPTS.md`](PROMPTS.md)
   - **Track:** Klymb AI Hackathon 2026 — Vibe Coding Track (**The Crisis Manager**)
2. **Problem & Deterministic Architecture:**
   - Why we built a pure deterministic TypeScript constraint solver (`src/engine/`) + independent 19-rule & 3-way consistency validator (`Schedule ↔ Cost ↔ ChangeLog`) instead of an LLM-in-the-loop planner (infeasible assignments earn 0 completion credit; deterministic solver guarantees 0 violations and reproducible test-case results in `< 10 ms`).
   - Concise Mermaid architecture diagram showing UI, `/api/solve`, deterministic engine, and optional server-only AI failover (`Gemini -> NVIDIA NIM -> Offline Parser`).
3. **Verified Benchmark Results Table:**
   - `samples/default-scenario.json` (5,000 attendees, 50 volunteers, 10 venues, 30 events, ₹5,00,000 -> ₹3,50,000): Step 0 `99/100` (`₹4,80,300`, 30/30 active) -> Final `91/100` (`₹3,35,900`, 23 active, 0 violations).
   - `samples/demo-case.json` (30% budget drop + 200-seat workshop loses room, 120 vs 220 replacements): `WS200` moves to `V_220` (never `V_120`), exact spend `₹3,35,750` (`₹14,250` remaining), Final `97/100`, 0 violations.
   - `samples/cascade-recovery.json`: 1-hop room chain-swap (`C3: V_220 -> V_120`, freeing `V_220` for `C2` [200]) + grant reinstatement, Final `97/100`.
4. **Inputs, Outputs & Live REST API Usage (`POST /api/solve`):**
   - Document canonical & aliased JSON input fields, CSV/JSON export, and runnable `curl` commands for `GET https://crisis-manager-six.vercel.app/api/health`, `GET https://crisis-manager-six.vercel.app/api/solve`, and `POST https://crisis-manager-six.vercel.app/api/solve`.
5. **Local Setup, Verification Gates & Security Posture:**
   - `npm install`, `npm run dev`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run check-data`, `npm run build`, `npm audit --omit=dev`.
   - Summarize Light/Dark mode, WCAG AA accessibility, 11 security headers, strict CORS, rate limiting, and server-only AI keys.
6. **Pre-Built Disclosure & Deployed Commit:**
   - **Pre-Built Disclosure:** *None — built completely from scratch during Klymb AI Hackathon 2026 (Dec 18–20, 2026).*
   - **Deployed Commit:** `main` (exact final commit SHA recorded upon final push).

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
1. Write `docs/reports/09-report.md` (include total test file/test counts and audit pass summary).
2. Commit all changes with message:
   `feat(p09): add automated security/quality audit suite and complete judge-ready README`
3. Push: `git push origin main`
4. Stop — final build complete!
