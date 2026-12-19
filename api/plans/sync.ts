import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { ScenarioSchema } from '../../src/engine/schema.js';
import type { Scenario } from '../../src/engine/types.js';
import { isCloudStorageConfigured, parseServerEnv, type ServerEnv } from '../_lib/env.js';
import { sendError, sendJson } from '../_lib/errors.js';
import { SlidingWindowRateLimiter } from '../_lib/rateLimit.js';
import { readJsonObjectBody, runApiPipeline } from '../_lib/security.js';
import {
  DEMO_USER_ID,
  extractSessionToken,
  isDemoTokenHint,
  verifySessionToken,
} from '../_lib/sessionToken.js';
import {
  createSupabaseClient,
  MAX_CLOUD_PLANS_PER_USER,
  type CloudPlanRow,
} from '../_lib/supabaseClient.js';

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
  plans: z.array(SyncPlanItemSchema).max(MAX_CLOUD_PLANS_PER_USER).default([]),
  tombstones: z.array(SyncTombstoneSchema).max(MAX_CLOUD_PLANS_PER_USER).default([]),
});

interface ActivePlan {
  id: string;
  scenario: Scenario;
  updatedAt: string;
}

export interface SyncPlansHandlerDeps {
  env?: ServerEnv;
  limiter?: SlidingWindowRateLimiter;
  fetchImpl?: typeof fetch;
}

export function createSyncPlansHandler(deps: SyncPlansHandlerDeps = {}) {
  let defaultLimiter: SlidingWindowRateLimiter | undefined;

  return async function syncPlansHandler(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const resolvedEnv = deps.env;
    const limiter =
      deps.limiter ??
      (() => {
        if (!defaultLimiter) {
          const env = resolvedEnv ?? parseServerEnv();
          defaultLimiter = new SlidingWindowRateLimiter(
            env.rateLimitMax,
            env.rateLimitWindowMs,
            env.rateLimitMaxEntries,
          );
        }
        return defaultLimiter;
      })();

    await runApiPipeline(
      req,
      res,
      { allowedMethods: ['POST'], env: resolvedEnv, limiter, skipAuth: true },
      async ({ requestId, env }) => {
        if (!isCloudStorageConfigured(env) || !env.supabaseUrl || !env.supabaseServiceRoleKey || !env.sessionSigningSecret) {
          sendError(res, 503, 'SERVICE_UNAVAILABLE', 'Cloud storage is not configured on this server', requestId);
          return;
        }

        const token = extractSessionToken(req);
        if (!token) {
          res.setHeader('WWW-Authenticate', 'Bearer');
          sendError(res, 401, 'UNAUTHORIZED', 'Valid session token required', requestId);
          return;
        }
        if (isDemoTokenHint(token)) {
          sendError(res, 403, 'FORBIDDEN', 'Demo workspace is local-only and cannot sync to cloud storage', requestId);
          return;
        }
        const sessionPayload = verifySessionToken(token, env.sessionSigningSecret);
        if (!sessionPayload || sessionPayload.userId === DEMO_USER_ID) {
          res.setHeader('WWW-Authenticate', 'Bearer');
          sendError(res, 401, 'UNAUTHORIZED', 'Invalid or expired session token', requestId);
          return;
        }

        const body = await readJsonObjectBody(req);
        const parsed = SyncBodySchema.safeParse(body);
        if (!parsed.success) {
          const details = parsed.error.issues
            .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
            .join('; ');
          sendError(res, 400, 'BAD_REQUEST', details, requestId);
          return;
        }

        const supabase = createSupabaseClient({
          url: env.supabaseUrl,
          serviceRoleKey: env.supabaseServiceRoleKey,
          fetchImpl: deps.fetchImpl,
        });

        try {
          const cloudRows = await supabase.listUserPlans(sessionPayload.userId);
          const cloudById = new Map<string, CloudPlanRow>();
          const latestTsById = new Map<string, number>();
          const mergedActive = new Map<string, ActivePlan>();
          const upsertByPlanId = new Map<string, CloudPlanRow>();

          for (const row of cloudRows) {
            cloudById.set(row.plan_id, row);
            const cloudTs = Date.parse(row.updated_at);
            latestTsById.set(row.plan_id, Number.isFinite(cloudTs) ? cloudTs : 0);
            if (!row.deleted) {
              const validScenario = ScenarioSchema.safeParse(row.scenario_json);
              if (validScenario.success) {
                mergedActive.set(row.plan_id, {
                  id: row.plan_id,
                  scenario: validScenario.data,
                  updatedAt: row.updated_at,
                });
              }
            }
          }

          for (const item of parsed.data.plans) {
            const clientTs = Date.parse(item.updatedAt);
            const existingTs = latestTsById.get(item.id);
            if (existingTs === undefined || clientTs > existingTs) {
              latestTsById.set(item.id, clientTs);
              upsertByPlanId.set(item.id, {
                user_id: sessionPayload.userId,
                plan_id: item.id,
                scenario_json: item.scenario,
                updated_at: item.updatedAt,
                deleted: false,
              });
              mergedActive.set(item.id, {
                id: item.id,
                scenario: item.scenario,
                updatedAt: item.updatedAt,
              });
            }
          }

          for (const tomb of parsed.data.tombstones) {
            const tombTs = Date.parse(tomb.deletedAt);
            const existingTs = latestTsById.get(tomb.id);
            if (existingTs === undefined || tombTs > existingTs) {
              latestTsById.set(tomb.id, tombTs);
              const existingRow = cloudById.get(tomb.id);
              upsertByPlanId.set(tomb.id, {
                user_id: sessionPayload.userId,
                plan_id: tomb.id,
                scenario_json: existingRow?.scenario_json ?? {},
                updated_at: tomb.deletedAt,
                deleted: true,
              });
              mergedActive.delete(tomb.id);
            }
          }

          const toUpsert = Array.from(upsertByPlanId.values());
          if (toUpsert.length > 0) {
            await supabase.upsertUserPlans(toUpsert);
          }

          const sortedPlans = Array.from(mergedActive.values())
            .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
            .slice(0, MAX_CLOUD_PLANS_PER_USER);

          sendJson(res, 200, {
            ok: true,
            plans: sortedPlans,
            syncedAt: new Date().toISOString(),
            pushedCount: toUpsert.length,
            requestId,
          });
        } catch {
          sendError(
            res,
            503,
            'SERVICE_UNAVAILABLE',
            'Cloud storage temporarily unavailable; changes remain saved locally',
            requestId,
          );
        }
      },
    );
  };
}

export default createSyncPlansHandler();
