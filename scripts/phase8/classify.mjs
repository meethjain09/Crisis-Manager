import console from 'node:console';
import { generateScenario } from '../../tests/engine/fuzzScenario.ts';
import fs from 'node:fs';
import { solveScenario } from '../../src/engine/index.ts';
import { check } from '../../tests/audit/check.ts';
const dir = 'node_modules/.cache/phase8/';
fs.mkdirSync(dir, { recursive: true });
const flags = [];
let total = 0;
const counts = new Map();
for (let i = 1; i <= 1000; i++) {
  const s = generateScenario(1000 + i * 7919),
    res = solveScenario(s);
  total += res.snapshots.length;
  const errors = check(s, res.snapshots);
  if (res.snapshots.some((t) => t.validation.valid === t.remainingFunds < 0))
    throw Error('Unexpected validation status on case ' + i);
  for (const snap of res.snapshots.filter((t) => t.remainingFunds < 0)) {
    const deficit =
      snap.fixedOverhead +
      snap.assignments.filter((a) => a.locked || a.status === 'cancelled').reduce((n, a) => n + a.cost.total, 0) -
      snap.budget;
    if (
      deficit <= 0 ||
      deficit !== snap.search.deficit ||
      deficit !== -snap.remainingFunds ||
      snap.search.outcome !== 'deficit'
    )
      throw Error('mismatch ' + i);
  }
  for (const t of res.snapshots)
    if (!t.validation.valid)
      errors.push(t.step + ':validation:' + t.validation.violations.map((a) => a.code).join('/'));
  if (!errors.length) continue;
  flags.push({ i, errors });
  for (const error of errors) {
    const kind = error.split(':')[1];
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
}
console.log({ total, counts, flagged: flags.length }, flags.slice(0, 3));
fs.writeFileSync(dir + 'fuzz.json', JSON.stringify(flags, null, 2));
if (flags.some((f) => f.errors.some((e) => !/^\d+:(over budget|validation:OVER_BUDGET)$/.test(e))))
  throw Error('Unexpected replay issue');
