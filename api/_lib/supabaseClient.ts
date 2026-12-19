import { z } from 'zod';

export const MAX_CLOUD_PLANS_PER_USER = 50;
const REQUEST_TIMEOUT_MS = 8_000;

export class SupabaseRequestError extends Error {
  public readonly status: number;
  public readonly isConflict: boolean;

  constructor(status: number, isConflict: boolean, message: string) {
    super(message);
    this.name = 'SupabaseRequestError';
    this.status = status;
    this.isConflict = isConflict;
  }
}

export interface CloudUserRow {
  user_id: string;
  email: string;
  name: string;
  password_hash: string;
}

export interface CloudPlanRow {
  user_id: string;
  plan_id: string;
  scenario_json: unknown;
  updated_at: string;
  deleted: boolean;
}

export interface SupabaseClientConfig {
  url: string;
  serviceRoleKey: string;
  fetchImpl?: typeof fetch;
}

const CloudUserRowSchema: z.ZodType<CloudUserRow> = z.object({
  user_id: z.string().min(1),
  email: z.string().email(),
  name: z.string().min(1),
  password_hash: z.string().min(1),
});

const CloudPlanRowSchema: z.ZodType<CloudPlanRow> = z.object({
  user_id: z.string().min(1),
  plan_id: z.string().min(1),
  scenario_json: z.unknown(),
  updated_at: z.string().min(1),
  deleted: z.boolean(),
});

function buildHeaders(serviceRoleKey: string, extra?: ReadonlyArray<readonly [string, string]>): Headers {
  const headers = new Headers({
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  });
  if (extra) {
    for (const [k, v] of extra) headers.set(k, v);
  }
  return headers;
}

async function safeRequest(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<Response> {
  try {
    return await fetchImpl(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch {
    throw new SupabaseRequestError(503, false, 'Cloud storage request failed');
  }
}

export function createSupabaseClient(config: SupabaseClientConfig) {
  const base = config.url.endsWith('/') ? config.url.slice(0, -1) : config.url;
  const fetchImpl = config.fetchImpl ?? globalThis.fetch;

  return {
    async findUserByEmail(email: string): Promise<CloudUserRow | null> {
      const target =
        `${base}/rest/v1/app_users?email=eq.${encodeURIComponent(email)}` +
        '&select=user_id,email,name,password_hash&limit=1';
      const res = await safeRequest(fetchImpl, target, {
        method: 'GET',
        headers: buildHeaders(config.serviceRoleKey),
      });
      if (!res.ok) {
        throw new SupabaseRequestError(res.status, false, `Cloud user lookup failed (HTTP ${res.status})`);
      }
      let data: unknown;
      try {
        data = (await res.json()) as unknown;
      } catch {
        throw new SupabaseRequestError(502, false, 'Invalid response from cloud storage');
      }
      const parsed = z.array(CloudUserRowSchema).safeParse(data);
      if (!parsed.success) {
        throw new SupabaseRequestError(502, false, 'Unexpected user record format from cloud storage');
      }
      return parsed.data.at(0) ?? null;
    },

    async insertUser(row: CloudUserRow): Promise<void> {
      const res = await safeRequest(fetchImpl, `${base}/rest/v1/app_users`, {
        method: 'POST',
        headers: buildHeaders(config.serviceRoleKey, [['Prefer', 'return=minimal']]),
        body: JSON.stringify(row),
      });
      if (res.ok) return;
      let errText = '';
      try {
        errText = await res.text();
      } catch {
        errText = '';
      }
      const isDup =
        res.status === 409 ||
        errText.toLowerCase().includes('duplicate key') ||
        errText.includes('23505');
      if (isDup) {
        throw new SupabaseRequestError(409, true, 'Account already exists');
      }
      throw new SupabaseRequestError(res.status, false, `Cloud account creation failed (HTTP ${res.status})`);
    },

    async listUserPlans(userId: string): Promise<CloudPlanRow[]> {
      const target =
        `${base}/rest/v1/user_plans?user_id=eq.${encodeURIComponent(userId)}` +
        `&select=user_id,plan_id,scenario_json,updated_at,deleted&order=updated_at.desc&limit=${MAX_CLOUD_PLANS_PER_USER}`;
      const res = await safeRequest(fetchImpl, target, {
        method: 'GET',
        headers: buildHeaders(config.serviceRoleKey),
      });
      if (!res.ok) {
        throw new SupabaseRequestError(res.status, false, `Cloud plans fetch failed (HTTP ${res.status})`);
      }
      let data: unknown;
      try {
        data = (await res.json()) as unknown;
      } catch {
        throw new SupabaseRequestError(502, false, 'Invalid response from cloud storage');
      }
      const parsed = z.array(CloudPlanRowSchema).safeParse(data);
      if (!parsed.success) {
        throw new SupabaseRequestError(502, false, 'Unexpected plans record format from cloud storage');
      }
      return parsed.data;
    },

    async upsertUserPlans(rows: readonly CloudPlanRow[]): Promise<void> {
      if (rows.length === 0) return;
      const target = `${base}/rest/v1/user_plans?on_conflict=user_id,plan_id`;
      const res = await safeRequest(fetchImpl, target, {
        method: 'POST',
        headers: buildHeaders(config.serviceRoleKey, [['Prefer', 'resolution=merge-duplicates,return=minimal']]),
        body: JSON.stringify(rows),
      });
      if (!res.ok) {
        throw new SupabaseRequestError(res.status, false, `Cloud plans sync failed (HTTP ${res.status})`);
      }
    },
  };
}
