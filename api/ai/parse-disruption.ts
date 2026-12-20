import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { MAX_PARSE_TEXT_LENGTH } from '../../src/engine/defaults.js';
import { DisruptionSchema } from '../../src/engine/schema.js';
import { callAiJsonWithFailover } from '../_lib/aiProviders.js';
import { parseServerEnv, type ServerEnv } from '../_lib/env.js';
import { sendError, sendJson } from '../_lib/errors.js';
import {
  CrisisContextSchema,
  parseDisruptionLocally,
  sanitizeUpdateStrings,
} from '../_lib/localCrisisParser.js';
import { SlidingWindowRateLimiter } from '../_lib/rateLimit.js';
import { readJsonObjectBody, runApiPipeline } from '../_lib/security.js';

const ParseRequestSchema = z.object({
  text: z.string().trim().min(1).max(MAX_PARSE_TEXT_LENGTH),
  context: CrisisContextSchema,
});

const ParsedUpdatesOutputSchema = z.object({
  updates: z.array(DisruptionSchema).max(10),
});

const PARSE_SYSTEM_PROMPT =
  'Convert college festival disruption text into structured JSON: { "updates": Update[] }. ' +
  'Use only slotIds, venueIds, eventIds, speakerIds, and volunteerIds provided in context.';

export interface ParseDisruptionHandlerDeps {
  env?: ServerEnv;
  limiter?: SlidingWindowRateLimiter;
  fetchImpl?: typeof fetch;
}

export function createParseDisruptionHandler(deps: ParseDisruptionHandlerDeps = {}) {
  let defaultLimiter: SlidingWindowRateLimiter | undefined;

  return async function parseDisruptionHandler(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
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
      { allowedMethods: ['POST'], env: resolvedEnv, limiter },
      async ({ requestId, env }) => {
        const body = await readJsonObjectBody(req);
        const parsedReq = ParseRequestSchema.safeParse(body);
        if (!parsedReq.success) {
          const details = parsedReq.error.issues
            .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
            .join('; ');
          sendError(res, 400, 'BAD_REQUEST', details, requestId);
          return;
        }

        const { text, context } = parsedReq.data;
        const result = await callAiJsonWithFailover({
          cacheKeyInput: JSON.stringify({ route: 'parse-disruption', text, context }),
          systemPrompt: PARSE_SYSTEM_PROMPT,
          userData: { text, context },
          schema: ParsedUpdatesOutputSchema,
          env,
          fetchImpl: deps.fetchImpl,
          fallback: () => ({ updates: parseDisruptionLocally(text, context) }),
        });

        const safeUpdates = result.data.updates.map((upd) => sanitizeUpdateStrings(upd));
        sendJson(res, 200, {
          ok: true,
          requestId,
          provider: result.provider,
          cached: result.cached,
          updates: safeUpdates,
        });
      },
    );
  };
}

export default createParseDisruptionHandler();
