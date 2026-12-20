import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { parseServerEnv, type ServerEnv } from '../../api/_lib/env';
import { sanitizeErrorMessage } from '../../api/_lib/errors';
import { SlidingWindowRateLimiter } from '../../api/_lib/rateLimit';
import { API_SECURITY_HEADERS } from '../../api/_lib/security';
import { createHealthHandler } from '../../api/health';
import { createSolveHandler } from '../../api/solve';
import type { SolveResult } from '../../src/engine/types';
import { fixture } from '../audit/fixtures';
import { normalizeScenarioInput } from '../../src/engine/normalize';
import { solveScenario } from '../../src/engine/updates';

let activeServer: Server | undefined;

async function startTestServer(env: ServerEnv, rateLimitMax?: number): Promise<string> {
  const limiter = rateLimitMax === undefined ? undefined : new SlidingWindowRateLimiter(rateLimitMax, env.rateLimitWindowMs);
  const health = createHealthHandler({ env, limiter });
  const solve = createSolveHandler({ env, limiter });

  const server = createServer((req, res) => {
    const pathname = (req.url ?? '').split('?').at(0) ?? '';
    if (pathname === '/api/health') {
      void health(req, res);
      return;
    }
    if (pathname === '/api/solve') {
      void solve(req, res);
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  activeServer = server;
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  return `http://127.0.0.1:${addr.port}`;
}

afterEach(async () => {
  if (!activeServer) return;
  const server = activeServer;
  activeServer = undefined;
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
});

function baseEnv(overrides: Partial<ServerEnv> = {}): ServerEnv {
  return {
    nodeEnv: 'production',
    port: 3000,
    strictAuthLockdown: false,
    rateLimitMax: 60,
    rateLimitWindowMs: 60_000,
    rateLimitMaxEntries: 2_000,
    allowedOrigins: ['https://crisis.example.com'],
    apiBearerToken: undefined,
    geminiApiKey: undefined,
    nvidiaNimApiKey: undefined,
    supabaseUrl: undefined,
    supabaseServiceRoleKey: undefined,
    sessionSigningSecret: undefined,
    ...overrides,
  };
}

describe('Hardened API pipeline (/api/health & /api/solve)', () => {
  it('serves a whole 100-case judging batch from one client with the default limits', async () => {
    const env = parseServerEnv({});
    const base = await startTestServer(env);
    const body = readFileSync('samples/default-scenario.json', 'utf8');
    const expected = solveScenario(normalizeScenarioInput(body).scenario);
    for (let request = 1; request <= 100; request++) {
      const res = await fetch(`${base}/api/solve`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body,
      });
      expect(res.status, `request ${request}`).toBe(200);
      expect((await res.json()).result).toEqual(expected);
    }
    expect(env.rateLimitMax).toBe(60);
  });

  it('applies the solve-specific cap without changing the health limit', async () => {
    const base = await startTestServer(parseServerEnv({ SOLVE_RATE_LIMIT_MAX: '1', RATE_LIMIT_MAX: '2' }));
    expect((await fetch(`${base}/api/solve`)).status).toBe(200);
    expect((await fetch(`${base}/api/solve`)).status).toBe(429);
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
    expect((await fetch(`${base}/api/health`)).status).toBe(429);
  });

  it('1. parseServerEnv validates ranges, booleans, CORS allowlist, and placeholder secrets', () => {
    const valid = parseServerEnv({
      NODE_ENV: 'production',
      PORT: '8080',
      STRICT_AUTH_LOCKDOWN: 'true',
      RATE_LIMIT_MAX: '120',
      RATE_LIMIT_WINDOW_MS: '30000',
      ALLOWED_ORIGINS: 'https://crisis.example.com, http://localhost:5173',
      GEMINI_API_KEY: 'your_key_here',
      NVIDIA_NIM_API_KEY: 'placeholder',
      API_BEARER_TOKEN: 'real-secret-token-1234',
    });
    expect(valid.port).toBe(8080);
    expect(valid.strictAuthLockdown).toBe(true);
    expect(valid.geminiApiKey).toBeUndefined();
    expect(valid.nvidiaNimApiKey).toBeUndefined();
    expect(valid.apiBearerToken).toBe('real-secret-token-1234');
    expect(valid.allowedOrigins).toEqual(['https://crisis.example.com', 'http://localhost:5173']);

    expect(() => parseServerEnv({ PORT: '99999' })).toThrow();
    expect(() => parseServerEnv({ STRICT_AUTH_LOCKDOWN: 'yes' })).toThrow();
    expect(() => parseServerEnv({ RATE_LIMIT_MAX: '0' })).toThrow();
    expect(() => parseServerEnv({ ALLOWED_ORIGINS: '*' })).toThrow();
    expect(() => parseServerEnv({ ALLOWED_ORIGINS: 'null' })).toThrow();
  });

  it('2. GET /api/health returns 200 with all 11 security headers, no x-powered-by, boolean aiConfigured', async () => {
    const base = await startTestServer(baseEnv({ geminiApiKey: 'real-gemini-value' }));
    const res = await fetch(`${base}/api/health`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-powered-by')).toBeNull();
    expect(res.headers.get('x-request-id')).toBeTruthy();
    for (const [name, value] of API_SECURITY_HEADERS) {
      expect(res.headers.get(name.toLowerCase())).toBe(value);
    }
    const body = (await res.json()) as {
      ok: boolean;
      status: string;
      engine: string;
      aiConfigured: { gemini: boolean; nvidiaNim: boolean };
    };
    expect(body.ok).toBe(true);
    expect(body.status).toBe('healthy');
    expect(body.engine).toBe('deterministic');
    expect(body.aiConfigured).toEqual({ gemini: true, nvidiaNim: false });
  });

  it('3. GET /api/solve returns usage schema; DELETE /api/solve returns 405 with Allow header', async () => {
    const base = await startTestServer(baseEnv());
    const getRes = await fetch(`${base}/api/solve`);
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as { endpoint: string; methods: string[] };
    expect(getBody.endpoint).toBe('/api/solve');
    expect(getBody.methods).toEqual(['GET', 'POST']);

    const delRes = await fetch(`${base}/api/solve`, { method: 'DELETE' });
    expect(delRes.status).toBe(405);
    expect(delRes.headers.get('allow')).toBe('GET, POST');
  });

  it('4. POST /api/solve solves samples/demo-case.json to INR 3,35,750 with WS200 in V_220', async () => {
    const base = await startTestServer(baseEnv());
    const demoJson = readFileSync('samples/demo-case.json', 'utf8');
    const res = await fetch(`${base}/api/solve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: demoJson,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; result: SolveResult; feasibility: { valid: boolean; steps: Array<{ step: number; outcome: string; violations: unknown[] }> } };
    expect(body.ok).toBe(true);
    expect(body.result.final.totalSpend).toBe(335750);
    expect(body.result.final.assignments.find((a) => a.eventId === 'WS200')?.venueId).toBe('V_220');
    expect(body.result.final.validation.valid).toBe(true);
    expect(body.feasibility).toMatchObject({ valid: true });
    expect(body.feasibility.steps).toEqual(body.result.snapshots.filter((s) => !s.validation.valid).map((s) => ({
      step: s.step, updateId: s.updateId, summary: s.updateSummary,
      outcome: s.search?.outcome ?? 'unresolved',
      violations: s.validation.violations,
    })));
  });

  it('POST /api/solve returns snapshot feasibility and exactly the direct replay result', async () => {
    const base = await startTestServer(baseEnv());
    const s = fixture(6);
    s.events[0]!.scheduledVenueId = 'R';
    const direct = JSON.parse(JSON.stringify(solveScenario(normalizeScenarioInput(s).scenario))) as SolveResult;
    const response = await fetch(`${base}/api/solve`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scenario: s }),
    });
    expect(response.status).toBe(200);
    const body = await response.json() as { ok: boolean; result: SolveResult; feasibility: { valid: boolean; steps: Array<{ step: number; outcome: string; violations: unknown[] }> } };
    expect(body.ok).toBe(true);
    expect(body.result).toEqual(direct);
    expect(body.feasibility.valid).toBe(false);
    expect(body.feasibility.steps).toHaveLength(1);
    expect(body.feasibility.steps[0]).toMatchObject({ step: 0, outcome: 'deficit' });
    expect(body.feasibility.steps[0]?.violations.length).toBeGreaterThan(0);
  });

  it('5. POST /api/solve normalizes aliased JSON and strips XSS with warnings', async () => {
    const base = await startTestServer(baseEnv());
    const aliased = {
      scenario: {
        title: 'Judge <script>alert(1)</script> Fest',
        availableBudget: '3.5 lakh',
        slots: [{ id: 'S1', day: 1, start: '09:00', end: '11:00' }],
        rooms: [{ id: 'R1', name: 'Hall', seats: 220, cost: '₹8k' }],
        events: [{ id: 'E1', name: 'Lab', category: 'workshop', priority: 9, attendees: 200, minStaff: 1, baseCost: '₹10k' }],
        volunteers: [{ id: 'VOL1', name: 'Asha', availableSlotIds: ['S1'] }],
        operatingCosts: { volunteerCostPerSlot: 250, fixedOverhead: 5000 },
        updates: [],
      },
    };
    const res = await fetch(`${base}/api/solve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(aliased),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; warnings: string[]; result: SolveResult };
    expect(body.ok).toBe(true);
    expect(body.warnings.length).toBeGreaterThan(0);
    expect(body.result.scenarioName).toBe('Judge Fest');
    expect(body.result.final.validation.valid).toBe(true);
  });

  it('6. rejects malformed JSON (400, no stack traces) and oversized body (413)', async () => {
    const base = await startTestServer(baseEnv());
    const badRes = await fetch(`${base}/api/solve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    expect(badRes.status).toBe(400);
    expect(badRes.headers.get('x-request-id')).toBeTruthy();
    const badText = await badRes.text();
    expect(badText).not.toMatch(/at\s+\S+\s*\(/);

    const huge = JSON.stringify({ pad: 'x'.repeat(1_100_000) });
    const hugeRes = await fetch(`${base}/api/solve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: huge,
    });
    expect(hugeRes.status).toBe(413);
  });

  it('7. enforces strict CORS allowlist (403 on evil origin, 204 echoing allowlisted origin)', async () => {
    const base = await startTestServer(baseEnv());
    const evil = await fetch(`${base}/api/solve`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example' },
    });
    expect(evil.status).toBe(403);
    expect(evil.headers.get('access-control-allow-origin')).toBeNull();
    expect(evil.headers.get('vary')).toBe('Origin');

    const ok = await fetch(`${base}/api/solve`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://crisis.example.com' },
    });
    expect(ok.status).toBe(204);
    expect(ok.headers.get('access-control-allow-origin')).toBe('https://crisis.example.com');
  });

  it('8. enforces sliding-window rate limit (429 + Retry-After + remaining 0)', async () => {
    const base = await startTestServer(baseEnv({ rateLimitMax: 2 }), 2);
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
    const limited = await fetch(`${base}/api/health`);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
    expect(limited.headers.get('x-ratelimit-remaining')).toBe('0');
  });

  it('9. enforces Bearer auth when STRICT_AUTH_LOCKDOWN=true', async () => {
    const token = 'super-secret-lockdown-token-42';
    const base = await startTestServer(baseEnv({ strictAuthLockdown: true, apiBearerToken: token }));

    const missing = await fetch(`${base}/api/solve`);
    expect(missing.status).toBe(401);
    expect(missing.headers.get('www-authenticate')).toBe('Bearer');

    const wrong = await fetch(`${base}/api/solve`, {
      headers: { Authorization: 'Bearer wrong-token-value-99' },
    });
    expect(wrong.status).toBe(401);

    const valid = await fetch(`${base}/api/solve`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(valid.status).toBe(200);
  });

  it('10. sanitizeErrorMessage redacts canary secrets and strips stack traces', () => {
    const msg = sanitizeErrorMessage(
      new Error('Failed AIzaSyCanarySecret12345 nvapi-canary12345 Bearer mySecretTok99 at handler (api/solve.ts:12:4)\nsecond line'),
    );
    expect(msg).not.toContain('AIzaSyCanarySecret12345');
    expect(msg).not.toContain('nvapi-canary12345');
    expect(msg).not.toContain('mySecretTok99');
    expect(msg).not.toContain('api/solve.ts');
    expect(msg).not.toContain('second line');
    expect(msg).toContain('[REDACTED]');
  });
});

it('replays an organizer approval through /api/solve with the same costs as the preview', async () => {
  const url = await startTestServer(baseEnv());
  const scenario = JSON.parse(readFileSync('tests/audit/inputs/10-zero-change-restart.json', 'utf8')) as import('../../src/engine/types').Scenario;
  const post = async () => {
    const response = await fetch(url + '/api/solve', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scenario }),
    });
    expect(response.status).toBe(200);
    return ((await response.json()) as { result: SolveResult }).result.final;
  };
  const stopped = await post();
  expect(stopped.totalSpend).toBe(150);
  const proposal = stopped.restartProposals![0]!;
  expect(proposal).toMatchObject({ eventId: 'E', extraCost: 300, remainingFunds: 9550 });
  scenario.updates.push({ type: 'RESTART_APPROVE', atSlotId: stopped.clockSlotId, id: 'approve', proposal });
  const restarted = await post();
  expect(restarted).toMatchObject({ incurredSpend: 150, bookedSpend: 300, remainingFunds: 9550, validation: { valid: true } });
  expect(restarted.assignments[0]).toMatchObject({ status: 'scheduled', venueId: 'R2', slotIds: ['B', 'C'], volunteerIds: ['V'] });
});
