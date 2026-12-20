import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  applyUpdateToWorldState,
  buildStepWorlds,
  createInitialWorldState,
  solveScenario,
  validateSnapshot,
  type Scenario,
  type Slot,
  type Snapshot,
  type Update,
} from '../../src/engine/index.js';
import { exportScheduleToCsv } from '../../src/lib/csv.js';
import * as budgetOptimizer from '../../src/engine/budgetOptimizer.js';
import * as budgetOneForTwo from '../../src/engine/budgetOneForTwo.js';

const SLOTS_3: Slot[] = [
  { id: 'S1', index: 0, day: 1, start: '09:00', end: '10:00' },
  { id: 'S2', index: 1, day: 1, start: '10:00', end: '11:00' },
  { id: 'S3', index: 2, day: 1, start: '11:00', end: '12:00' },
];

const ZERO_OPS = { volunteerCostPerSlot: 0, fixedOverhead: 0 };

function makeScenario(overrides: Partial<Scenario>): Scenario {
  return {
    name: 'P18 Regression',
    currency: 'INR',
    budget: 10000,
    slots: SLOTS_3,
    venues: [{ id: 'A', name: 'Room A', capacity: 100, costPerSlot: 500, closedSlotIds: [] }],
    events: [],
    volunteers: [],
    operatingCosts: ZERO_OPS,
    updates: [],
    ...overrides,
  };
}

function makeRunningBase(updates: Update[]): Scenario {
  return makeScenario({
    events: [{
      id: 'X', name: 'Two-slot', category: 'talk', priority: 8,
      expectedAttendance: 50, durationSlots: 2, minVolunteers: 1,
      baseCost: 1000, speakerId: 'Q', scheduledSlotId: 'S1', scheduledVenueId: 'A',
    }],
    volunteers: [{ id: 'P', name: 'Vol P', availableSlotIds: ['S1', 'S2', 'S3'] }],
    updates,
  });
}

function parseSaving(reason: string): number {
  const m = /saving INR ([0-9,]+)/.exec(reason);
  if (!m || !m[1]) return -1;
  return Number(m[1].replace(/,/g, ''));
}

describe('Prompt 18: running locks, historical immutability, accounting & recovery', () => {
  it('1. interrupts running events across closure/staff/speaker updates with zero-op invariance', () => {
    const cases: { label: string; upd: Update }[] = [
      { label: 'venue', upd: { id: 'U2', type: 'VENUE_CLOSE', atSlotId: 'S2', venueIds: ['A'] } },
      { label: 'staff', upd: { id: 'U2', type: 'VOLUNTEER_UNAVAILABLE', atSlotId: 'S2', volunteerIds: ['P'] } },
      { label: 'speaker', upd: { id: 'U2', type: 'SPEAKER_CANCEL', atSlotId: 'S2', speakerId: 'Q' } },
    ];
    for (const c of cases) {
      const direct = solveScenario(makeRunningBase([c.upd]));
      const zeroOp = solveScenario(makeRunningBase([
        { id: 'U1', type: 'BUDGET_CHANGE', atSlotId: 'S2', delta: 0 },
        c.upd,
      ]));

      const step1 = zeroOp.snapshots.at(1)!;
      expect(step1.assignments.at(0)?.status, `${c.label} step1 status`).toBe('in_progress');
      expect(step1.impact.eventsCompletedLocked, `${c.label} step1 completedLocked`).toBe(0);

      for (const [mode, res] of [['direct', direct], ['zeroOp', zeroOp]] as const) {
        const x = res.final.assignments.at(0)!;
        expect(x.status, `${c.label}/${mode} status`).toBe('cancelled');
        expect(x.locked, `${c.label}/${mode} locked`).toBe(false);
        expect(res.final.impact.eventsCompletedLocked, `${c.label}/${mode} completedLocked`).toBe(0);
        expect(res.final.validation.valid, `${c.label}/${mode} valid`).toBe(true);
      }
    }
  });

  it('2. preserves completed-conflict event locked in its recorded room and flags CAPACITY', () => {
    const s = makeScenario({
      venues: [
        { id: 'A', name: 'Small', capacity: 120, costPerSlot: 500, closedSlotIds: [] },
        { id: 'B', name: 'Large', capacity: 220, costPerSlot: 1000, closedSlotIds: [] },
      ],
      events: [{
        id: 'X', name: 'Done', category: 'keynote', priority: 9,
        expectedAttendance: 200, durationSlots: 1, minVolunteers: 0, baseCost: 1000,
        scheduledSlotId: 'S1', scheduledVenueId: 'A', initialStatus: 'completed',
      }],
    });
    const res = solveScenario(s);
    const x = res.final.assignments.find((a) => a.eventId === 'X')!;
    expect(x.status).toBe('completed');
    expect(x.venueId).toBe('A');
    expect(x.locked).toBe(true);
    expect(res.final.validation.valid).toBe(false);
    expect(res.final.validation.violations.map((v) => v.code)).toContain('CAPACITY');
  });

  it('3. freezes expectedAttendance and baseCost for completed events (reduce + solve + CSV)', () => {
    const s = makeScenario({
      venues: [{ id: 'A', name: 'Hall', capacity: 250, costPerSlot: 500, closedSlotIds: [] }],
      events: [{
        id: 'X', name: 'Done', category: 'talk', priority: 8,
        expectedAttendance: 200, durationSlots: 1, minVolunteers: 0, baseCost: 1000,
        scheduledSlotId: 'S1', scheduledVenueId: 'A',
      }],
      updates: [
        { id: 'U1', type: 'ATTENDANCE_CHANGE', atSlotId: 'S2', eventId: 'X', expectedAttendance: 500 },
        { id: 'U2', type: 'COST_CHANGE', atSlotId: 'S2', eventId: 'X', baseCost: 9000 },
      ],
    });
    const reduced = s.updates.reduce(applyUpdateToWorldState, createInitialWorldState(s));
    expect(reduced.events.get('X')?.expectedAttendance).toBe(200);
    expect(reduced.events.get('X')?.baseCost).toBe(1000);

    const res = solveScenario(s);
    expect(res.snapshots.at(1)?.impact.attendanceServedDelta).toBe(0);
    expect(res.snapshots.at(2)?.impact.attendanceServedDelta).toBe(0);
    expect(res.final.assignments.at(0)?.cost.base).toBe(1000);
    const csv = exportScheduleToCsv(reduced, res.final);
    expect(csv).toContain('X,Done,talk,8,200,completed,true,locked');
    expect(csv).toContain(',1000,500,0,0,1500');
  });

  it('4. labels EVENT_ADD as disposition added (not reinstated) and excludes maxSlots-exhausted idle volunteers', () => {
    const s = makeScenario({
      events: [{
        id: 'X', name: 'Base', category: 'talk', priority: 8,
        expectedAttendance: 50, durationSlots: 1, minVolunteers: 1, baseCost: 500,
        scheduledSlotId: 'S1', scheduledVenueId: 'A',
      }],
      volunteers: [{ id: 'P', name: 'Vol P', availableSlotIds: ['S1', 'S2', 'S3'], maxSlots: 1 }],
      updates: [{
        id: 'U1', type: 'EVENT_ADD', atSlotId: 'S2',
        event: {
          id: 'Y', name: 'Added', category: 'talk', priority: 7,
          expectedAttendance: 50, durationSlots: 1, minVolunteers: 0, baseCost: 500,
        },
      }],
    });
    const res = solveScenario(s);
    const y = res.final.assignments.find((a) => a.eventId === 'Y')!;
    const yLog = res.final.changeLog.find((c) => c.eventId === 'Y')!;
    expect(y.disposition).toBe('added');
    expect(yLog.action).toBe('scheduled');
    expect(res.final.impact.eventsReinstated).toBe(0);
    expect(res.final.validation.valid).toBe(true);
    expect(Reflect.get(res.final.unassignedBySlot, 'S2')).not.toContain('P');
    expect(Reflect.get(res.final.unassignedBySlot, 'S3')).not.toContain('P');
  });

  it('5. reconciles default-scenario U2->U3 INR 1,26,800 savings exactly and catches 4/4 consistency probes', () => {
    const raw = readFileSync(resolve('samples/default-scenario.json'), 'utf8');
    const scenario = JSON.parse(raw) as Scenario;
    const optimizeSpy = vi.spyOn(budgetOptimizer, 'optimizeBudgetSchedule').mockImplementation(() => ({ method: 'heuristic', limitReached: false }));
    const exchangeSpy = vi.spyOn(budgetOneForTwo, 'runOneForTwoExchange').mockImplementation(() => {});
    let res: ReturnType<typeof solveScenario>;
    try {
      res = solveScenario(scenario);
    } finally {
      optimizeSpy.mockRestore();
      exchangeSpy.mockRestore();
    }
    const u2 = res.snapshots.at(2)!;
    const u3 = res.snapshots.at(3)!;
    const w3 = buildStepWorlds(scenario, res)[3]!;

    expect(u2.totalSpend - u3.totalSpend).toBe(126800);
    const cancelledLogs = u3.changeLog.filter((c) => c.action === 'cancelled');
    let sumSavings = 0;
    for (const entry of cancelledLogs) {
      expect(entry.costBefore).toBeDefined();
      expect(entry.costAfter).toBeDefined();
      const parsed = parseSaving(entry.reason);
      expect(parsed, entry.eventId).toBe((entry.costBefore ?? 0) - (entry.costAfter ?? 0));
      if (entry.eventId === 'E26') expect(parsed).toBe(18400);
      if (entry.eventId === 'E30') expect(parsed).toBe(15400);
      sumSavings += parsed;
    }
    expect(sumSavings).toBe(126800);

    const probe = (mutate: (copy: Snapshot) => void) => {
      const copy = structuredClone(u3);
      mutate(copy);
      return validateSnapshot(w3, copy, u2).valid;
    };
    expect(validateSnapshot(w3, u3, u2).valid).toBe(true);
    const firstCancelIdx = u3.changeLog.findIndex((c) => c.action === 'cancelled');
    expect(probe((c) => { const entry = c.changeLog.at(firstCancelIdx); if (entry) entry.action = 'scheduled'; })).toBe(false);
    expect(probe((c) => { c.impact.spendDelta = 12345; })).toBe(false);
    expect(probe((c) => { const entry = c.changeLog.at(firstCancelIdx); if (entry) entry.reason = ''; })).toBe(false);
    expect(probe((c) => { c.totalSpend += 1; })).toBe(false);
  });

  it('accounts for optimized room moves, event costs, and fixed overhead from the real ledger', () => {
    const s = makeScenario({
      budget: 50000,
      venues: [
        { id: 'EXP', name: 'Expensive', capacity: 100, costPerSlot: 9000, closedSlotIds: [] },
        { id: 'CHEAP', name: 'Cheap', capacity: 100, costPerSlot: 2000, closedSlotIds: [] },
      ],
      events: [{ id: 'X', name: 'Talk', category: 'talk', priority: 8, expectedAttendance: 50, durationSlots: 1, minVolunteers: 0, baseCost: 1000, scheduledSlotId: 'S1', scheduledVenueId: 'EXP' }],
      operatingCosts: { volunteerCostPerSlot: 0, fixedOverhead: 500 },
    });
    const result = solveScenario(s);
    const assignment = result.final.assignments.find((a) => a.eventId === 'X')!;
    expect(assignment.venueId).toBe('CHEAP');
    expect(assignment.cost).toMatchObject({ base: 1000, venue: 2000, total: 3000 });
    expect(result.final.totalSpend).toBe(result.final.assignments.reduce((sum, a) => sum + a.cost.total, 0) + 500);
    expect(result.final.totalSpend).toBe(3500);
    expect(result.final.totalSpend - (assignment.cost.base + 9000 + 500)).toBe(-7000);
    expect(result.final.validation.valid).toBe(true);
  });

  it('reconciles the real default U2 to U3 per-event ledger, including moves and overhead', () => {
    const scenario = JSON.parse(readFileSync(resolve('samples/default-scenario.json'), 'utf8')) as Scenario;
    const result = solveScenario(scenario);
    const u2 = result.snapshots[2]!;
    const u3 = result.snapshots[3]!;
    const u2ById = new Map(u2.assignments.map((a) => [a.eventId, a]));
    const u3ById = new Map(u3.assignments.map((a) => [a.eventId, a]));
    const eventSavings = [...u2ById].reduce((sum, [id, before]) => {
      const after = u3ById.get(id);
      return sum + (before?.cost.total ?? 0) - (after?.cost.total ?? 0);
    }, 0);
    const loggedDelta = u3.changeLog.reduce((sum, entry) => sum + (entry.costDelta ?? 0), 0);
    expect(u2.totalSpend - u3.totalSpend).toBe(110900);
    expect(eventSavings).toBe(110900);
    expect(loggedDelta).toBe(-110900);
    expect(u3.validation.valid).toBe(true);
  });

  it('6. handles scarce-staff, prune-refill, prune-vs-reslot, and 1-for-2 budget exchange', () => {
    for (const qSlots of [['S1'], ['S1', 'S2']]) {
      const s = makeScenario({
        venues: [
          { id: 'A', name: 'A', capacity: 100, costPerSlot: 0, closedSlotIds: [] },
          { id: 'B', name: 'B', capacity: 100, costPerSlot: 0, closedSlotIds: [] },
        ],
        events: [
          { id: 'X', name: 'Gen', category: 'talk', priority: 9, expectedAttendance: 50, durationSlots: 1, minVolunteers: 1, baseCost: 0, scheduledSlotId: 'S1', scheduledVenueId: 'A', allowedSlotIds: ['S1'] },
          { id: 'Y', name: 'AV', category: 'talk', priority: 5, expectedAttendance: 50, durationSlots: 1, minVolunteers: 1, requiredSkills: ['AV'], baseCost: 0, scheduledSlotId: 'S1', scheduledVenueId: 'B', allowedSlotIds: ['S1'] },
        ],
        volunteers: [
          { id: 'P', name: 'Spec', availableSlotIds: ['S1'], skills: ['AV'] },
          { id: 'Q', name: 'Gen', availableSlotIds: qSlots, skills: [] },
        ],
      });
      const r = solveScenario(s);
      expect(r.final.assignments.filter((a) => a.status !== 'cancelled').length).toBe(2);
      expect(r.final.assignments.find((a) => a.eventId === 'X')?.volunteerIds).toEqual(['Q']);
      expect(r.final.assignments.find((a) => a.eventId === 'Y')?.volunteerIds).toEqual(['P']);
    }

    const refill = solveScenario(makeScenario({
      budget: 1000,
      slots: [SLOTS_3.at(0)!],
      venues: [{ id: 'A', name: 'A', capacity: 100, costPerSlot: 0, closedSlotIds: [] }],
      events: [
        { id: 'X', name: 'Exp', category: 'talk', priority: 9, expectedAttendance: 50, durationSlots: 1, minVolunteers: 0, baseCost: 1500 },
        { id: 'Y', name: 'Fit', category: 'talk', priority: 5, expectedAttendance: 50, durationSlots: 1, minVolunteers: 0, baseCost: 1000 },
      ],
    }));
    expect(refill.final.assignments.find((a) => a.eventId === 'Y')?.status).toBe('scheduled');
    expect(refill.final.totalSpend).toBe(1000);

    const reslot = solveScenario(makeScenario({
      budget: 5000,
      venues: [
        { id: 'A', name: 'A', capacity: 100, costPerSlot: 5000, closedSlotIds: [] },
        { id: 'B', name: 'B', capacity: 100, costPerSlot: 2000, closedSlotIds: ['S1'] },
      ],
      events: [{
        id: 'X', name: 'Move', category: 'talk', priority: 8, expectedAttendance: 50,
        durationSlots: 1, minVolunteers: 0, baseCost: 1000, scheduledSlotId: 'S1', scheduledVenueId: 'A',
      }],
    }));
    const rx = reslot.final.assignments.at(0)!;
    expect(rx.slotId).toBe('S2');
    expect(rx.venueId).toBe('B');
    expect(reslot.final.totalSpend).toBe(3000);

    const exchange = solveScenario(makeScenario({
      budget: 7500,
      venues: [
        { id: 'A', name: 'A', capacity: 100, costPerSlot: 1000, closedSlotIds: [] },
        { id: 'B', name: 'B', capacity: 100, costPerSlot: 1000, closedSlotIds: ['S2'] },
      ],
      events: [
        { id: 'E1', name: 'E1', category: 'talk', priority: 5, expectedAttendance: 95, durationSlots: 1, minVolunteers: 0, baseCost: 1500, scheduledSlotId: 'S1', scheduledVenueId: 'A' },
        { id: 'E2', name: 'E2', category: 'talk', priority: 5, expectedAttendance: 90, durationSlots: 2, minVolunteers: 0, baseCost: 500, scheduledSlotId: 'S2', scheduledVenueId: 'A' },
        { id: 'E3', name: 'E3', category: 'talk', priority: 5, expectedAttendance: 85, durationSlots: 1, minVolunteers: 0, baseCost: 1500, scheduledSlotId: 'S3', scheduledVenueId: 'B' },
        { id: 'E4', name: 'E4', category: 'talk', priority: 5, expectedAttendance: 60, durationSlots: 1, minVolunteers: 0, baseCost: 250, allowedSlotIds: ['S2'] },
        { id: 'E5', name: 'E5', category: 'talk', priority: 5, expectedAttendance: 50, durationSlots: 1, minVolunteers: 0, baseCost: 250, allowedSlotIds: ['S3'] },
        { id: 'E6', name: 'E6', category: 'talk', priority: 5, expectedAttendance: 40, durationSlots: 1, minVolunteers: 0, baseCost: 1500, scheduledSlotId: 'S1', scheduledVenueId: 'B' },
      ],
      updates: [
        { id: 'U1', type: 'VENUE_CLOSE', atSlotId: 'S2', venueIds: ['B'], slotIds: ['S3'] },
        { id: 'U2', type: 'BUDGET_CHANGE', atSlotId: 'S2', percentDelta: -30 },
      ],
    }));
    expect(exchange.final.assignments.filter((a) => a.status !== 'cancelled').length).toBe(3);
    expect(exchange.final.totalSpend).toBe(5000);
    expect(exchange.final.validation.valid).toBe(true);
  });

  it('7. solves 120-event (4x scaled default-scenario) under 250ms with valid final snapshot', () => {
    const base = JSON.parse(readFileSync(resolve('samples/default-scenario.json'), 'utf8')) as Scenario;
    const copies = [0, 1, 2, 3];
    const sfx = (c: number) => (c === 0 ? '' : `_C${c}`);
    const scaled: Scenario = {
      ...base,
      name: `${base.name} (4x)`,
      budget: base.budget * 4,
      operatingCosts: { ...base.operatingCosts, fixedOverhead: base.operatingCosts.fixedOverhead * 4 },
      venues: copies.flatMap((c) => base.venues.map((v) => ({ ...v, id: `${v.id}${sfx(c)}`, closedSlotIds: [...v.closedSlotIds] }))),
      volunteers: copies.flatMap((c) => base.volunteers.map((v) => ({ ...v, id: `${v.id}${sfx(c)}`, availableSlotIds: [...v.availableSlotIds] }))),
      events: copies.flatMap((c) => base.events.map((e) => ({
        ...e, id: `${e.id}${sfx(c)}`,
        speakerId: e.speakerId ? `${e.speakerId}${sfx(c)}` : undefined,
        scheduledVenueId: e.scheduledVenueId ? `${e.scheduledVenueId}${sfx(c)}` : undefined,
      }))),
    };
    const t0 = performance.now();
    const res = solveScenario(scaled);
    const elapsedMs = performance.now() - t0;
    expect(res.final.assignments).toHaveLength(120);
    expect(res.final.validation.valid).toBe(true);
    expect(elapsedMs).toBeLessThan(250);
  });
});
