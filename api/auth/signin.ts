import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { verifyPassword } from '../../src/lib/auth/passwordHasher.js';
import { isCloudStorageConfigured, parseServerEnv, type ServerEnv } from '../_lib/env.js';
import { sendError, sendJson } from '../_lib/errors.js';
import { SlidingWindowRateLimiter } from '../_lib/rateLimit.js';
import { readJsonObjectBody, runApiPipeline } from '../_lib/security.js';
import { signSessionToken } from '../_lib/sessionToken.js';
import { createSupabaseClient } from '../_lib/supabaseClient.js';

const SigninBodySchema = z.object({
  email: z.string().trim().toLowerCase().email().max(160),
  password: z.string().min(1).max(128),
});

export interface SigninHandlerDeps {
  env?: ServerEnv;
  limiter?: SlidingWindowRateLimiter;
  fetchImpl?: typeof fetch;
}

export function createSigninHandler(deps: SigninHandlerDeps = {}) {
  let defaultLimiter: SlidingWindowRateLimiter | undefined;

  return async function signinHandler(req: IncomingMessage, res: ServerResponse): Promise<void> {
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
        const parsed = SigninBodySchema.safeParse(body);
        if (!parsed.success) {
          sendError(res, 400, 'BAD_REQUEST', 'Valid email and password are required', requestId);
          return;
        }

        const supabase = createSupabaseClient({
          url: env.supabaseUrl,
          serviceRoleKey: env.supabaseServiceRoleKey,
          fetchImpl: deps.fetchImpl,
        });

        try {
          const user = await supabase.findUserByEmail(parsed.data.email);
          if (!user || !(await verifyPassword(parsed.data.password, user.password_hash))) {
            sendError(res, 401, 'UNAUTHORIZED', 'Invalid email or password', requestId);
            return;
          }
          const token = signSessionToken(
            { userId: user.user_id, email: user.email, name: user.name },
            env.sessionSigningSecret,
          );
          sendJson(res, 200, {
            ok: true,
            session: { userId: user.user_id, name: user.name, email: user.email, isDemo: false },
            token,
            requestId,
          });
        } catch {
          sendError(res, 503, 'SERVICE_UNAVAILABLE', 'Cloud storage temporarily unavailable', requestId);
        }
      },
    );
  };
}

export default createSigninHandler();
