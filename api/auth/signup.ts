import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { generateSecureId, sanitizeText } from '../../src/engine/sanitize.js';
import { hashPassword } from '../../src/lib/auth/passwordHasher.js';
import { isCloudStorageConfigured, parseServerEnv, type ServerEnv } from '../_lib/env.js';
import { sendError, sendJson } from '../_lib/errors.js';
import { SlidingWindowRateLimiter } from '../_lib/rateLimit.js';
import { readJsonObjectBody, runApiPipeline } from '../_lib/security.js';
import { signSessionToken } from '../_lib/sessionToken.js';
import { createSupabaseClient, SupabaseRequestError } from '../_lib/supabaseClient.js';

const DEMO_EMAIL = 'demo@crisismanager.local';
const MIN_NAME_LEN = 2;
const MAX_NAME_LEN = 80;

const SignupBodySchema = z.object({
  name: z.string().min(1).max(160),
  email: z.string().trim().toLowerCase().email().max(160),
  password: z.string().min(8).max(128),
});

export interface SignupHandlerDeps {
  env?: ServerEnv;
  limiter?: SlidingWindowRateLimiter;
  fetchImpl?: typeof fetch;
}

export function createSignupHandler(deps: SignupHandlerDeps = {}) {
  let defaultLimiter: SlidingWindowRateLimiter | undefined;

  return async function signupHandler(req: IncomingMessage, res: ServerResponse): Promise<void> {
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

        const body = await readJsonObjectBody(req);
        const parsed = SignupBodySchema.safeParse(body);
        if (!parsed.success) {
          const details = parsed.error.issues
            .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
            .join('; ');
          sendError(res, 400, 'BAD_REQUEST', details, requestId);
          return;
        }

        const cleanName = sanitizeText(parsed.data.name, MAX_NAME_LEN);
        if (cleanName.length < MIN_NAME_LEN) {
          sendError(res, 400, 'BAD_REQUEST', 'Full name must be at least 2 characters', requestId);
          return;
        }
        const email = parsed.data.email;
        if (email === DEMO_EMAIL) {
          sendError(res, 403, 'FORBIDDEN', 'Demo email is reserved for the local-only demo workspace', requestId);
          return;
        }

        const supabase = createSupabaseClient({
          url: env.supabaseUrl,
          serviceRoleKey: env.supabaseServiceRoleKey,
          fetchImpl: deps.fetchImpl,
        });

        try {
          const existing = await supabase.findUserByEmail(email);
          if (existing) {
            sendError(res, 409, 'CONFLICT', 'An account with this email already exists', requestId);
            return;
          }
          const userId = generateSecureId('USR');
          const passwordHash = await hashPassword(parsed.data.password);
          await supabase.insertUser({
            user_id: userId,
            email,
            name: cleanName,
            password_hash: passwordHash,
          });
          const token = signSessionToken({ userId, email, name: cleanName }, env.sessionSigningSecret);
          sendJson(res, 201, {
            ok: true,
            session: { userId, name: cleanName, email, isDemo: false },
            token,
            requestId,
          });
        } catch (err) {
          if (err instanceof SupabaseRequestError && err.isConflict) {
            sendError(res, 409, 'CONFLICT', 'An account with this email already exists', requestId);
            return;
          }
          sendError(res, 503, 'SERVICE_UNAVAILABLE', 'Cloud storage temporarily unavailable', requestId);
        }
      },
    );
  };
}

export default createSignupHandler();
