import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseScenarioStrict } from '../src/engine/schema';
import { defaultScenarioData } from './samples/defaultScenarioData';
import {
  cascadeRecoveryScenarioData,
  demoCaseScenarioData,
} from './samples/demoAndCascadeData';

const SAMPLES_DIR = resolve(process.cwd(), 'samples');

const OUTPUTS = [
  { file: 'default-scenario.json', data: defaultScenarioData },
  { file: 'demo-case.json', data: demoCaseScenarioData },
  { file: 'cascade-recovery.json', data: cascadeRecoveryScenarioData },
] as const;

mkdirSync(SAMPLES_DIR, { recursive: true });

for (const { file, data } of OUTPUTS) {
  const parsed = parseScenarioStrict(data);
  const outPath = resolve(SAMPLES_DIR, file);
  writeFileSync(outPath, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
  console.log(`Wrote ${file} (${parsed.events.length} events, ${parsed.venues.length} venues, ${parsed.volunteers.length} volunteers, ${parsed.updates.length} updates)`);
}
