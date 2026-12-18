import cascadeRaw from '../../samples/cascade-recovery.json';
import defaultRaw from '../../samples/default-scenario.json';
import demoRaw from '../../samples/demo-case.json';
import { parseScenarioStrict, type Scenario } from '../engine';

export type PresetId = 'default' | 'demo' | 'cascade';

export interface ScenarioPreset {
  id: PresetId;
  label: string;
  shortTag: string;
  scenario: Scenario;
}

export const SCENARIO_PRESETS: readonly ScenarioPreset[] = [
  {
    id: 'default',
    label: 'Techfest 2026 — 30 Events (₹5L)',
    shortTag: '30 Events · 5,000 Attendees',
    scenario: parseScenarioStrict(defaultRaw),
  },
  {
    id: 'demo',
    label: 'Official Demo Case — 200-Seat Workshop (₹5L → ₹3.5L)',
    shortTag: 'Budget -30% · 120 vs 220',
    scenario: parseScenarioStrict(demoRaw),
  },
  {
    id: 'cascade',
    label: 'Cascade Recovery — 1-Hop Swap & Reinstatement',
    shortTag: 'Swap + Grant Recovery',
    scenario: parseScenarioStrict(cascadeRaw),
  },
];
