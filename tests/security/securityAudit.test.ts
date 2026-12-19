import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { parseServerEnv, type ServerEnv } from '../../api/_lib/env.js';
import { SlidingWindowRateLimiter } from '../../api/_lib/rateLimit.js';
import { API_SECURITY_HEADERS } from '../../api/_lib/security.js';
import { createParseDisruptionHandler } from '../../api/ai/parse-disruption.js';
import { createHealthHandler } from '../../api/health.js';
import { createSolveHandler } from '../../api/solve.js';
import { assertSafeUploadPayload, escapeCsvCell, sanitizeText } from '../../src/engine/sanitize.js';

const THIS_FILE = 'tests/security/securityAudit.test.ts';
const TEST_CANARY_FILES = new Set([
  THIS_FILE,
  'tests/api/solveEndpoint.test.ts',
  'tests/api/aiFallback.test.ts',
  'docs/prompts/05-api-endpoints-and-dev-parity.md',
  'docs/prompts/08-optional-ai-crisis-layer.md',
  'docs/prompts/09-final-audit-and-docs.md',
  'docs/prompts/10-nim-first-and-csv-import.md',
  'docs/reports/05-report.md',
  'docs/reports/08-report.md',
  'docs/reports/09-report.md',
]);

let activeServer: Server | undefined;

function gitGrepLines(pattern: string, paths: readonly string[], extraFlags: readonly string[] = []): string[] {
  try {
    const out = execFileSync('git', ['grep', '-n', ...extraFlags, pattern, '--', ...paths], {
      encoding: 'utf8',
    });
    return out
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 1) return [];
    throw err;
  }
}

function baseEnv(overrides: Partial<ServerEnv> = {}): ServerEnv {
  return {
    nodeEnv: 'production',
    port: 3000,
    strictAuthLockdown: false,
    rateLimitMax: 60,
    rateLimitWindowMs: 60_000,
    rateLimitMaxEntries: 2_000,
    allowedOrigins: ['https://crisis.example.com'],
    apiBearerToken: undefined,
    geminiApiKey: undefined,
    nvidiaNimApiKey: undefined,
    supabaseUrl: undefined,
    supabaseServiceRoleKey: undefined,
    sessionSigningSecret: undefined,
    ...overrides,
  };
}

async function startAuditServer(
  env: ServerEnv,
  fetchImpl: typeof fetch,
  rateLimitMax = env.rateLimitMax,
): Promise<string> {
  const limiter = new SlidingWindowRateLimiter(rateLimitMax, env.rateLimitWindowMs);
  const health = createHealthHandler({ env, limiter });
  const solve = createSolveHandler({ env, limiter });
  const parse = createParseDisruptionHandler({ env, limiter, fetchImpl });

  const server = createServer((req, res) => {
    const pathname = (req.url ?? '').split('?').at(0) ?? '';
    if (pathname === '/api/health') void health(req, res);
    else if (pathname === '/api/solve') void solve(req, res);
    else if (pathname === '/api/ai/parse-disruption') void parse(req, res);
    else {
      res.statusCode = 404;
      res.end();
    }
  });
  activeServer = server;
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  return `http://127.0.0.1:${addr.port}`;
}

afterEach(async () => {
  if (!activeServer) return;
  const server = activeServer;
  activeServer = undefined;
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
});

describe('Automated Security & Quality Audit Suite', () => {
  it('1. keeps secrets server-only in .env.example and absent from src/ & index.html', () => {
    const envExample = readFileSync('.env.example', 'utf8');
    expect(envExample).toMatch(/^GEMINI_API_KEY=\s*$/m);
    expect(envExample).toMatch(/^NVIDIA_NIM_API_KEY=\s*$/m);
    expect(envExample).not.toMatch(/VITE_[A-Z0-9_]*(?:KEY|SECRET|TOKEN)/i);

    const leaked = gitGrepLines('GEMINI_API_KEY\\|NVIDIA_NIM_API_KEY\\|API_BEARER_TOKEN', [
      'src',
      'index.html',
    ]);
    expect(leaked).toEqual([]);
  });

  it('2. enforces .gitignore guards and zero real secrets across tracked files', () => {
    const gitignore = readFileSync('.gitignore', 'utf8');
    for (const required of ['node_modules/', 'dist/', 'coverage/', '.vercel/', '.env', '.env.*', '!.env.example']) {
      expect(gitignore).toContain(required);
    }

    const secretHits = gitGrepLines(
      'AIzaSy[0-9A-Za-z_-]{12,}|nvapi-[0-9A-Za-z_-]{12,}|ghp_[0-9A-Za-z]{20,}|BEGIN (RSA|EC|OPENSSH|PRIVATE) KEY',
      ['.'],
      ['-E'],
    ).filter((line) => {
      const file = line.split(':').at(0) ?? '';
      return file !== 'package-lock.json' && !TEST_CANARY_FILES.has(file);
    });
    expect(secretHits).toEqual([]);
  });

  it('3. enforces CSPRNG-only, zero unsafe DOM/eval, and <350 lines/file in src/ & api/', () => {
    const mathRandomHits = gitGrepLines('Math.random(', ['src', 'api', 'scripts', 'tests'], ['-F']).filter(
      (line) => {
        const file = line.split(':').at(0) ?? '';
        if (file === THIS_FILE) return false;
        return !line.includes('without Math.random()');
      },
    );
    expect(mathRandomHits).toEqual([]);

    const unsafeDomHits = gitGrepLines('dangerouslySetInnerHTML\\|eval(', ['src', 'api']);
    expect(unsafeDomHits).toEqual([]);

    const lineOutput = execFileSync('git', ['grep', '-c', '^', '--', 'src', 'api'], { encoding: 'utf8' });
    for (const row of lineOutput.split('\n')) {
      const trimmed = row.trim();
      if (!trimmed) continue;
      const lastColon = trimmed.lastIndexOf(':');
      const file = trimmed.slice(0, lastColon);
      const count = Number(trimmed.slice(lastColon + 1));
      if (!file.endsWith('.ts') && !file.endsWith('.tsx')) continue;
      expect(count, `${file} exceeds 350 lines (${count})`).toBeLessThan(350);
    }
  });

  it('4. mirrors all 11 API headers in vercel.json, referrer meta in index.html, and sourcemap: false', () => {
    const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as {
      headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };
    const apiRule = vercel.headers.find((h) => h.source === '/api/(.*)');
    expect(apiRule).toBeDefined();
    for (const [key, value] of API_SECURITY_HEADERS) {
      expect(apiRule?.headers.some((h) => h.key === key && h.value === value)).toBe(true);
    }

    expect(readFileSync('index.html', 'utf8')).toContain(
      '<meta name="referrer" content="strict-origin-when-cross-origin" />',
    );
    expect(readFileSync('vite.config.ts', 'utf8')).toContain('sourcemap: false');
  });

  it('5. validates server env strictly with Zod', () => {
    expect(() => parseServerEnv({ PORT: '99999' })).toThrow();
    expect(() => parseServerEnv({ STRICT_AUTH_LOCKDOWN: 'yes' })).toThrow();
    expect(() => parseServerEnv({ RATE_LIMIT_MAX: '0' })).toThrow();
    expect(() => parseServerEnv({ ALLOWED_ORIGINS: '*' })).toThrow();
    expect(() => parseServerEnv({ ALLOWED_ORIGINS: 'null' })).toThrow();
  });

  it('6. enforces input/output boundary sanitization, upload caps, and CSV neutralization', () => {
    const clean = sanitizeText('&lt;script&gt;alert(1)&lt;/script&gt;onerror=x javascript:bad');
    expect(clean).not.toMatch(/<script|onerror=|javascript:/i);

    expect(() => assertSafeUploadPayload('<svg onload="x"></svg>')).toThrow();
    expect(() => assertSafeUploadPayload('<!DOCTYPE html><html></html>')).toThrow();
    expect(() => assertSafeUploadPayload('x'.repeat(1_100_000))).toThrow();

    expect(escapeCsvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(escapeCsvCell('+cmd')).toBe("'+cmd");
    expect(escapeCsvCell('@evil')).toBe("'@evil");
    expect(escapeCsvCell('-1+1')).toBe("'-1+1");
    expect(escapeCsvCell(-118400)).toBe('-118400');
  });

  it('7. passes live HTTP hardening & canary secret non-leak checks across all endpoints', async () => {
    const canary = 'AIzaSyCanaryAudit99999';
    const bearerCanary = 'secret123';
    const rejectingFetch: typeof fetch = async () => {
      throw new Error(`Upstream failed ${canary} Bearer ${bearerCanary} at upstream.js:42`);
    };

    const base = await startAuditServer(baseEnv({ geminiApiKey: canary }), rejectingFetch, 3);
    const health = await fetch(`${base}/api/health`);
    expect(health.status).toBe(200);
    expect(health.headers.get('x-powered-by')).toBeNull();
    for (const [k, v] of API_SECURITY_HEADERS) {
      expect(health.headers.get(k.toLowerCase())).toBe(v);
    }

    const evilCors = await fetch(`${base}/api/solve`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example' },
    });
    expect(evilCors.status).toBe(403);
    expect(evilCors.headers.get('vary')).toBe('Origin');
    expect(evilCors.headers.get('access-control-allow-origin')).toBeNull();

    const badMethod = await fetch(`${base}/api/solve`, { method: 'DELETE' });
    expect(badMethod.status).toBe(405);
    expect(badMethod.headers.get('allow')).toBe('GET, POST');

    const badJson = await fetch(`${base}/api/solve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad',
    });
    expect(badJson.status).toBe(400);
    expect(badJson.headers.get('x-request-id')).toBeTruthy();
    expect(await badJson.text()).not.toMatch(/at\s+\S+\s*\(/);

    const parseRes = await fetch(`${base}/api/ai/parse-disruption`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'Close V04 at D2S1',
        context: { slotIds: ['D2S1'], venueIds: ['V04'], venueNames: [], eventIds: [], speakerIds: [], volunteerIds: [] },
      }),
    });
    const parseText = await parseRes.text();
    expect(parseRes.status).toBe(200);
    expect(parseText).not.toContain(canary);
    expect(parseText).not.toContain(bearerCanary);
    expect(parseText).not.toContain('upstream.js');

    const limited = await fetch(`${base}/api/health`);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();

    await new Promise<void>((resolve, reject) => activeServer!.close((err) => (err ? reject(err) : resolve())));
    activeServer = undefined;

    const lockedBase = await startAuditServer(
      baseEnv({ strictAuthLockdown: true, apiBearerToken: 'valid-audit-token-99' }),
      rejectingFetch,
    );
    const unauth = await fetch(`${lockedBase}/api/solve`);
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get('www-authenticate')).toBe('Bearer');
  });
});
