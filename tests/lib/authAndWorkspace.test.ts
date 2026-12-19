// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { solveScenario } from '../../src/engine/updates';
import {
  AuthError,
  getActiveSession,
  signIn,
  signInDemoWorkspace,
  signOut,
  signUp,
} from '../../src/lib/auth/authService';
import {
  constantTimeEqualBytes,
  hashPassword,
  PBKDF2_ITERATIONS,
  verifyPassword,
} from '../../src/lib/auth/passwordHasher';
import {
  createPlanFromWizard,
  deletePlan,
  duplicatePlan,
  loadUserPlans,
  saveUserPlans,
} from '../../src/lib/workspace/scenarioStore';
import {
  loadSyncMeta,
  recordPlanTombstone,
  syncUserPlans,
} from '../../src/lib/workspace/syncManager';

beforeEach(() => {
  window.localStorage.clear();
});

describe('PBKDF2 auth service and per-user multi-scenario workspace', () => {
  it('hashes passwords with unique 16B salts, constant-time verify, and rejects wrong/malformed hashes', async () => {
    const h1 = await hashPassword('CorrectHorse99!');
    const h2 = await hashPassword('CorrectHorse99!');
    expect(h1).not.toBe(h2);
    expect(h1.startsWith(`pbkdf2_sha256$${PBKDF2_ITERATIONS}$`)).toBe(true);
    expect(await verifyPassword('CorrectHorse99!', h1)).toBe(true);
    expect(await verifyPassword('WrongPassword99!', h1)).toBe(false);
    expect(await verifyPassword('CorrectHorse99!', 'pbkdf2_sha256$500$aa$bb')).toBe(false);
    expect(await verifyPassword('CorrectHorse99!', 'invalid-format')).toBe(false);

    expect(constantTimeEqualBytes(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3]))).toBe(true);
    expect(constantTimeEqualBytes(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4]))).toBe(false);
    expect(constantTimeEqualBytes(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3]))).toBe(false);
  });

  it('supports signUp -> signOut -> signIn, rejects wrong password and duplicate email', async () => {
    const created = await signUp({
      name: 'Priya Sharma',
      email: 'Priya@College.EDU',
      password: 'StrongPassword123',
    });
    expect(created.email).toBe('priya@college.edu');
    expect(created.isDemo).toBe(false);
    expect(getActiveSession()?.userId).toBe(created.userId);

    const rawAccounts = window.localStorage.getItem('crisis-manager-accounts-v1') ?? '';
    expect(rawAccounts).not.toContain('StrongPassword123');
    expect(rawAccounts).toContain('pbkdf2_sha256$');

    signOut();
    expect(getActiveSession()).toBeNull();

    const signedIn = await signIn({ email: 'priya@college.edu', password: 'StrongPassword123' });
    expect(signedIn.userId).toBe(created.userId);

    try {
      await signIn({ email: 'priya@college.edu', password: 'WrongPassword123' });
      throw new Error('Expected INVALID_CREDENTIALS');
    } catch (err) {
      expect(err).toBeInstanceOf(AuthError);
      expect((err as AuthError).code).toBe('INVALID_CREDENTIALS');
    }

    try {
      await signUp({ name: 'Other', email: 'priya@college.edu', password: 'AnotherPassword1' });
      throw new Error('Expected EMAIL_IN_USE');
    } catch (err) {
      expect(err).toBeInstanceOf(AuthError);
      expect((err as AuthError).code).toBe('EMAIL_IN_USE');
    }

    const demo = signInDemoWorkspace();
    expect(demo.isDemo).toBe(true);
    expect(demo.userId).not.toBe(created.userId);
  });

  it('isolates saved plans per user and protects last remaining plan from deletion', async () => {
    const userA = await signUp({ name: 'Alice', email: 'alice@college.edu', password: 'PasswordA123' });
    const userB = await signUp({ name: 'Bob', email: 'bob@college.edu', password: 'PasswordB123' });

    const plansA = loadUserPlans(userA.userId);
    const customPlan = createPlanFromWizard({
      name: 'College Cultural Fest',
      totalAttendees: 2500,
      budget: 350000,
      days: 2,
      slotsPerDay: 4,
      volunteerCostPerSlot: 200,
      fixedOverhead: 20000,
      venueCount: 4,
      volunteerCount: 16,
      includeStarterEvents: true,
    });
    saveUserPlans(userA.userId, [...plansA, customPlan]);

    expect(loadUserPlans(userA.userId).some((p) => p.scenario.name === 'College Cultural Fest')).toBe(true);
    expect(loadUserPlans(userB.userId).some((p) => p.scenario.name === 'College Cultural Fest')).toBe(false);

    const dup = duplicatePlan([customPlan], customPlan.id);
    expect(dup?.plans).toHaveLength(2);
    expect(dup?.created.scenario.name).toBe('College Cultural Fest (Copy)');
    expect(deletePlan([customPlan], customPlan.id)).toHaveLength(1);
  });

  it('creates valid solvable plans from wizard with or without starter events', () => {
    const planWithStarters = createPlanFromWizard({
      name: 'Cultural Fest',
      totalAttendees: 3000,
      budget: 400000,
      days: 3,
      slotsPerDay: 4,
      volunteerCostPerSlot: 200,
      fixedOverhead: 35000,
      venueCount: 5,
      volunteerCount: 20,
      includeStarterEvents: true,
    });
    expect(planWithStarters.scenario.slots).toHaveLength(12);
    expect(planWithStarters.scenario.events).toHaveLength(3);
    expect(solveScenario(planWithStarters.scenario).final.validation.valid).toBe(true);

    const blankPlan = createPlanFromWizard({
      name: 'Minimal Blank Fest',
      totalAttendees: 500,
      budget: 150000,
      days: 1,
      slotsPerDay: 3,
      volunteerCostPerSlot: 150,
      fixedOverhead: 10000,
      venueCount: 2,
      volunteerCount: 6,
      includeStarterEvents: false,
    });
    expect(blankPlan.scenario.events).toHaveLength(1);
    expect(blankPlan.scenario.events.at(0)?.id).toBe('E01');
    expect(solveScenario(blankPlan.scenario).final.validation.valid).toBe(true);
  });

  it('keeps Demo Workspace strictly local-only (zero fetch calls)', async () => {
    const demo = signInDemoWorkspace();
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls++;
      return new Response('{}', { status: 200 });
    };
    const plans = loadUserPlans(demo.userId);
    const result = await syncUserPlans(demo, plans, { fetchImpl, isOnline: true });
    expect(result.status).toBe('demo-local');
    expect(calls).toBe(0);
  });

  it('supports cloud auth with zero wrong-password bypass on 401 and offline PBKDF2 fallback', async () => {
    const signupFetch: typeof fetch = async (input) => {
      expect(String(input)).toBe('/api/auth/signup');
      return new Response(
        JSON.stringify({
          ok: true,
          session: { userId: 'USR_CLOUD_1', name: 'Asha Rao', email: 'asha@college.edu', isDemo: false },
          token: 'signed-cloud-token-abc',
        }),
        { status: 201 },
      );
    };
    const created = await signUp(
      { name: 'Asha Rao', email: 'asha@college.edu', password: 'CloudPassword99' },
      { fetchImpl: signupFetch },
    );
    expect(created.authMode).toBe('cloud');
    expect(created.token).toBe('signed-cloud-token-abc');

    const reject401Fetch: typeof fetch = async () =>
      new Response(JSON.stringify({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Invalid email or password' } }), { status: 401 });
    try {
      await signIn({ email: 'asha@college.edu', password: 'CloudPassword99' }, { fetchImpl: reject401Fetch });
      throw new Error('Expected INVALID_CREDENTIALS on 401');
    } catch (err) {
      expect(err).toBeInstanceOf(AuthError);
      expect((err as AuthError).code).toBe('INVALID_CREDENTIALS');
    }

    const offlineFetch: typeof fetch = async () => {
      throw new TypeError('Failed to fetch');
    };
    const offlineOk = await signIn({ email: 'asha@college.edu', password: 'CloudPassword99' }, { fetchImpl: offlineFetch });
    expect(offlineOk.authMode).toBe('local');
    try {
      await signIn({ email: 'asha@college.edu', password: 'WrongPassword99' }, { fetchImpl: offlineFetch });
      throw new Error('Expected INVALID_CREDENTIALS offline');
    } catch (err) {
      expect(err).toBeInstanceOf(AuthError);
      expect((err as AuthError).code).toBe('INVALID_CREDENTIALS');
    }
  });

  it('queues offline mutations/tombstones and merges cleanly on reconnect', async () => {
    const cloudSession = {
      userId: 'USR_SYNC_1',
      name: 'Sync User',
      email: 'sync@college.edu',
      isDemo: false,
      token: 'tok-sync-xyz',
      authMode: 'cloud' as const,
    };
    const localPlan = createPlanFromWizard({
      name: 'Local Plan',
      totalAttendees: 500,
      budget: 200000,
      days: 1,
      slotsPerDay: 3,
      volunteerCostPerSlot: 200,
      fixedOverhead: 10000,
      venueCount: 2,
      volunteerCount: 6,
      includeStarterEvents: true,
    });
    const remotePlan = createPlanFromWizard({
      name: 'Remote Plan',
      totalAttendees: 600,
      budget: 250000,
      days: 1,
      slotsPerDay: 3,
      volunteerCostPerSlot: 200,
      fixedOverhead: 10000,
      venueCount: 2,
      volunteerCount: 6,
      includeStarterEvents: true,
    });
    recordPlanTombstone(cloudSession.userId, 'PLAN_DELETED_1', '2026-12-19T10:00:00.000Z');

    let calls = 0;
    const offlineResult = await syncUserPlans(cloudSession, [localPlan], {
      isOnline: false,
      fetchImpl: async () => {
        calls++;
        return new Response('{}', { status: 200 });
      },
    });
    expect(offlineResult.status).toBe('offline-pending');
    expect(calls).toBe(0);
    expect(loadSyncMeta(cloudSession.userId).pendingSync).toBe(true);

    let sentAuth: string | null = null;
    let sentTombstones: unknown = null;
    const reconnectFetch: typeof fetch = async (_input, init) => {
      sentAuth = new Headers(init?.headers).get('authorization');
      const body = JSON.parse(String(init?.body ?? '{}')) as { tombstones: unknown };
      sentTombstones = body.tombstones;
      return new Response(
        JSON.stringify({ ok: true, plans: [localPlan, remotePlan], syncedAt: '2026-12-19T10:05:00.000Z' }),
        { status: 200 },
      );
    };

    const synced = await syncUserPlans(cloudSession, [localPlan], { isOnline: true, fetchImpl: reconnectFetch });
    expect(sentAuth).toBe('Bearer tok-sync-xyz');
    expect(Array.isArray(sentTombstones) && sentTombstones.length === 1).toBe(true);
    expect(synced.status).toBe('synced');
    expect(loadUserPlans(cloudSession.userId)).toHaveLength(2);
    expect(loadSyncMeta(cloudSession.userId).pendingSync).toBe(false);
    expect(loadSyncMeta(cloudSession.userId).tombstones).toHaveLength(0);
  });
});
