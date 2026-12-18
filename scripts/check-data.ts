import { readFileSync } from 'node:fs';
import { parseScenarioStrict } from '../src/engine/schema';
import { solveScenario } from '../src/engine/updates';

const SAMPLE_FILES = [
  'default-scenario.json',
  'demo-case.json',
  'cascade-recovery.json',
] as const;

type SampleFileName = (typeof SAMPLE_FILES)[number];

function formatINR(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

function readSampleLiteral(file: SampleFileName): string {
  switch (file) {
    case 'default-scenario.json':
      return readFileSync('samples/default-scenario.json', 'utf8');
    case 'demo-case.json':
      return readFileSync('samples/demo-case.json', 'utf8');
    case 'cascade-recovery.json':
      return readFileSync('samples/cascade-recovery.json', 'utf8');
  }
}

let failed = false;

for (const file of SAMPLE_FILES) {
  try {
    const raw = JSON.parse(readSampleLiteral(file)) as unknown;
    const scenario = parseScenarioStrict(raw);
    const result = solveScenario(scenario);
    const step0 = result.snapshots.at(0);
    const fin = result.final;
    if (!step0) {
      failed = true;
      console.error(`${file}: FAILED — missing Step 0 snapshot`);
      continue;
    }
    const allValid = result.snapshots.every((s) => s.validation.valid);
    const s0Active = step0.assignments.filter((a) => a.status !== 'cancelled').length;
    const finActive = fin.assignments.filter((a) => a.status !== 'cancelled').length;
    const finCancelled = fin.assignments.length - finActive;
    console.log(
      `${file.padEnd(24)} | S0: ${s0Active}/${step0.assignments.length} spend=${formatINR(step0.totalSpend)} rem=${formatINR(step0.remainingFunds)} ${step0.validation.valid ? 'VALID' : 'INVALID'} ${step0.score.total}/100` +
      ` | Final(S${fin.step}): ${finActive} act/${finCancelled} cxl spend=${formatINR(fin.totalSpend)} rem=${formatINR(fin.remainingFunds)} ${allValid ? 'VALID' : 'INVALID'} ${fin.score.total}/100`,
    );
    if (!allValid) {
      failed = true;
      for (const snap of result.snapshots) {
        for (const v of snap.validation.violations) {
          console.error(`  [S${snap.step} ${v.code}] ${v.eventId ?? '-'} — ${v.message}`);
        }
      }
    }
  } catch (err) {
    failed = true;
    console.error(`${file}: FAILED — ${err instanceof Error ? err.message : String(err)}`);
  }
}

if (failed) {
  process.exit(1);
}
