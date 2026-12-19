import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { ServerEnv } from '../../api/_lib/env.js';
import { createSolveHandler } from '../../api/solve.js';
import { generateSampleScenarioCsvTemplate } from '../../src/engine/csvImport.js';
import { normalizeScenarioInput } from '../../src/engine/normalize.js';
import { ScenarioInputError } from '../../src/engine/sanitize.js';
import type { SolveResult } from '../../src/engine/types.js';
import { solveScenario } from '../../src/engine/updates.js';

let activeServer: Server | undefined;

afterEach(async () => {
  if (!activeServer) return;
  const server = activeServer;
  activeServer = undefined;
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
});

function testEnv(): ServerEnv {
  return {
    nodeEnv: 'production',
    port: 3000,
    strictAuthLockdown: false,
    rateLimitMax: 60,
    rateLimitWindowMs: 60_000,
    rateLimitMaxEntries: 2_000,
    allowedOrigins: [],
    apiBearerToken: undefined,
    geminiApiKey: undefined,
    nvidiaNimApiKey: undefined,
    supabaseUrl: undefined,
    supabaseServiceRoleKey: undefined,
    sessionSigningSecret: undefined,
  };
}

describe('CSV scenario importer (Format A, Format B, security bounds & /api/solve)', () => {
  it('1. parses generateSampleScenarioCsvTemplate() and solves cleanly with valid === true', () => {
    const csv = generateSampleScenarioCsvTemplate();
    const { scenario } = normalizeScenarioInput(csv);
    const result = solveScenario(scenario);
    expect(result.final.validation.valid).toBe(true);
    const ws = result.final.assignments.find((a) => a.eventId === 'WS200');
    expect(ws?.venueId).toBe('V_220');
  });

  it('2. parses Format B flat events timetable CSV with synthesized defaults/warnings', () => {
    const flatCsv = [
      'id,name,priority,attendance,min_staff,base_cost,slot,venue,venue_capacity',
      'E1,Keynote,10,200,3,15000,S1,HALL_A,250',
      'E2,Workshop,8,100,2,8000,S2,ROOM_B,120',
    ].join('\n');

    const { scenario, warnings } = normalizeScenarioInput(flatCsv);
    expect(warnings.length).toBeGreaterThanOrEqual(2);
    expect(scenario.events).toHaveLength(2);
    expect(scenario.venues).toHaveLength(2);
    const result = solveScenario(scenario);
    expect(result.final.validation.valid).toBe(true);
  });

  it('3. strips XSS in CSV, rejects disguised <svg>, and rejects > 2000 rows', () => {
    const xssCsv = [
      'id,name,priority,attendance,min_staff,base_cost,slot,venue,venue_capacity',
      'E1,AI <script>alert(1)</script> Lab,9,100,2,5000,S1,V1,150',
    ].join('\n');
    const { scenario } = normalizeScenarioInput(xssCsv);
    expect(scenario.events.at(0)?.name).not.toContain('<script>');
    expect(scenario.events.at(0)?.name).not.toContain('alert(1)');

    const expectCode = (input: string, code: string) => {
      try {
        normalizeScenarioInput(input);
        throw new Error(`Expected ScenarioInputError(${code})`);
      } catch (err) {
        expect(err).toBeInstanceOf(ScenarioInputError);
        expect((err as ScenarioInputError).code).toBe(code);
      }
    };

    expectCode('<svg onload="alert(1)"></svg>', 'DISGUISED_MARKUP');

    const header = 'id,name,priority,attendance,min_staff,base_cost,slot,venue,venue_capacity';
    const manyRows = [
      header,
      ...Array.from({ length: 2_005 }, (_, i) => `E${i},Ev ${i},5,50,1,1000,S1,V1,100`),
    ].join('\n');
    expectCode(manyRows, 'PAYLOAD_TOO_LARGE');
  });

  it('4. POST /api/solve accepts { csv } and returns HTTP 200 valid SolveResult', async () => {
    const handler = createSolveHandler({ env: testEnv() });
    const server = createServer((req, res) => {
      void handler(req, res);
    });
    activeServer = server;
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as AddressInfo;

    const res = await fetch(`http://127.0.0.1:${addr.port}/api/solve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csv: generateSampleScenarioCsvTemplate() }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; result: SolveResult };
    expect(body.ok).toBe(true);
    expect(body.result.final.validation.valid).toBe(true);
  });
});
