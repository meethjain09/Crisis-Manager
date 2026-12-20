import { z } from 'zod';

export interface ServerEnv {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  strictAuthLockdown: boolean;
  rateLimitMax: number;
  solveRateLimitMax?: number;
  rateLimitWindowMs: number;
  rateLimitMaxEntries: number;
  allowedOrigins: string[];
  apiBearerToken: string | undefined;
  geminiApiKey: string | undefined;
  nvidiaNimApiKey: string | undefined;
  supabaseUrl: string | undefined;
  supabaseServiceRoleKey: string | undefined;
  sessionSigningSecret: string | undefined;
}

const MIN_SESSION_SECRET_LENGTH = 16;

const DEFAULT_PORT = 3000;
const DEFAULT_RATE_LIMIT_MAX = 60;
const DEFAULT_SOLVE_RATE_LIMIT_MAX = 120;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const DEFAULT_RATE_LIMIT_MAX_ENTRIES = 2_000;
const MIN_RATE_LIMIT_ENTRIES = 100;
const MAX_RATE_LIMIT_ENTRIES = 50_000;
const MAX_PORT = 65_535;
const MAX_RATE_LIMIT = 10_000;
const MIN_WINDOW_MS = 1_000;
const MAX_WINDOW_MS = 3_600_000;

function readEnv(rawEnv: Record<string, string | undefined>, key: string): string | undefined {
  const value = Reflect.get(rawEnv, key);
  return typeof value === 'string' ? value : undefined;
}

function isPlaceholderSecret(value: string): boolean {
  const lower = value.toLowerCase();
  return (
    lower === 'placeholder' ||
    lower === 'changeme' ||
    lower.startsWith('your_') ||
    lower.startsWith('demo_') ||
    (lower.startsWith('<') && lower.endsWith('>'))
  );
}

const optionalSecretSchema = z
  .string()
  .optional()
  .transform((raw) => {
    if (raw === undefined) return undefined;
    const trimmed = raw.trim();
    if (trimmed.length === 0 || isPlaceholderSecret(trimmed)) return undefined;
    return trimmed;
  });

const optionalSupabaseUrlSchema = z
  .string()
  .optional()
  .transform((raw, ctx) => {
    if (raw === undefined) return undefined;
    const trimmed = raw.trim();
    if (trimmed.length === 0 || isPlaceholderSecret(trimmed)) return undefined;
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'SUPABASE_URL must be a valid HTTPS URL' });
      return z.NEVER;
    }
    if (
      parsed.protocol !== 'https:' ||
      parsed.username !== '' ||
      parsed.password !== '' ||
      parsed.search !== '' ||
      parsed.hash !== ''
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'SUPABASE_URL must be a bare https:// origin without credentials, query, or hash',
      });
      return z.NEVER;
    }
    return parsed.origin;
  });

const optionalSessionSecretSchema = optionalSecretSchema.superRefine((val, ctx) => {
  if (val !== undefined && val.length < MIN_SESSION_SECRET_LENGTH) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `SESSION_SIGNING_SECRET must be at least ${MIN_SESSION_SECRET_LENGTH} characters`,
    });
  }
});

function parseBoundedInt(
  raw: string | undefined,
  field: string,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === undefined || raw.trim().length === 0) return fallback;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid ${field}: expected integer between ${min} and ${max}`);
  }
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < min || num > max) {
    throw new Error(`Invalid ${field}: expected integer between ${min} and ${max}`);
  }
  return num;
}

const strictBooleanSchema = z
  .string()
  .optional()
  .transform((raw, ctx) => {
    if (raw === undefined) return false;
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'STRICT_AUTH_LOCKDOWN must be true, false, 1, or 0',
    });
    return z.NEVER;
  });

const allowedOriginsSchema = z
  .string()
  .optional()
  .transform((raw, ctx) => {
    if (raw === undefined || raw.trim().length === 0) return [];
    const entries = raw
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    const origins: string[] = [];
    for (const entry of entries) {
      if (entry === '*' || entry.toLowerCase() === 'null') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Disallowed CORS origin "${entry}" in ALLOWED_ORIGINS`,
        });
        return z.NEVER;
      }
      let parsed: URL;
      try {
        parsed = new URL(entry);
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Invalid URL "${entry}" in ALLOWED_ORIGINS`,
        });
        return z.NEVER;
      }
      if (
        (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
        parsed.username !== '' ||
        parsed.password !== '' ||
        parsed.origin !== entry
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `ALLOWED_ORIGINS entry "${entry}" must be a bare http(s) origin without credentials, path, or trailing slash`,
        });
        return z.NEVER;
      }
      origins.push(parsed.origin);
    }
    return origins;
  });

const serverEnvSchema = z.object({
  nodeEnv: z.enum(['development', 'test', 'production']),
  port: z.number().int().min(1).max(MAX_PORT),
  strictAuthLockdown: strictBooleanSchema,
  rateLimitMax: z.number().int().min(1).max(MAX_RATE_LIMIT),
  solveRateLimitMax: z.number().int().min(1).max(MAX_RATE_LIMIT),
  rateLimitWindowMs: z.number().int().min(MIN_WINDOW_MS).max(MAX_WINDOW_MS),
  rateLimitMaxEntries: z.number().int().min(MIN_RATE_LIMIT_ENTRIES).max(MAX_RATE_LIMIT_ENTRIES),
  allowedOrigins: allowedOriginsSchema,
  apiBearerToken: optionalSecretSchema,
  geminiApiKey: optionalSecretSchema,
  nvidiaNimApiKey: optionalSecretSchema,
  supabaseUrl: optionalSupabaseUrlSchema,
  supabaseServiceRoleKey: optionalSecretSchema,
  sessionSigningSecret: optionalSessionSecretSchema,
});

export function isCloudStorageConfigured(env: ServerEnv): boolean {
  return Boolean(env.supabaseUrl && env.supabaseServiceRoleKey && env.sessionSigningSecret);
}

export function parseServerEnv(
  rawEnv: Record<string, string | undefined> = process.env,
): ServerEnv {
  const rawNodeEnv = readEnv(rawEnv, 'NODE_ENV')?.trim();
  const parsed = serverEnvSchema.safeParse({
    nodeEnv: rawNodeEnv && rawNodeEnv.length > 0 ? rawNodeEnv : 'development',
    port: parseBoundedInt(readEnv(rawEnv, 'PORT'), 'PORT', DEFAULT_PORT, 1, MAX_PORT),
    strictAuthLockdown: readEnv(rawEnv, 'STRICT_AUTH_LOCKDOWN'),
    rateLimitMax: parseBoundedInt(
      readEnv(rawEnv, 'RATE_LIMIT_MAX'),
      'RATE_LIMIT_MAX',
      DEFAULT_RATE_LIMIT_MAX,
      1,
      MAX_RATE_LIMIT,
    ),
    solveRateLimitMax: parseBoundedInt(
      readEnv(rawEnv, 'SOLVE_RATE_LIMIT_MAX'),
      'SOLVE_RATE_LIMIT_MAX',
      DEFAULT_SOLVE_RATE_LIMIT_MAX,
      1,
      MAX_RATE_LIMIT,
    ),
    rateLimitWindowMs: parseBoundedInt(
      readEnv(rawEnv, 'RATE_LIMIT_WINDOW_MS'),
      'RATE_LIMIT_WINDOW_MS',
      DEFAULT_RATE_LIMIT_WINDOW_MS,
      MIN_WINDOW_MS,
      MAX_WINDOW_MS,
    ),
    rateLimitMaxEntries: parseBoundedInt(
      readEnv(rawEnv, 'RATE_LIMIT_MAX_ENTRIES'),
      'RATE_LIMIT_MAX_ENTRIES',
      DEFAULT_RATE_LIMIT_MAX_ENTRIES,
      MIN_RATE_LIMIT_ENTRIES,
      MAX_RATE_LIMIT_ENTRIES,
    ),
    allowedOrigins: readEnv(rawEnv, 'ALLOWED_ORIGINS'),
    apiBearerToken: readEnv(rawEnv, 'API_BEARER_TOKEN'),
    geminiApiKey: readEnv(rawEnv, 'GEMINI_API_KEY'),
    nvidiaNimApiKey: readEnv(rawEnv, 'NVIDIA_NIM_API_KEY'),
    supabaseUrl: readEnv(rawEnv, 'SUPABASE_URL'),
    supabaseServiceRoleKey: readEnv(rawEnv, 'SUPABASE_SERVICE_ROLE_KEY'),
    sessionSigningSecret: readEnv(rawEnv, 'SESSION_SIGNING_SECRET'),
  });
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid server environment: ${details}`);
  }
  return parsed.data;
}
