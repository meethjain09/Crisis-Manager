import console from 'node:console';
import { performance } from 'node:perf_hooks';
/* global fetch */
import http from 'node:http';
import fs from 'node:fs';
import { isDeepStrictEqual as same } from 'node:util';
import { createSolveHandler } from '../../api/solve.ts';
const dir = 'node_modules/.cache/phase8/panels/';
const records = new Map(JSON.parse(fs.readFileSync(dir + 'records.json')));
const read = (key) => records.get(key);
const runs = [];
for (const panel of ['R1-Q', 'R1-L', 'R2-Q', 'R2-L']) {
  const server = http.createServer(createSolveHandler());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    for (const item of JSON.parse(fs.readFileSync(dir + 'cases.json')).filter((c) => c.name.startsWith(panel))) {
      const t = performance.now();
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/solve', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(item),
      });
      const data = await response.json();
      const ms = performance.now() - t;
      const match =
        data.result?.snapshots.length === (item.updates ?? item.disruptions).length + 1 &&
        data.result.snapshots.every((snap, i) => same(snap, read(item.name + '-' + i).snap));
      runs.push({ id: item.name, status: response.status, match, ms });
    }
  } finally {
    server.close();
  }
}
console.log(runs.length, runs.filter((x) => !x.match).slice(0, 3), Math.max(...runs.map((x) => x.ms)));
fs.writeFileSync(dir + 'api.json', JSON.stringify(runs, null, 2));
if (runs.length !== 140 || runs.some((x) => !x.match)) throw Error('API output mismatch');
