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

export function createMinimalCustomScenario(): Scenario {
  const slotIds = ['S1', 'S2', 'S3', 'S4'];
  return {
    name: 'Custom Festival',
    currency: 'INR',
    totalAttendees: 1000,
    budget: 250000,
    slots: [
      { id: 'S1', index: 0, day: 1, start: '09:00', end: '11:00', label: 'Day 1 Morning' },
      { id: 'S2', index: 1, day: 1, start: '11:30', end: '13:30', label: 'Day 1 Midday' },
      { id: 'S3', index: 2, day: 2, start: '09:00', end: '11:00', label: 'Day 2 Morning' },
      { id: 'S4', index: 3, day: 2, start: '11:30', end: '13:30', label: 'Day 2 Midday' },
    ],
    venues: [
      { id: 'V1', name: 'Main Auditorium', capacity: 300, costPerSlot: 12000, closedSlotIds: [] },
      { id: 'V2', name: 'Seminar Hall', capacity: 160, costPerSlot: 6000, closedSlotIds: [] },
      { id: 'V3', name: 'Studio Room', capacity: 80, costPerSlot: 3000, closedSlotIds: [] },
    ],
    events: [
      { id: 'E1', name: 'Opening Keynote', category: 'keynote', priority: 10, expectedAttendance: 250, durationSlots: 1, minVolunteers: 4, baseCost: 30000, scheduledSlotId: 'S1', scheduledVenueId: 'V1' },
      { id: 'E2', name: 'Hands-on Workshop', category: 'workshop', priority: 8, expectedAttendance: 120, durationSlots: 1, minVolunteers: 3, baseCost: 15000, scheduledSlotId: 'S2', scheduledVenueId: 'V2' },
      { id: 'E3', name: 'Design Sprint', category: 'competition', priority: 7, expectedAttendance: 60, durationSlots: 1, minVolunteers: 2, baseCost: 10000, scheduledSlotId: 'S3', scheduledVenueId: 'V3' },
    ],
    volunteers: Array.from({ length: 10 }, (_, idx) => {
      const num = String(idx + 1).padStart(2, '0');
      return { id: `VOL${num}`, name: `Volunteer ${num}`, availableSlotIds: [...slotIds] };
    }),
    operatingCosts: { volunteerCostPerSlot: 200, fixedOverhead: 15000 },
    updates: [],
  };
}
