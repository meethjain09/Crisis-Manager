import type { IncomingMessage } from 'node:http';

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetEpochSec: number;
  retryAfterSec: number;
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

export function normalizeClientIp(req: IncomingMessage): string {
  const vercelIp = readSingleHeader(req, 'x-vercel-forwarded-for')?.trim();
  const realIp = readSingleHeader(req, 'x-real-ip')?.trim();
  const forwardedFirst = readSingleHeader(req, 'x-forwarded-for')?.split(',').at(0)?.trim();
  const socketIp = req.socket?.remoteAddress?.trim();

  const chosen = vercelIp || realIp || forwardedFirst || socketIp || 'unknown';
  return chosen.toLowerCase().startsWith('::ffff:') ? chosen.slice(7) : chosen;
}

export class SlidingWindowRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly maxEntries: number;
  private readonly buckets = new Map<string, number[]>();
  private lastSweepAt = 0;

  constructor(maxRequests: number, windowMs: number, maxEntries = 2000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.maxEntries = maxEntries;
  }

  private sweep(now: number): void {
    const cutoff = now - this.windowMs;
    for (const [ip, hits] of this.buckets.entries()) {
      const active = hits.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        this.buckets.delete(ip);
      } else {
        this.buckets.set(ip, active);
      }
    }
    this.lastSweepAt = now;
  }

  public check(ip: string, now = Date.now()): RateLimitResult {
    if (now - this.lastSweepAt >= this.windowMs) {
      this.sweep(now);
    }

    const cutoff = now - this.windowMs;
    const existing = this.buckets.get(ip) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    // Refresh insertion order for bounded LRU eviction.
    if (this.buckets.has(ip)) {
      this.buckets.delete(ip);
    } else if (this.buckets.size >= this.maxEntries) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey !== undefined) {
        this.buckets.delete(oldestKey);
      }
    }

    if (active.length >= this.maxRequests) {
      this.buckets.set(ip, active);
      const oldestTs = active.at(0) ?? now;
      const resetMs = oldestTs + this.windowMs;
      return {
        allowed: false,
        limit: this.maxRequests,
        remaining: 0,
        resetEpochSec: Math.ceil(resetMs / 1000),
        retryAfterSec: Math.max(1, Math.ceil((resetMs - now) / 1000)),
      };
    }

    active.push(now);
    this.buckets.set(ip, active);
    const oldestTs = active.at(0) ?? now;
    return {
      allowed: true,
      limit: this.maxRequests,
      remaining: Math.max(0, this.maxRequests - active.length),
      resetEpochSec: Math.ceil((oldestTs + this.windowMs) / 1000),
      retryAfterSec: 0,
    };
  }
}
