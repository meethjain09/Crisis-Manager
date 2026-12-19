import { z } from 'zod';
import type { UserSession } from '../auth/authService';
import { readStoredUserPlansRaw, saveUserPlans, SavedPlanSchema, type SavedPlan } from './scenarioStore';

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

const SYNC_META_KEY_PREFIX = 'crisis-manager-sync-v1:';
const DEMO_USER_ID = 'demo-workspace';
const MAX_TOMBSTONES = 50;
const REQUEST_TIMEOUT_MS = 8_000;

const PlanTombstoneSchema: z.ZodType<PlanTombstone> = z.object({
  id: z.string().trim().min(1).max(64),
  deletedAt: z.string().min(1).max(64),
});

const UserSyncMetaSchema: z.ZodType<UserSyncMeta> = z.object({
  pendingSync: z.boolean(),
  tombstones: z.array(PlanTombstoneSchema).max(MAX_TOMBSTONES),
  lastSyncedAt: z.string().min(1).max(64).optional(),
});

const SyncResponseSchema = z.object({
  ok: z.literal(true),
  plans: z.array(SavedPlanSchema),
  syncedAt: z.string().min(1).max(64),
});

function metaKeyFor(userId: string): string {
  return `${SYNC_META_KEY_PREFIX}${userId}`;
}

export function loadSyncMeta(userId: string): UserSyncMeta {
  if (typeof window === 'undefined') return { pendingSync: false, tombstones: [] };
  try {
    const raw = window.localStorage.getItem(metaKeyFor(userId));
    if (!raw) return { pendingSync: false, tombstones: [] };
    const validated = UserSyncMetaSchema.safeParse(JSON.parse(raw) as unknown);
    return validated.success ? validated.data : { pendingSync: false, tombstones: [] };
  } catch {
    return { pendingSync: false, tombstones: [] };
  }
}

export function saveSyncMeta(userId: string, meta: UserSyncMeta): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(metaKeyFor(userId), JSON.stringify(meta));
  } catch {
    // Ignore restricted storage write errors.
  }
}

export function markPendingSync(userId: string): void {
  const current = loadSyncMeta(userId);
  saveSyncMeta(userId, { ...current, pendingSync: true });
}

export function recordPlanTombstone(
  userId: string,
  planId: string,
  deletedAt = new Date().toISOString(),
): void {
  const current = loadSyncMeta(userId);
  const filtered = current.tombstones.filter((t) => t.id !== planId);
  const next = [...filtered, { id: planId, deletedAt }].slice(-MAX_TOMBSTONES);
  saveSyncMeta(userId, { ...current, pendingSync: true, tombstones: next });
}

export async function syncUserPlans(
  session: UserSession,
  localPlans: readonly SavedPlan[],
  options?: { fetchImpl?: typeof fetch; isOnline?: boolean },
): Promise<SyncPlansResult> {
  // Hard guard: demo workspace is strictly local-only and never touches network.
  if (session.isDemo || session.userId === DEMO_USER_ID) {
    return { status: 'demo-local', plans: [...localPlans] };
  }
  if (!session.token) {
    return { status: 'local-only', plans: [...localPlans] };
  }

  const online =
    options?.isOnline ?? (typeof navigator === 'undefined' ? true : navigator.onLine !== false);
  if (!online) {
    markPendingSync(session.userId);
    return { status: 'offline-pending', plans: [...localPlans], message: 'Offline — saved locally' };
  }

  const fetchFn = options?.fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch : undefined);
  if (!fetchFn) {
    markPendingSync(session.userId);
    return { status: 'offline-pending', plans: [...localPlans], message: 'Offline — saved locally' };
  }

  const meta = loadSyncMeta(session.userId);
  const sentPlanTs = new Map<string, number>(localPlans.map((p) => [p.id, Date.parse(p.updatedAt)]));
  const sentTombTs = new Map<string, number>(meta.tombstones.map((t) => [t.id, Date.parse(t.deletedAt)]));
  try {
    const res = await fetchFn('/api/plans/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({ plans: localPlans, tombstones: meta.tombstones }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (res.ok) {
      const parsed = SyncResponseSchema.safeParse((await res.json()) as unknown);
      if (!parsed.success) {
        markPendingSync(session.userId);
        return { status: 'offline-pending', plans: [...localPlans], message: 'Offline — saved locally' };
      }
      const liveLocal = readStoredUserPlansRaw(session.userId) ?? [...localPlans];
      const liveMeta = loadSyncMeta(session.userId);
      const remainingTombstones = liveMeta.tombstones.filter(
        (t) => Date.parse(t.deletedAt) > (sentTombTs.get(t.id) ?? -1),
      );
      const tombMap = new Map(remainingTombstones.map((t) => [t.id, Date.parse(t.deletedAt)]));
      const serverById = new Map(parsed.data.plans.map((p) => [p.id, p]));
      const mergedById = new Map<string, SavedPlan>();

      for (const sp of parsed.data.plans) {
        const tTs = tombMap.get(sp.id);
        if (tTs === undefined || Date.parse(sp.updatedAt) > tTs) mergedById.set(sp.id, sp);
      }
      for (const lp of liveLocal) {
        if (tombMap.has(lp.id)) continue;
        const lpTs = Date.parse(lp.updatedAt);
        const sentTs = sentPlanTs.get(lp.id);
        const mutatedInFlight = sentTs === undefined || lpTs > sentTs;
        const existing = mergedById.get(lp.id);
        if (existing !== undefined) {
          if (lpTs > Date.parse(existing.updatedAt)) mergedById.set(lp.id, lp);
        } else if (mutatedInFlight || parsed.data.plans.length === 0) {
          mergedById.set(lp.id, lp);
        }
      }

      const mergedPlans: SavedPlan[] = [];
      const pushed = new Set<string>();
      for (const lp of liveLocal) {
        const chosen = mergedById.get(lp.id);
        if (chosen && !pushed.has(chosen.id)) {
          mergedPlans.push(chosen);
          pushed.add(chosen.id);
        }
      }
      for (const sp of parsed.data.plans) {
        const chosen = mergedById.get(sp.id);
        if (chosen && !pushed.has(chosen.id)) {
          mergedPlans.push(chosen);
          pushed.add(chosen.id);
        }
      }

      const stillPending =
        remainingTombstones.length > 0 ||
        mergedPlans.some((p) => {
          const sp = serverById.get(p.id);
          return !sp || Date.parse(p.updatedAt) > Date.parse(sp.updatedAt);
        });
      if (mergedPlans.length > 0) saveUserPlans(session.userId, mergedPlans);
      saveSyncMeta(session.userId, {
        pendingSync: stillPending,
        tombstones: remainingTombstones,
        lastSyncedAt: parsed.data.syncedAt,
      });
      return {
        status: 'synced',
        plans: mergedPlans.length > 0 ? mergedPlans : [...liveLocal],
        syncedAt: parsed.data.syncedAt,
      };
    }

    if (res.status === 401 || res.status === 403) {
      return {
        status: 'local-only',
        plans: [...localPlans],
        message: 'Sign in again to resume cloud sync',
      };
    }

    markPendingSync(session.userId);
    return { status: 'offline-pending', plans: [...localPlans], message: 'Offline — saved locally' };
  } catch {
    markPendingSync(session.userId);
    return { status: 'offline-pending', plans: [...localPlans], message: 'Offline — saved locally' };
  }
}
