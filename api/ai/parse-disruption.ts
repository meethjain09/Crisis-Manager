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
  'Use ONLY slotIds, venueIds, eventIds, speakerIds, and volunteerIds provided in context. ' +
  'Every Update MUST contain "id" (string, e.g. "U_AI_1"), "atSlotId" (matching a context slotId, or null), optional "description" (string), and one exact "type" shape:\n' +
  '- VENUE_CLOSE: { "id", "atSlotId", "type": "VENUE_CLOSE", "venueIds": ["V1"], "slotIds"?: ["S2"] }\n' +
  '- SPEAKER_CANCEL: { "id", "atSlotId", "type": "SPEAKER_CANCEL", "speakerId"?: "SPK1", "eventId"?: "E1", "slotIds"?: ["S2"] }\n' +
  '- SPONSOR_WITHDRAW: { "id", "atSlotId", "type": "SPONSOR_WITHDRAW", "percent"?: 30, "amount"?: 150000 }\n' +
  '- BUDGET_CHANGE: { "id", "atSlotId", "type": "BUDGET_CHANGE", "newBudget"?: 350000, "delta"?: 50000 }\n' +
  '- VOLUNTEER_UNAVAILABLE: { "id", "atSlotId", "type": "VOLUNTEER_UNAVAILABLE", "volunteerIds": ["VOL1"], "slotIds"?: ["S2"] }\n' +
  '- ATTENDANCE_CHANGE: { "id", "atSlotId", "type": "ATTENDANCE_CHANGE", "eventId": "E1", "expectedAttendance": 200 }\n' +
  '- EVENT_CANCEL: { "id", "atSlotId", "type": "EVENT_CANCEL", "eventId": "E1" }';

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
