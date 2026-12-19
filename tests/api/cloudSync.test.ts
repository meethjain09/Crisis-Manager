import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { ServerEnv } from '../../api/_lib/env.js';
import { signSessionToken } from '../../api/_lib/sessionToken.js';
import type { CloudPlanRow, CloudUserRow } from '../../api/_lib/supabaseClient.js';
import { createSigninHandler } from '../../api/auth/signin.js';
import { createSignupHandler } from '../../api/auth/signup.js';
import { createHealthHandler } from '../../api/health.js';
import { createSyncPlansHandler } from '../../api/plans/sync.js';
import type { Scenario } from '../../src/engine/types.js';

const SERVICE_KEY_CANARY = 'srv-role-secret-canary-999999';
const SIGNING_SECRET = 'session-signing-test-secret-0123456789';
const SUPABASE_ORIGIN = 'https://example-proj.supabase.co';

let activeServer: Server | undefined;

function makeScenario(name: string): Scenario {
  return {
    name,
    currency: 'INR',
    budget: 100000,
    slots: [{ id: 'S1', index: 0, day: 1, start: '09:00', end: '11:00' }],
    venues: [{ id: 'V1', name: 'Main Hall', capacity: 200, costPerSlot: 5000, closedSlotIds: [] }],
    events: [
      {
        id: 'E1',
        name: 'Keynote',
        category: 'keynote',
        priority: 10,
        expectedAttendance: 100,
        durationSlots: 1,
        minVolunteers: 1,
        baseCost: 10000,
      },
    ],
    volunteers: [{ id: 'VOL1', name: 'Asha', availableSlotIds: ['S1'] }],
    operatingCosts: { volunteerCostPerSlot: 200, fixedOverhead: 5000 },
    updates: [],
  };
}

function makeEnv(overrides: Partial<ServerEnv> = {}): ServerEnv {
  return {
    nodeEnv: 'production',
    port: 3000,
    strictAuthLockdown: false,
    rateLimitMax: 60,
    rateLimitWindowMs: 60_000,
    rateLimitMaxEntries: 2_000,
    allowedOrigins: [],
    apiBearerToken: undefined,
    geminiApiKey: undefined,
    nvidiaNimApiKey: undefined,
    supabaseUrl: SUPABASE_ORIGIN,
    supabaseServiceRoleKey: SERVICE_KEY_CANARY,
    sessionSigningSecret: SIGNING_SECRET,
    ...overrides,
  };
}

function createMockSupabaseFetch(options: { failNetwork?: boolean } = {}) {
  const users = new Map<string, CloudUserRow>();
  const plans = new Map<string, CloudPlanRow>();
  let callCount = 0;

  const fetchImpl: typeof fetch = async (input, init) => {
    callCount++;
    if (options.failNetwork) {
      throw new Error(`Network failed with ${SERVICE_KEY_CANARY}`);
    }
    const url = new URL(String(input));
    const method = (init?.method ?? 'GET').toUpperCase();

    if (url.pathname === '/rest/v1/app_users' && method === 'GET') {
      const rawEq = url.searchParams.get('email') ?? '';
      const email = rawEq.startsWith('eq.') ? rawEq.slice(3) : rawEq;
      const found = users.get(email);
      return new Response(JSON.stringify(found ? [found] : []), { status: 200 });
    }
    if (url.pathname === '/rest/v1/app_users' && method === 'POST') {
      const row = JSON.parse(String(init?.body ?? '{}')) as CloudUserRow;
      if (users.has(row.email)) return new Response('duplicate key 23505', { status: 409 });
      users.set(row.email, row);
      return new Response(null, { status: 201 });
    }
    if (url.pathname === '/rest/v1/user_plans' && method === 'GET') {
      const rawEq = url.searchParams.get('user_id') ?? '';
      const userId = rawEq.startsWith('eq.') ? rawEq.slice(3) : rawEq;
      const matched = Array.from(plans.values()).filter((r) => r.user_id === userId);
      return new Response(JSON.stringify(matched), { status: 200 });
    }
    if (url.pathname === '/rest/v1/user_plans' && method === 'POST') {
      const rows = JSON.parse(String(init?.body ?? '[]')) as CloudPlanRow[];
      for (const row of rows) plans.set(`${row.user_id}::${row.plan_id}`, row);
      return new Response(null, { status: 201 });
    }
    return new Response('not found', { status: 404 });
  };

  return { fetchImpl, users, plans, getCallCount: () => callCount };
}

async function startServer(env: ServerEnv, fetchImpl: typeof fetch): Promise<string> {
  const health = createHealthHandler({ env });
  const signup = createSignupHandler({ env, fetchImpl });
  const signin = createSigninHandler({ env, fetchImpl });
  const sync = createSyncPlansHandler({ env, fetchImpl });

  const server = createServer((req, res) => {
    const pathname = (req.url ?? '').split('?').at(0) ?? '';
    if (pathname === '/api/health') void health(req, res);
    else if (pathname === '/api/auth/signup') void signup(req, res);
    else if (pathname === '/api/auth/signin') void signin(req, res);
    else if (pathname === '/api/plans/sync') void sync(req, res);
    else {
      res.statusCode = 404;
      res.end();
    }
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

describe('Supabase cloud auth & LWW plan sync API', () => {
  it('1. reports cloudStorageConfigured accurately in /api/health and returns 503 when unconfigured', async () => {
    const mock = createMockSupabaseFetch();
    const unconfEnv = makeEnv({
      supabaseUrl: undefined,
      supabaseServiceRoleKey: undefined,
      sessionSigningSecret: undefined,
    });
    const baseOff = await startServer(unconfEnv, mock.fetchImpl);
    const hOff = (await (await fetch(`${baseOff}/api/health`)).json()) as { cloudStorageConfigured: boolean };
    expect(hOff.cloudStorageConfigured).toBe(false);
    expect((await fetch(`${baseOff}/api/auth/signup`, { method: 'POST', body: '{}' })).status).toBe(503);
    expect((await fetch(`${baseOff}/api/auth/signin`, { method: 'POST', body: '{}' })).status).toBe(503);
    expect((await fetch(`${baseOff}/api/plans/sync`, { method: 'POST', body: '{}' })).status).toBe(503);

    await new Promise<void>((resolve, reject) => activeServer!.close((err) => (err ? reject(err) : resolve())));
    activeServer = undefined;

    const baseOn = await startServer(makeEnv(), mock.fetchImpl);
    const hOn = (await (await fetch(`${baseOn}/api/health`)).json()) as { cloudStorageConfigured: boolean };
    expect(hOn.cloudStorageConfigured).toBe(true);
  });

  it('2. handles signup (PBKDF2), conflict 409, demo email 403, signin 200, and wrong password 401', async () => {
    const mock = createMockSupabaseFetch();
    const base = await startServer(makeEnv(), mock.fetchImpl);

    const demoRes = await fetch(`${base}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Demo', email: 'demo@crisismanager.local', password: 'Password123!' }),
    });
    expect(demoRes.status).toBe(403);

    const signupRes = await fetch(`${base}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Meera Nair', email: 'Meera@College.EDU', password: 'StrongPassword99' }),
    });
    expect(signupRes.status).toBe(201);
    const signupBody = (await signupRes.json()) as { ok: boolean; token: string; session: { isDemo: boolean; email: string } };
    expect(signupBody.ok).toBe(true);
    expect(signupBody.session.isDemo).toBe(false);
    expect(signupBody.session.email).toBe('meera@college.edu');

    const stored = mock.users.get('meera@college.edu');
    expect(stored?.password_hash.startsWith('pbkdf2_sha256$')).toBe(true);
    expect(stored?.password_hash).not.toContain('StrongPassword99');

    const dupRes = await fetch(`${base}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Other', email: 'meera@college.edu', password: 'OtherPassword99' }),
    });
    expect(dupRes.status).toBe(409);

    const wrongPw = await fetch(`${base}/api/auth/signin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'meera@college.edu', password: 'WrongPassword!' }),
    });
    expect(wrongPw.status).toBe(401);

    const goodSignIn = await fetch(`${base}/api/auth/signin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'meera@college.edu', password: 'StrongPassword99' }),
    });
    expect(goodSignIn.status).toBe(200);
  });

  it('3. enforces auth/demo isolation and performs LWW merge with tombstones in /api/plans/sync', async () => {
    const mock = createMockSupabaseFetch();
    const base = await startServer(makeEnv(), mock.fetchImpl);

    const noTok = await fetch(`${base}/api/plans/sync`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    expect(noTok.status).toBe(401);
    expect(noTok.headers.get('www-authenticate')).toBe('Bearer');

    const forgedDemo = `${Buffer.from(JSON.stringify({ userId: 'demo-workspace', isDemo: true })).toString('base64url')}.sig`;
    const demoRes = await fetch(`${base}/api/plans/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-session-token': forgedDemo },
      body: '{}',
    });
    expect(demoRes.status).toBe(403);
    expect(mock.getCallCount()).toBe(0);

    const token = signSessionToken({ userId: 'USR_1', email: 'u1@college.edu', name: 'User One' }, SIGNING_SECRET);
    mock.plans.set('USR_1::P_OLD_CLIENT', { user_id: 'USR_1', plan_id: 'P_OLD_CLIENT', scenario_json: makeScenario('Cloud Old'), updated_at: '2026-12-01T10:00:00.000Z', deleted: false });
    mock.plans.set('USR_1::P_NEW_CLOUD', { user_id: 'USR_1', plan_id: 'P_NEW_CLOUD', scenario_json: makeScenario('Cloud Newer'), updated_at: '2026-12-05T10:00:00.000Z', deleted: false });
    mock.plans.set('USR_1::P_DEL', { user_id: 'USR_1', plan_id: 'P_DEL', scenario_json: makeScenario('To Delete'), updated_at: '2026-12-02T10:00:00.000Z', deleted: false });

    const syncRes = await fetch(`${base}/api/plans/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        plans: [
          { id: 'P_OLD_CLIENT', scenario: makeScenario('Client Newer'), updatedAt: '2026-12-06T10:00:00.000Z' },
          { id: 'P_NEW_CLOUD', scenario: makeScenario('Client Stale'), updatedAt: '2026-12-01T10:00:00.000Z' },
        ],
        tombstones: [{ id: 'P_DEL', deletedAt: '2026-12-07T10:00:00.000Z' }],
      }),
    });
    expect(syncRes.status).toBe(200);
    const body = (await syncRes.json()) as { ok: boolean; plans: Array<{ id: string; scenario: Scenario }>; pushedCount: number };
    expect(body.ok).toBe(true);
    expect(body.pushedCount).toBe(2);
    expect(body.plans.find((p) => p.id === 'P_OLD_CLIENT')?.scenario.name).toBe('Client Newer');
    expect(body.plans.find((p) => p.id === 'P_NEW_CLOUD')?.scenario.name).toBe('Cloud Newer');
    expect(body.plans.find((p) => p.id === 'P_DEL')).toBeUndefined();
    expect(mock.plans.get('USR_1::P_DEL')?.deleted).toBe(true);
  });

  it('4. returns 503 on Supabase failure without leaking SUPABASE_SERVICE_ROLE_KEY', async () => {
    const mock = createMockSupabaseFetch({ failNetwork: true });
    const base = await startServer(makeEnv(), mock.fetchImpl);
    const res = await fetch(`${base}/api/auth/signin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'meera@college.edu', password: 'StrongPassword99' }),
    });
    const text = await res.text();
    expect(res.status).toBe(503);
    expect(text).not.toContain(SERVICE_KEY_CANARY);
  });
});
