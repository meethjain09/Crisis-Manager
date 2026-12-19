import type { IncomingMessage, ServerResponse } from 'node:http';
import { isCloudStorageConfigured, parseServerEnv, type ServerEnv } from './_lib/env.js';
import { sendJson } from './_lib/errors.js';
import { SlidingWindowRateLimiter } from './_lib/rateLimit.js';
import { runApiPipeline } from './_lib/security.js';

export interface HealthHandlerDeps {
  env?: ServerEnv;
  limiter?: SlidingWindowRateLimiter;
}

export function createHealthHandler(deps: HealthHandlerDeps = {}) {
  let defaultLimiter: SlidingWindowRateLimiter | undefined;

  return async function healthHandler(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const resolvedEnv = deps.env;
    const limiter =
      deps.limiter ??
      (() => {
        if (!defaultLimiter) {
          const env = resolvedEnv ?? parseServerEnv();
          defaultLimiter = new SlidingWindowRateLimiter(env.rateLimitMax, env.rateLimitWindowMs, env.rateLimitMaxEntries);
        }
        return defaultLimiter;
      })();

    await runApiPipeline(
      req,
      res,
      { allowedMethods: ['GET'], env: resolvedEnv, limiter, skipAuth: true },
      ({ requestId, env }) => {
        sendJson(res, 200, {
          ok: true,
          status: 'healthy',
          engine: 'deterministic',
          aiConfigured: {
            gemini: Boolean(env.geminiApiKey),
            nvidiaNim: Boolean(env.nvidiaNimApiKey),
          },
          cloudStorageConfigured: isCloudStorageConfigured(env),
          requestId,
        });
      },
    );
  };
}

export default createHealthHandler();
