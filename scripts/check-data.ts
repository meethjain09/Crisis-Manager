import { readFileSync } from 'node:fs';
import { buildInitialPlan } from '../src/engine/planner';
import { parseScenarioStrict } from '../src/engine/schema';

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
    const { snapshot } = buildInitialPlan(scenario);
    const status = snapshot.validation.valid ? 'VALID' : 'INVALID';
    console.log(
      `${file.padEnd(24)} | events=${String(scenario.events.length).padStart(2)} | venues=${String(scenario.venues.length).padStart(2)} | vols=${String(scenario.volunteers.length).padStart(2)} | spend=${formatINR(snapshot.totalSpend).padStart(10)} | rem=${formatINR(snapshot.remainingFunds).padStart(10)} | ${status} | score=${snapshot.score.total}/100`,
    );
    if (!snapshot.validation.valid) {
      failed = true;
      for (const v of snapshot.validation.violations) {
        console.error(`  [${v.code}] ${v.eventId ?? '-'} — ${v.message}`);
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
