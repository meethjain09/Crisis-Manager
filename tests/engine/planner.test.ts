import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildInitialPlan } from '../../src/engine/planner';
import { parseScenarioStrict } from '../../src/engine/schema';
import type { Scenario } from '../../src/engine/types';

function loadSample(file: 'default-scenario.json' | 'demo-case.json' | 'cascade-recovery.json'): Scenario {
  switch (file) {
    case 'default-scenario.json':
      return parseScenarioStrict(JSON.parse(readFileSync('samples/default-scenario.json', 'utf8')) as unknown);
    case 'demo-case.json':
      return parseScenarioStrict(JSON.parse(readFileSync('samples/demo-case.json', 'utf8')) as unknown);
    case 'cascade-recovery.json':
      return parseScenarioStrict(JSON.parse(readFileSync('samples/cascade-recovery.json', 'utf8')) as unknown);
  }
}

describe('buildInitialPlan', () => {
  it('produces valid Step-0 plans preserving 100% of baseline placements on all 3 samples', () => {
    for (const file of ['default-scenario.json', 'demo-case.json', 'cascade-recovery.json'] as const) {
      const scenario = loadSample(file);
      const tiedScenario = { ...scenario, venues: scenario.venues.map((venue) => ({ ...venue, costPerSlot: 0 })) };
      const { snapshot } = buildInitialPlan(tiedScenario);
      expect(snapshot.validation.valid).toBe(true);
      expect(snapshot.assignments.filter((a) => a.status === 'cancelled')).toHaveLength(0);
      for (const ev of scenario.events) {
        const assignment = snapshot.assignments.find((a) => a.eventId === ev.id);
        expect(assignment?.slotId).toBe(ev.scheduledSlotId);
        expect(assignment?.venueId).toBe(ev.scheduledVenueId);
      }
    }
  });

  it('uses a cheaper feasible room on the real optimization path', () => {
    const scenario: Scenario = {
      name: 'Cheaper room optimization', currency: 'INR', budget: 100000,
      slots: [{ id: 'S1', index: 0, day: 1, start: '09:00', end: '10:00' }],
      venues: [
        { id: 'EXP', name: 'Expensive Hall', capacity: 200, costPerSlot: 9000, closedSlotIds: [] },
        { id: 'CHEAP', name: 'Affordable Hall', capacity: 200, costPerSlot: 2000, closedSlotIds: [] },
      ],
      events: [{ id: 'E', name: 'Talk', category: 'talk', priority: 8, expectedAttendance: 100, durationSlots: 1, minVolunteers: 0, baseCost: 1000, scheduledSlotId: 'S1', scheduledVenueId: 'EXP' }],
      volunteers: [], operatingCosts: { volunteerCostPerSlot: 0, fixedOverhead: 0 }, updates: [],
    };
    const { snapshot } = buildInitialPlan(scenario);
    expect(snapshot.validation.valid).toBe(true);
    expect(snapshot.assignments.find((a) => a.eventId === 'E')?.venueId).toBe('CHEAP');
  });

  it('places unscheduled events into tightest-fitting rooms in priority order', () => {
    const scenario: Scenario = {
      name: 'Unscheduled Test',
      currency: 'INR',
      budget: 200000,
      slots: [
        { id: 'S1', index: 0, day: 1, start: '09:00', end: '11:00' },
        { id: 'S2', index: 1, day: 1, start: '11:00', end: '13:00' },
      ],
      venues: [
        { id: 'V_BIG', name: 'Big Hall', capacity: 500, costPerSlot: 20000, closedSlotIds: [] },
        { id: 'V_FIT', name: 'Room 220', capacity: 220, costPerSlot: 8000, closedSlotIds: [] },
        { id: 'V_SM', name: 'Room 120', capacity: 120, costPerSlot: 4000, closedSlotIds: [] },
      ],
      events: [
        { id: 'E1', name: 'Keynote', category: 'keynote', priority: 10, expectedAttendance: 200, durationSlots: 1, minVolunteers: 2, baseCost: 10000 },
        { id: 'E2', name: 'Talk', category: 'talk', priority: 7, expectedAttendance: 100, durationSlots: 1, minVolunteers: 1, baseCost: 5000 },
      ],
      volunteers: [
        { id: 'VOL1', name: 'A', availableSlotIds: ['S1', 'S2'] },
        { id: 'VOL2', name: 'B', availableSlotIds: ['S1', 'S2'] },
        { id: 'VOL3', name: 'C', availableSlotIds: ['S1', 'S2'] },
      ],
      operatingCosts: { volunteerCostPerSlot: 500, fixedOverhead: 5000 },
      updates: [],
    };
    const { snapshot } = buildInitialPlan(scenario);
    expect(snapshot.validation.valid).toBe(true);
    expect(snapshot.assignments.find((a) => a.eventId === 'E1')?.venueId).toBe('V_FIT');
    expect(snapshot.assignments.find((a) => a.eventId === 'E2')?.venueId).toBe('V_SM');
  });

  it('repairs double-booked and under-capacity baseline timetables cleanly', () => {
    const scenario: Scenario = {
      name: 'Broken Baseline',
      currency: 'INR',
      budget: 200000,
      slots: [
        { id: 'S1', index: 0, day: 1, start: '09:00', end: '11:00' },
        { id: 'S2', index: 1, day: 1, start: '11:00', end: '13:00' },
      ],
      venues: [
        { id: 'V220', name: 'Hall 220', capacity: 220, costPerSlot: 8000, closedSlotIds: [] },
        { id: 'V120', name: 'Room 120', capacity: 120, costPerSlot: 4000, closedSlotIds: [] },
      ],
      events: [
        { id: 'E1', name: 'WS200', category: 'workshop', priority: 9, expectedAttendance: 200, durationSlots: 1, minVolunteers: 2, baseCost: 10000, scheduledSlotId: 'S1', scheduledVenueId: 'V120' },
        { id: 'E2', name: 'TalkA', category: 'talk', priority: 8, expectedAttendance: 100, durationSlots: 1, minVolunteers: 1, baseCost: 5000, scheduledSlotId: 'S1', scheduledVenueId: 'V220' },
        { id: 'E3', name: 'TalkB', category: 'talk', priority: 6, expectedAttendance: 90, durationSlots: 1, minVolunteers: 1, baseCost: 5000, scheduledSlotId: 'S1', scheduledVenueId: 'V220' },
      ],
      volunteers: [
        { id: 'VOL1', name: 'A', availableSlotIds: ['S1', 'S2'] },
        { id: 'VOL2', name: 'B', availableSlotIds: ['S1', 'S2'] },
        { id: 'VOL3', name: 'C', availableSlotIds: ['S1', 'S2'] },
        { id: 'VOL4', name: 'D', availableSlotIds: ['S1', 'S2'] },
      ],
      operatingCosts: { volunteerCostPerSlot: 500, fixedOverhead: 5000 },
      updates: [],
    };
    const { snapshot } = buildInitialPlan(scenario);
    expect(snapshot.validation.valid).toBe(true);
    expect(snapshot.assignments.find((a) => a.eventId === 'E1')?.venueId).toBe('V220');
    expect(snapshot.changeLog.some((c) => c.reasonCode === 'TIMETABLE_INFEASIBLE')).toBe(true);
  });

  it('downsizes rooms for budget before pruning low-priority events', () => {
    const scenario: Scenario = {
      name: 'Budget Repair Test',
      currency: 'INR',
      budget: 40000,
      slots: [
        { id: 'S1', index: 0, day: 1, start: '09:00', end: '11:00' },
        { id: 'S2', index: 1, day: 1, start: '11:00', end: '13:00' },
      ],
      venues: [
        { id: 'V_EXP', name: 'Luxury Hall', capacity: 500, costPerSlot: 25000, closedSlotIds: [] },
        { id: 'V_CH', name: 'Budget Hall', capacity: 150, costPerSlot: 5000, closedSlotIds: [] },
      ],
      events: [
        { id: 'E_HI', name: 'Keynote', category: 'keynote', priority: 10, expectedAttendance: 120, durationSlots: 1, minVolunteers: 1, baseCost: 15000, scheduledSlotId: 'S1', scheduledVenueId: 'V_EXP' },
        { id: 'E_LO', name: 'Luxury Mixer', category: 'other', priority: 1, expectedAttendance: 100, durationSlots: 1, minVolunteers: 1, baseCost: 40000, scheduledSlotId: 'S2', scheduledVenueId: 'V_CH' },
      ],
      volunteers: [
        { id: 'VOL1', name: 'A', availableSlotIds: ['S1', 'S2'] },
        { id: 'VOL2', name: 'B', availableSlotIds: ['S1', 'S2'] },
      ],
      operatingCosts: { volunteerCostPerSlot: 500, fixedOverhead: 5000 },
      updates: [],
    };
    const { snapshot } = buildInitialPlan(scenario);
    expect(snapshot.validation.valid).toBe(true);
    expect(snapshot.assignments.find((a) => a.eventId === 'E_HI')?.status).toBe('scheduled');
    expect(snapshot.assignments.find((a) => a.eventId === 'E_HI')?.venueId).toBe('V_CH');
    expect(snapshot.assignments.find((a) => a.eventId === 'E_LO')?.status).toBe('cancelled');
    expect(snapshot.changeLog.some((c) => c.reasonCode === 'ROOM_DOWNSIZED_FOR_BUDGET')).toBe(true);
    expect(snapshot.changeLog.some((c) => c.reasonCode === 'OVER_BUDGET')).toBe(true);
  });

  it('allocates volunteers covering all requiredSkills or cancels cleanly if impossible', () => {
    const scenario: Scenario = {
      name: 'Skill Allocation Test',
      currency: 'INR',
      budget: 100000,
      slots: [{ id: 'S1', index: 0, day: 1, start: '09:00', end: '11:00' }],
      venues: [{ id: 'V1', name: 'Main', capacity: 200, costPerSlot: 5000, closedSlotIds: [] }],
      events: [
        { id: 'E_OK', name: 'Stage Show', category: 'cultural', priority: 9, expectedAttendance: 150, durationSlots: 1, minVolunteers: 2, requiredSkills: ['AV', 'Stage'], baseCost: 5000 },
        { id: 'E_IMP', name: 'Pyro Show', category: 'cultural', priority: 5, expectedAttendance: 100, durationSlots: 1, minVolunteers: 1, requiredSkills: ['Pyro'], baseCost: 5000 },
      ],
      volunteers: [
        { id: 'VOL1', name: 'A', availableSlotIds: ['S1'], skills: ['AV'] },
        { id: 'VOL2', name: 'B', availableSlotIds: ['S1'], skills: ['Stage'] },
      ],
      operatingCosts: { volunteerCostPerSlot: 500, fixedOverhead: 5000 },
      updates: [],
    };
    const { snapshot } = buildInitialPlan(scenario);
    expect(snapshot.validation.valid).toBe(true);
    expect(snapshot.assignments.find((a) => a.eventId === 'E_OK')?.volunteerIds).toEqual(['VOL1', 'VOL2']);
    expect(snapshot.assignments.find((a) => a.eventId === 'E_IMP')?.status).toBe('cancelled');
  });
});
