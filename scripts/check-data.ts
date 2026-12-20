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
    if (result.snapshots.length !== scenario.updates.length + 1) {
      throw new Error('Expected a baseline and one snapshot per update');
    }
    for (const snap of result.snapshots) {
      const spend = snap.assignments.reduce((sum, a) => sum + a.cost.total, snap.fixedOverhead);
      if (spend !== snap.totalSpend || snap.incurredSpend + snap.bookedSpend !== spend ||
          snap.budget - spend !== snap.remainingFunds) {
        throw new Error(`Unreconciled charges at step ${snap.step}`);
      }
      const done = snap.assignments.filter(a => a.status === 'completed').length;
      const retained = snap.assignments.filter(a => a.status !== 'cancelled').length;
      console.log(`  ${snap.updateId ?? 'Baseline'} · ${done} completed · ${retained} retained · ${formatINR(spend)} spent · ${formatINR(snap.remainingFunds)} left`);
    }
    const s0Active = step0.assignments.filter((a) => a.status !== 'cancelled').length;
    const finCompleted = fin.assignments.filter((a) => a.status === 'completed').length;
    const finScheduled = fin.assignments.filter((a) => a.status === 'scheduled' || a.status === 'in_progress').length;
    const finCancelled = fin.assignments.filter((a) => a.status === 'cancelled').length;
    console.log(
      `${file.padEnd(24)} | S0: ${s0Active}/${step0.assignments.length} spend=${formatINR(step0.totalSpend)} rem=${formatINR(step0.remainingFunds)} ${step0.validation.valid ? 'VALID' : 'INVALID'}` +
      ` | Final(S${fin.step}): ${finCompleted} done/${finScheduled} sched/${finCancelled} cxl spend=${formatINR(fin.totalSpend)} rem=${formatINR(fin.remainingFunds)} ${allValid ? 'VALID' : 'INVALID'}`,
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
