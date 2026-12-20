import console from 'node:console';
import { performance } from 'node:perf_hooks';
/* global fetch */
/* global structuredClone */
import fs from 'node:fs';
import http from 'node:http';
import { isDeepStrictEqual as same } from 'node:util';
import { solveScenario, normalizeScenarioInput } from '../../src/engine/index.ts';
import { createSolveHandler } from '../../api/solve.ts';
const dir = 'node_modules/.cache/phase8';
fs.mkdirSync(dir, { recursive: true });
const base = JSON.parse(fs.readFileSync('samples/default-scenario.json'));
const summary = (a) => {
  const b = a.slice().sort((x, y) => x - y);
  return [a.length, ...[0.5, 0.95, 1].map((p) => +b[Math.ceil(p * b.length) - 1].toFixed(2))];
};
const stats = [];
for (const [factor, n, type] of [
  [1, 100, 'standard'],
  [2, 50, 'standard'],
  [4, 30, 'standard'],
  [8, 10, 'standard'],
  [1, 30, 'history'],
  [1, 30, 'dense'],
  [2, 15, 'dense'],
  [4, 10, 'dense'],
]) {
  const s = structuredClone(base);
  for (let i = 1; i < factor; i++)
    for (const e of base.events)
      s.events.push({
        ...e,
        id: e.id + 'X' + i,
        speakerId: e.speakerId ? e.speakerId + 'X' + i : undefined,
        scheduledSlotId: undefined,
        scheduledVenueId: undefined,
      });
  s.budget *= factor;
  if (type === 'dense') {
    for (const v of s.volunteers) v.availableSlotIds = s.slots.map((t) => t.id);
    s.updates = [
      { ...s.updates[1], atSlotId: null },
      { ...s.updates[2], percent: 45, atSlotId: null },
    ];
  }
  if (type === 'history')
    s.updates = Array.from({ length: 30 }, (_, i) => ({
      id: 'UD' + i,
      type: 'BUDGET_CHANGE',
      atSlotId: null,
      delta: i % 2 ? -1000 : 1000,
    }));
  const warm = solveScenario(s),
    runs = [];
  let unequal = 0;
  for (let i = 0; i < n; i++) {
    const start = performance.now();
    const got = solveScenario(s);
    runs.push(performance.now() - start);
    if (!same(got, warm)) unequal++;
  }
  const entry = {
    type,
    size: s.events.length,
    summary: summary(runs),
    unequal,
    valid: warm.snapshots.every((a) => a.validation.valid),
    kept: warm.final.assignments.filter((a) => a.status !== 'cancelled').length,
  };
  console.log(entry);
  stats.push({ ...entry, runs });
}
const server = http.createServer(createSolveHandler());
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
try {
  const url = 'http://127.0.0.1:' + server.address().port + '/api/solve';
  const want = solveScenario(normalizeScenarioInput(base).scenario);
  async function post() {
    const t = performance.now();
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(base),
    });
    const a = await resp.json();
    return {
      code: resp.status,
      ms: performance.now() - t,
      equal: same(a.result, JSON.parse(JSON.stringify(want))),
    };
  }
  const requests = [];
  for (let i = 0; i < 100; i++) requests.push(await post());
  const api = {
    firstFailure: requests.findIndex((a) => !a.equal) + 1,
    ok: requests.filter((a) => a.equal).length,
    codes: [...new Set(requests.map((a) => a.code))],
    timing: summary(requests.filter((a) => a.equal).map((a) => a.ms)),
  };
  console.log('sequential defaults', api);
  stats.push({ api, requests });
} finally {
  server.close();
}
const server2 = http.createServer(createSolveHandler());
await new Promise((resolve) => server2.listen(0, '127.0.0.1', resolve));
try {
  const tasks = [
    fs.readFileSync('samples/default-scenario.json', 'utf8'),
    fs.readFileSync('samples/demo-case.json', 'utf8'),
    fs.readFileSync('samples/cascade-recovery.json', 'utf8'),
  ].map((body) => {
    return { body, want: JSON.parse(JSON.stringify(solveScenario(normalizeScenarioInput(body).scenario))) };
  });
  const answers = await Promise.all(
    Array.from({ length: 16 }, async (_, i) => {
      const { body, want } = tasks[i % 3],
        t = performance.now();
      const r = await fetch('http://127.0.0.1:' + server2.address().port + '/api/solve', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      });
      const a = await r.json();
      return { ok: r.ok && same(a.result, want), ms: performance.now() - t };
    }),
  );
  const batch = { matches: answers.filter((a) => a.ok).length, timing: summary(answers.map((a) => a.ms)) };
  stats.push({ batch, answers });
  console.log(batch);
} finally {
  server2.close();
}
fs.writeFileSync(dir + '/stress.json', JSON.stringify(stats, null, 2));
