import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { MAX_BRIEFING_SUMMARY_LENGTH } from '../../src/engine/defaults.js';
import { sanitizeText } from '../../src/engine/sanitize.js';
import { callAiJsonWithFailover } from '../_lib/aiProviders.js';
import { parseServerEnv, type ServerEnv } from '../_lib/env.js';
import { sendError, sendJson } from '../_lib/errors.js';
import { BriefingInputSchema, buildLocalBriefing } from '../_lib/localCrisisParser.js';
import { SlidingWindowRateLimiter } from '../_lib/rateLimit.js';
import { readJsonObjectBody, runApiPipeline } from '../_lib/security.js';

const BriefingOutputSchema = z.object({
  summary: z.string().trim().min(1).max(500),
});

const BRIEFING_SYSTEM_PROMPT =
  'Write a concise, factual 2-sentence executive briefing describing the festival schedule snapshot. ' +
  'Return ONLY JSON matching { "summary": string }. Cite exact INR numbers from the payload.';

export interface BriefingHandlerDeps {
  env?: ServerEnv;
  limiter?: SlidingWindowRateLimiter;
  fetchImpl?: typeof fetch;
}

export function createBriefingHandler(deps: BriefingHandlerDeps = {}) {
  let defaultLimiter: SlidingWindowRateLimiter | undefined;

  return async function briefingHandler(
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
        const parsedReq = BriefingInputSchema.safeParse(body);
        if (!parsedReq.success) {
          const details = parsedReq.error.issues
            .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
            .join('; ');
          sendError(res, 400, 'BAD_REQUEST', details, requestId);
          return;
        }

        const input = parsedReq.data;
        const result = await callAiJsonWithFailover({
          cacheKeyInput: JSON.stringify({ route: 'briefing', input }),
          systemPrompt: BRIEFING_SYSTEM_PROMPT,
          userData: input,
          schema: BriefingOutputSchema,
          env,
          fetchImpl: deps.fetchImpl,
          fallback: () => ({ summary: buildLocalBriefing(input) }),
        });

        sendJson(res, 200, {
          ok: true,
          requestId,
          provider: result.provider,
          cached: result.cached,
          summary: sanitizeText(result.data.summary, MAX_BRIEFING_SUMMARY_LENGTH),
        });
      },
    );
  };
}

export default createBriefingHandler();
