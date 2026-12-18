import { mkdirSync, writeFileSync } from 'node:fs';
import { parseScenarioStrict } from '../src/engine/schema';
import type { Scenario } from '../src/engine/types';
import { defaultScenarioData } from './samples/defaultScenarioData';
import {
  cascadeRecoveryScenarioData,
  demoCaseScenarioData,
} from './samples/demoAndCascadeData';

type SampleFileName = 'default-scenario.json' | 'demo-case.json' | 'cascade-recovery.json';

function writeSampleLiteral(file: SampleFileName, content: string): void {
  switch (file) {
    case 'default-scenario.json':
      writeFileSync('samples/default-scenario.json', content, 'utf8');
      return;
    case 'demo-case.json':
      writeFileSync('samples/demo-case.json', content, 'utf8');
      return;
    case 'cascade-recovery.json':
      writeFileSync('samples/cascade-recovery.json', content, 'utf8');
      return;
  }
}

const OUTPUTS: readonly { file: SampleFileName; data: Scenario }[] = [
  { file: 'default-scenario.json', data: defaultScenarioData },
  { file: 'demo-case.json', data: demoCaseScenarioData },
  { file: 'cascade-recovery.json', data: cascadeRecoveryScenarioData },
];

mkdirSync('samples', { recursive: true });

for (const { file, data } of OUTPUTS) {
  const parsed = parseScenarioStrict(data);
  writeSampleLiteral(file, `${JSON.stringify(parsed, null, 2)}\n`);
  console.log(
    `Wrote ${file} (${parsed.events.length} events, ${parsed.venues.length} venues, ${parsed.volunteers.length} volunteers, ${parsed.updates.length} updates)`,
  );
}
