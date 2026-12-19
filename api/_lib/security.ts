import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { MAX_UPLOAD_BYTES } from '../../src/engine/defaults.js';
import { ScenarioInputError } from '../../src/engine/sanitize.js';
import { parseServerEnv, type ServerEnv } from './env.js';
import { sendError, type ApiErrorCode } from './errors.js';
import { normalizeClientIp, SlidingWindowRateLimiter } from './rateLimit.js';

export const MAX_API_BODY_BYTES = MAX_UPLOAD_BYTES;
const MIN_BEARER_LENGTH = 8;
const MAX_BEARER_LENGTH = 4096;
const BEARER_TOKEN_RE = /^[A-Za-z0-9\-._~+/]+=*$/;

export const API_SECURITY_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ['X-Content-Type-Options', 'nosniff'],
  ['X-Frame-Options', 'DENY'],
  ['Referrer-Policy', 'strict-origin-when-cross-origin'],
  ['Permissions-Policy', 'camera=(), microphone=(), geolocation=()'],
  ['Cache-Control', 'no-store'],
  ['X-DNS-Prefetch-Control', 'off'],
  ['X-Permitted-Cross-Domain-Policies', 'none'],
  ['Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'"],
  ['Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload'],
  ['Cross-Origin-Opener-Policy', 'same-origin'],
  ['Cross-Origin-Resource-Policy', 'same-origin'],
];

class HttpRequestError extends Error {
  public readonly status: number;
  public readonly code: ApiErrorCode;

  constructor(status: number, code: ApiErrorCode, message: string) {
    super(message);
    this.name = 'HttpRequestError';
    this.status = status;
    this.code = code;
  }
}

function readHeader(req: IncomingMessage, name: string): string | undefined {
  const value = Reflect.get(req.headers, name);
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    const first = value.at(0);
    return typeof first === 'string' ? first : undefined;
  }
  return undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function applySecurityHeaders(res: ServerResponse, requestId: string): void {
  res.removeHeader('X-Powered-By');
  res.setHeader('X-Request-Id', requestId);
  for (const [headerName, headerValue] of API_SECURITY_HEADERS) {
    res.setHeader(headerName, headerValue);
  }
}

function isOriginAllowed(origin: string, env: ServerEnv): boolean {
  if (origin === '*' || origin.toLowerCase() === 'null') return false;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.origin !== origin) return false;
  if (env.allowedOrigins.includes(origin)) return true;

  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl && origin === `https://${vercelUrl}`) return true;

  if (env.nodeEnv !== 'production' && parsed.protocol === 'http:') {
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  }
  return false;
}

export function enforceCors(
  req: IncomingMessage,
  res: ServerResponse,
  env: ServerEnv,
  requestId: string,
): 'ok' | 'handled' {
  res.setHeader('Vary', 'Origin');
  const origin = readHeader(req, 'origin')?.trim();
  if (!origin) return 'ok';

  if (!isOriginAllowed(origin, env)) {
    sendError(res, 403, 'FORBIDDEN', 'Origin not allowed by CORS policy', requestId);
    return 'handled';
  }

  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if ((req.method ?? '').toUpperCase() === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return 'handled';
  }
  return 'ok';
}

export function enforceBearerAuth(
  req: IncomingMessage,
  res: ServerResponse,
  env: ServerEnv,
  requestId: string,
): boolean {
  if (!env.strictAuthLockdown) return true;
  const fail = (): false => {
    res.setHeader('WWW-Authenticate', 'Bearer');
    sendError(res, 401, 'UNAUTHORIZED', 'Valid Bearer token required', requestId);
    return false;
  };

  const expected = env.apiBearerToken;
  const authHeader = readHeader(req, 'authorization')?.trim();
  if (!expected || !authHeader || !authHeader.startsWith('Bearer ')) return fail();

  const token = authHeader.slice(7).trim();
  if (token.length < MIN_BEARER_LENGTH || token.length > MAX_BEARER_LENGTH || !BEARER_TOKEN_RE.test(token)) {
    return fail();
  }

  const actualBuf = Buffer.from(token, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (actualBuf.byteLength !== expectedBuf.byteLength || !timingSafeEqual(actualBuf, expectedBuf)) {
    return fail();
  }
  return true;
}

function parseJsonObjectString(raw: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new HttpRequestError(400, 'BAD_REQUEST', 'Malformed JSON request body');
  }
  if (!isPlainObject(parsed)) {
    throw new HttpRequestError(400, 'BAD_REQUEST', 'Request body must be a JSON object');
  }
  return parsed;
}

export async function readJsonObjectBody(
  req: IncomingMessage,
  maxBytes = MAX_API_BODY_BYTES,
): Promise<Record<string, unknown>> {
  let preParsed: unknown;
  try {
    preParsed = Reflect.get(req, 'body') as unknown;
  } catch {
    throw new HttpRequestError(400, 'BAD_REQUEST', 'Malformed JSON request body');
  }
  if (preParsed !== undefined) {
    if (typeof preParsed === 'string') {
      if (Buffer.byteLength(preParsed, 'utf8') > maxBytes) {
        throw new HttpRequestError(413, 'PAYLOAD_TOO_LARGE', `Request body exceeds ${maxBytes} bytes`);
      }
      return parseJsonObjectString(preParsed);
    }
    if (Buffer.isBuffer(preParsed)) {
      if (preParsed.byteLength > maxBytes) {
        throw new HttpRequestError(413, 'PAYLOAD_TOO_LARGE', `Request body exceeds ${maxBytes} bytes`);
      }
      return parseJsonObjectString(preParsed.toString('utf8'));
    }
    if (!isPlainObject(preParsed)) {
      throw new HttpRequestError(400, 'BAD_REQUEST', 'Request body must be a JSON object');
    }
    if (Buffer.byteLength(JSON.stringify(preParsed), 'utf8') > maxBytes) {
      throw new HttpRequestError(413, 'PAYLOAD_TOO_LARGE', `Request body exceeds ${maxBytes} bytes`);
    }
    return preParsed;
  }

  const contentLengthHeader = readHeader(req, 'content-length');
  if (contentLengthHeader !== undefined) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new HttpRequestError(413, 'PAYLOAD_TOO_LARGE', `Request body exceeds ${maxBytes} bytes`);
    }
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    totalBytes += buf.byteLength;
    if (totalBytes > maxBytes) {
      throw new HttpRequestError(413, 'PAYLOAD_TOO_LARGE', `Request body exceeds ${maxBytes} bytes`);
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return parseJsonObjectString(text);
}

export interface ApiPipelineOptions {
  allowedMethods: readonly string[];
  env?: ServerEnv;
  limiter?: SlidingWindowRateLimiter;
  skipAuth?: boolean;
}

export async function runApiPipeline(
  req: IncomingMessage,
  res: ServerResponse,
  options: ApiPipelineOptions,
  handler: (ctx: { requestId: string; env: ServerEnv }) => Promise<void> | void,
): Promise<void> {
  const requestId = randomUUID();
  applySecurityHeaders(res, requestId);

  try {
    const env = options.env ?? parseServerEnv();
    if (enforceCors(req, res, env, requestId) === 'handled') return;

    const method = (req.method ?? 'GET').toUpperCase();
    if (!options.allowedMethods.includes(method)) {
      res.setHeader('Allow', options.allowedMethods.join(', '));
      sendError(res, 405, 'METHOD_NOT_ALLOWED', `Method ${method} is not allowed`, requestId);
      return;
    }

    if (options.skipAuth !== true && !enforceBearerAuth(req, res, env, requestId)) return;

    if (options.limiter !== undefined) {
      const rate = options.limiter.check(normalizeClientIp(req));
      res.setHeader('X-RateLimit-Limit', String(rate.limit));
      res.setHeader('X-RateLimit-Remaining', String(rate.remaining));
      res.setHeader('X-RateLimit-Reset', String(rate.resetEpochSec));
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSec));
        sendError(res, 429, 'RATE_LIMITED', 'Rate limit exceeded; retry later', requestId);
        return;
      }
    }

    await handler({ requestId, env });
  } catch (err) {
    if (err instanceof HttpRequestError) {
      sendError(res, err.status, err.code, err.message, requestId);
      return;
    }
    if (err instanceof ScenarioInputError) {
      const status = err.code === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
      const code: ApiErrorCode = err.code === 'PAYLOAD_TOO_LARGE' ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST';
      sendError(res, status, code, err.message, requestId);
      return;
    }
    sendError(res, 500, 'INTERNAL_ERROR', err, requestId);
  }
}
