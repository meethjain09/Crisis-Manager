import { createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { z } from 'zod';

export const DEMO_USER_ID = 'demo-workspace';
const SESSION_TTL_SEC = 7 * 24 * 60 * 60;
const MIN_SECRET_LENGTH = 16;
const MAX_TOKEN_LENGTH = 4096;

export interface SessionTokenPayload {
  userId: string;
  email: string;
  name: string;
  isDemo: false;
  iat: number;
  exp: number;
}

const SessionTokenPayloadSchema: z.ZodType<SessionTokenPayload> = z.object({
  userId: z.string().trim().min(1).max(64),
  email: z.string().trim().email().max(160),
  name: z.string().trim().min(1).max(80),
  isDemo: z.literal(false),
  iat: z.number().int().min(0),
  exp: z.number().int().min(0),
});

function computeSignature(encodedPayload: string, secret: string): string {
  return createHmac('sha256', secret).update(encodedPayload, 'utf8').digest('base64url');
}

function readSingleHeader(req: IncomingMessage, name: string): string | undefined {
  const value = Reflect.get(req.headers, name);
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    const first = value.at(0);
    return typeof first === 'string' ? first : undefined;
  }
  return undefined;
}

export function signSessionToken(
  user: { userId: string; email: string; name: string },
  secret: string,
  nowMs = Date.now(),
): string {
  if (user.userId === DEMO_USER_ID) {
    throw new Error('Demo workspace cannot issue a cloud session token');
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`Session signing secret must be at least ${MIN_SECRET_LENGTH} characters`);
  }
  const iat = Math.floor(nowMs / 1000);
  const payload: SessionTokenPayload = {
    userId: user.userId,
    email: user.email,
    name: user.name,
    isDemo: false,
    iat,
    exp: iat + SESSION_TTL_SEC,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = computeSignature(encoded, secret);
  return `${encoded}.${signature}`;
}

export function isDemoTokenHint(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const encoded = parts.at(0) ?? '';
  if (!encoded) return false;
  try {
    const raw = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as unknown;
    if (typeof raw !== 'object' || raw === null) return false;
    return Reflect.get(raw, 'userId') === DEMO_USER_ID || Reflect.get(raw, 'isDemo') === true;
  } catch {
    return false;
  }
}

export function verifySessionToken(
  token: string,
  secret: string,
  nowMs = Date.now(),
): SessionTokenPayload | null {
  if (secret.length < MIN_SECRET_LENGTH || token.length > MAX_TOKEN_LENGTH) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const encoded = parts.at(0) ?? '';
  const providedSig = parts.at(1) ?? '';
  if (!encoded || !providedSig) return null;

  const expectedSig = computeSignature(encoded, secret);
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.byteLength !== expectedBuf.byteLength || !timingSafeEqual(providedBuf, expectedBuf)) {
    return null;
  }

  let rawPayload: unknown;
  try {
    rawPayload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as unknown;
  } catch {
    return null;
  }
  const parsed = SessionTokenPayloadSchema.safeParse(rawPayload);
  if (!parsed.success) return null;
  if (parsed.data.userId === DEMO_USER_ID) return null;
  if (parsed.data.exp <= Math.floor(nowMs / 1000)) return null;
  return parsed.data;
}

export function extractSessionToken(req: IncomingMessage): string | null {
  const headerToken = readSingleHeader(req, 'x-session-token')?.trim();
  if (headerToken && headerToken.length > 0 && headerToken.length <= MAX_TOKEN_LENGTH) {
    return headerToken;
  }
  const authHeader = readSingleHeader(req, 'authorization')?.trim();
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer.length > 0 && bearer.length <= MAX_TOKEN_LENGTH) return bearer;
  }
  return null;
}
