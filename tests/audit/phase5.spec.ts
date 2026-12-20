import { expect, it, vi } from 'vitest';
import { normalizeScenarioInput, solveScenario } from '../../src/engine';
import defaultInput from '../../samples/default-scenario.json';
import type { Scenario } from '../../src/engine/types';
import { fixture } from './fixtures';
import * as optimizer from '../../src/engine/budgetOptimizer';

it('exact recovery finds the three-event case-15 roster within the stated cap', () => {
  const result = solveScenario(fixture(15));
  expect(result.final.assignments.filter(a => a.status !== 'cancelled').map(a => a.eventId).sort()).toEqual(['E2', 'E3', 'E4']);
  expect(result.final.totalSpend).toBeLessThanOrEqual(13150);
  expect(result.final.validation.valid).toBe(true);
});

it('default budget cut retains 24 events and the verified priority/spend envelope', () => {
  const scenario = normalizeScenarioInput(defaultInput).scenario;
  const result = solveScenario(scenario);
  const final = result.final;
  expect(final.assignments.filter(a => a.status !== 'cancelled').length).toBeGreaterThanOrEqual(24);
  expect(final.totalSpend).toBeLessThanOrEqual(348900);
  const keptPriority = final.assignments.filter(a => a.status !== 'cancelled').reduce((n, a) => n + (scenario.events.find(e => e.id === a.eventId)?.priority ?? 0), 0);
  expect(keptPriority).toBeGreaterThanOrEqual(144);
  expect(final.search?.outcome).toBe('feasible');
  expect(final.validation.valid).toBe(true);
  const e30Before = result.snapshots[2]?.assignments.find(a => a.eventId === 'E30');
  const e30After = result.snapshots[3]?.assignments.find(a => a.eventId === 'E30');
  expect(e30Before).toBeDefined();
  expect(e30After).toMatchObject({
    status: e30Before?.status,
    slotId: e30Before?.slotId,
    venueId: e30Before?.venueId,
    volunteerIds: e30Before?.volunteerIds,
  });
});

it('keeps the original default prefix at 462700 before the cut optimization', async () => {
  const original = optimizer.optimizeBudgetSchedule;
  let calls = 0;
  const spy = vi.spyOn(optimizer, 'optimizeBudgetSchedule').mockImplementation((state) => {
    calls++;
    if (calls > 3) return original(state);
    return { method: 'heuristic', limitReached: false };
  });
  try {
    const result = solveScenario(normalizeScenarioInput(defaultInput).scenario);
    expect(calls).toBeGreaterThan(3);
    expect(result.snapshots[2]?.totalSpend).toBe(462700);
    const final = result.final;
    const kept = final.assignments.filter(a => a.status !== 'cancelled');
    const priority = kept.reduce((n, a) => n + (defaultInput.events.find(e => e.id === a.eventId)?.priority ?? 0), 0);
    expect(final.validation.valid).toBe(true);
    expect(kept.filter(a => a.status === 'completed')).toHaveLength(16);
    expect(final.lockedSpend).toBe(211300);
    expect(kept.length > 24 || (kept.length === 24 && priority > 144) || (kept.length === 24 && priority === 144 && final.totalSpend <= 348900)).toBe(true);
  } finally { spy.mockRestore(); }
});

function twoEventCase(highPriority: boolean, unequalSpend: boolean): Scenario {
  const s = fixture(15);
  const template = s.events[0]!;
  s.events = [
    { ...template, id:'E1', name:'E1', priority:highPriority ? 10 : 5, baseCost:unequalSpend ? 2000 : 1000, expectedAttendance:50, allowedSlotIds:['A'] },
    { ...template, id:'E2', name:'E2', priority:5, baseCost:1000, expectedAttendance:50, allowedSlotIds:['A'] },
  ];
  s.venues = [{ ...s.venues[0]!, id:'R', name:'R', capacity:100, costPerSlot:0 }];
  s.volunteers = [{ ...s.volunteers[0]!, id:'V', name:'V', availableSlotIds:['A'], maxSlots:1 }];
  s.budget = 2100;
  s.updates = [];
  return s;
}

it('ranks priority ahead of spend when count ties', () => {
  const result = solveScenario(twoEventCase(true, true)).final;
  expect(result.assignments.filter(a => a.status !== 'cancelled').map(a => a.eventId)).toEqual(['E1']);
});

it('ranks lower spend ahead of movement when count and priority tie', () => {
  const result = solveScenario(twoEventCase(false, true)).final;
  expect(result.assignments.filter(a => a.status !== 'cancelled').map(a => a.eventId)).toEqual(['E2']);
});

it('preserves the supplied placement when count, priority and spend tie', () => {
  const s = fixture(15);
  s.events = [{
    ...s.events[0]!,
    id: 'E',
    name: 'E',
    expectedAttendance: 60,
    priority: 5,
    baseCost: 1000,
    durationSlots: 1,
    minVolunteers: 1,
    allowedSlotIds: ['A', 'B'],
    scheduledSlotId: 'B',
    scheduledVenueId: 'Small',
  }];
  s.volunteers = [{ ...s.volunteers[0]!, id: 'V', name: 'V', availableSlotIds: ['A', 'B'] }];
  s.updates = [{ id:'no-op', type:'BUDGET_CHANGE', atSlotId:null, newBudget:s.budget }];
  const result = solveScenario(s);
  expect(result.snapshots[0]?.assignments.find(a => a.eventId === 'E')).toMatchObject({ slotId: 'B', venueId: 'Small', status: 'scheduled' });
  expect(result.final.assignments.find(a => a.eventId === 'E')).toMatchObject({ slotId: 'B', venueId: 'Small', status: 'scheduled' });
});

it('uses stable event IDs to settle a full tie', () => {
  const scenario = twoEventCase(false, false);
  scenario.events.reverse();
  const result = solveScenario(scenario).final;
  expect(result.assignments.filter(a => a.status !== 'cancelled').map(a => a.eventId)).toEqual(['E1']);
});

it('reports unavoidable compulsory cost as a deficit', () => {
  const s = fixture(15);
  s.events = [{ ...s.events[0]!, id:'E', name:'E', baseCost:1000, sunkCost:1000, allowedSlotIds:['A'] }];
  s.venues = [{ ...s.venues[0]!, id:'R', name:'R', capacity:100, costPerSlot:0 }];
  s.volunteers = [{ ...s.volunteers[0]!, id:'V', name:'V', availableSlotIds:['A'], maxSlots:1 }];
  s.budget = 0;
  s.updates = [];
  const result = solveScenario(s).final;
  expect(result.search?.outcome).toBe('deficit');
  expect(result.validation.valid).toBe(false);
});

it('chooses two lower-priority events over one higher-priority event when count leads', () => {
  const s = fixture(15);
  s.events = [
    { ...s.events[0]!, id:'H', name:'H', priority:10, expectedAttendance:50, durationSlots:2, baseCost:2000, allowedSlotIds:['A'] },
    { ...s.events[1]!, id:'L1', name:'L1', priority:1, expectedAttendance:50, baseCost:1000, allowedSlotIds:['A'] },
    { ...s.events[2]!, id:'L2', name:'L2', priority:1, expectedAttendance:50, baseCost:1000, allowedSlotIds:['B'] },
  ];
  s.budget = 2100;
  s.venues = [{ ...s.venues[0]!, capacity:100, costPerSlot:0 }];
  s.volunteers = [{ ...s.volunteers[0]!, availableSlotIds:['A','B'], maxSlots:2 }];
  s.updates = [];
  const result = solveScenario(s).final;
  expect(result.assignments.filter(a => a.status !== 'cancelled').map(a => a.eventId).sort()).toEqual(['L1','L2']);
});

it('retains the original baseline schedule of 30 events', () => {
  const scenario = structuredClone(defaultInput) as Scenario;
  scenario.updates = [];
  const result = solveScenario(scenario);
  expect(result.final.assignments.filter(a => a.status !== 'cancelled')).toHaveLength(30);
  expect(result.final.validation.valid).toBe(true);
});
