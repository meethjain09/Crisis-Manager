import { describe, expect, it } from 'vitest';
import {
  buildStepWorlds,
  solveScenario,
  validateSnapshot,
  type Scenario,
  type Snapshot,
  type Update,
} from '../../src/engine';
import { exportChangeLogToCsv, exportScheduleToCsv } from '../../src/lib/csv';

function makeRunningEventScenario(u2: Update): Scenario {
  return {
    name: 'Running Event Cause Regression',
    currency: 'INR',
    budget: 200000,
    slots: [
      { id: 'S1', index: 0, day: 1, start: '09:00', end: '10:00' },
      { id: 'S2', index: 1, day: 1, start: '10:00', end: '11:00' },
    ],
    venues: [
      { id: 'R1', name: 'Room One', capacity: 150, costPerSlot: 2000, closedSlotIds: [] },
    ],
    events: [
      {
        id: 'E_RUN',
        name: 'Running Workshop',
        category: 'workshop',
        priority: 9,
        expectedAttendance: 120,
        durationSlots: 2,
        minVolunteers: 1,
        baseCost: 5000,
        speakerId: 'SPK1',
        scheduledSlotId: 'S1',
        scheduledVenueId: 'R1',
      },
    ],
    volunteers: [
      { id: 'P1', name: 'Priya', availableSlotIds: ['S1', 'S2'] },
    ],
    operatingCosts: { volunteerCostPerSlot: 500, fixedOverhead: 1000 },
    updates: [
      { id: 'U1', type: 'BUDGET_CHANGE', atSlotId: 'S2', delta: 0 },
      u2,
    ],
  };
}

function makePostMoveAttendanceScenario(): Scenario {
  return {
    name: 'Post-Move Attendance Parity',
    currency: 'INR',
    budget: 200000,
    slots: [
      { id: 'S1', index: 0, day: 1, start: '09:00', end: '10:00' },
      { id: 'S2', index: 1, day: 1, start: '10:00', end: '11:00' },
      { id: 'S3', index: 2, day: 1, start: '11:00', end: '12:00' },
    ],
    venues: [
      { id: 'R_CLOSED', name: 'Closed Hall', capacity: 200, costPerSlot: 2000, closedSlotIds: [] },
      { id: 'R_OPEN', name: 'Open Hall', capacity: 200, costPerSlot: 3000, closedSlotIds: ['S1', 'S2'] },
    ],
    events: [
      {
        id: 'E_MOVE',
        name: 'Movable Seminar',
        category: 'talk',
        priority: 8,
        expectedAttendance: 100,
        durationSlots: 1,
        minVolunteers: 1,
        baseCost: 4000,
        scheduledSlotId: 'S1',
        scheduledVenueId: 'R_CLOSED',
      },
    ],
    volunteers: [
      { id: 'V1', name: 'Dev', availableSlotIds: ['S1', 'S2', 'S3'] },
    ],
    operatingCosts: { volunteerCostPerSlot: 500, fixedOverhead: 1000 },
    updates: [
      { id: 'U1', type: 'VENUE_CLOSE', atSlotId: 'S1', venueIds: ['R_CLOSED'] },
      { id: 'U2', type: 'ATTENDANCE_CHANGE', atSlotId: 'S2', eventId: 'E_MOVE', expectedAttendance: 180 },
    ],
  };
}

function makeCompletedAfterMoveScenario(): Scenario {
  return {
    name: 'Completed After Earlier Move',
    currency: 'INR',
    budget: 200000,
    slots: [
      { id: 'S1', index: 0, day: 1, start: '09:00', end: '10:00' },
      { id: 'S2', index: 1, day: 1, start: '10:00', end: '11:00' },
      { id: 'S3', index: 2, day: 1, start: '11:00', end: '12:00' },
    ],
    venues: [
      { id: 'R1', name: 'Main Room', capacity: 200, costPerSlot: 2000, closedSlotIds: ['S3'] },
    ],
    events: [
      {
        id: 'E_DONE',
        name: 'Pulled Forward Talk',
        category: 'talk',
        priority: 8,
        expectedAttendance: 100,
        durationSlots: 1,
        minVolunteers: 1,
        baseCost: 4000,
        scheduledSlotId: 'S3',
        scheduledVenueId: 'R1',
      },
    ],
    volunteers: [
      { id: 'V1', name: 'Kiran', availableSlotIds: ['S1', 'S2', 'S3'] },
    ],
    operatingCosts: { volunteerCostPerSlot: 500, fixedOverhead: 1000 },
    updates: [
      { id: 'U1', type: 'BUDGET_CHANGE', atSlotId: 'S2', delta: 0 },
      { id: 'U2', type: 'ATTENDANCE_CHANGE', atSlotId: 'S2', eventId: 'E_DONE', expectedAttendance: 500 },
    ],
  };
}

function makeTamperScenario(): Scenario {
  return {
    name: 'Eighteen Figure Tamper Scenario',
    currency: 'INR',
    budget: 100000,
    slots: [
      { id: 'S1', index: 0, day: 1, start: '09:00', end: '10:00' },
      { id: 'S2', index: 1, day: 1, start: '10:00', end: '11:00' },
    ],
    venues: [
      { id: 'V_BIG', name: 'Big Hall', capacity: 200, costPerSlot: 15000, closedSlotIds: [] },
      { id: 'V_SMALL', name: 'Small Hall', capacity: 120, costPerSlot: 5000, closedSlotIds: [] },
    ],
    events: [
      {
        id: 'E_TOP',
        name: 'Top Keynote',
        category: 'keynote',
        priority: 10,
        expectedAttendance: 100,
        durationSlots: 1,
        minVolunteers: 1,
        baseCost: 15000,
        scheduledSlotId: 'S1',
        scheduledVenueId: 'V_BIG',
      },
      {
        id: 'E_LOW',
        name: 'Side Talk',
        category: 'talk',
        priority: 3,
        expectedAttendance: 80,
        durationSlots: 1,
        minVolunteers: 1,
        baseCost: 18000,
        scheduledSlotId: 'S2',
        scheduledVenueId: 'V_BIG',
      },
    ],
    volunteers: [
      { id: 'VOL1', name: 'Asha', availableSlotIds: ['S1', 'S2'] },
      { id: 'VOL2', name: 'Idle', availableSlotIds: ['S1', 'S2'] },
    ],
    operatingCosts: { volunteerCostPerSlot: 1000, fixedOverhead: 10000 },
    updates: [
      { id: 'U1', type: 'COST_CHANGE', atSlotId: 'S1', fixedOverhead: 25000 },
      { id: 'U2', type: 'SPONSOR_WITHDRAW', atSlotId: 'S1', amount: 50000 },
    ],
  };
}

function csvEventAttendance(csv: string, eventId: string): string | undefined {
  const row = csv.split('\n').find((line) => line.startsWith(`${eventId},`));
  return row?.split(',').at(4);
}

describe('Prompt 22 — true interruption causes, view/export parity & 18-figure tamper detection', () => {
  it('reports the true interruption cause, resource, and physical slot time for running events', () => {
    const cases: { u2: Update; code: string; needles: string[] }[] = [
      { u2: { id: 'U2', type: 'VENUE_CLOSE', atSlotId: 'S2', venueIds: ['R1'] }, code: 'VENUE_CLOSED', needles: ['R1', 'S2', '10:00'] },
      { u2: { id: 'U2', type: 'VOLUNTEER_UNAVAILABLE', atSlotId: 'S2', volunteerIds: ['P1'] }, code: 'VOLUNTEER_UNAVAILABLE', needles: ['P1', 'S2', '10:00'] },
      { u2: { id: 'U2', type: 'SPEAKER_CANCEL', atSlotId: 'S2', speakerId: 'SPK1', slotIds: ['S2'] }, code: 'SPEAKER_CANCELLED', needles: ['SPK1', 'S2', '10:00'] },
      { u2: { id: 'U2', type: 'ATTENDANCE_CHANGE', atSlotId: 'S2', eventId: 'E_RUN', expectedAttendance: 190 }, code: 'ATTENDANCE_CHANGED', needles: ['190', 'R1', '150', 'S2'] },
    ];
    for (const tc of cases) {
      const result = solveScenario(makeRunningEventScenario(tc.u2));
      const entry = result.final.changeLog.find((c) => c.eventId === 'E_RUN');
      expect(entry).toBeDefined();
      expect(entry?.reasonCode).toBe(tc.code);
      expect(entry?.reason).not.toContain('Previous slot S1 is before clock S2');
      for (const needle of tc.needles) {
        expect(entry?.reason).toContain(needle);
      }
    }
  });

  it('keeps post-move ATTENDANCE_CHANGE in parity across Solver JSON, buildStepWorlds, and CSV without rewriting earlier steps', () => {
    const scenario = makePostMoveAttendanceScenario();
    const result = solveScenario(scenario);
    const stepWorlds = buildStepWorlds(scenario, result);

    const s0 = result.snapshots.at(0);
    const s1 = result.snapshots.at(1);
    const w1 = stepWorlds.at(1);
    const w2 = stepWorlds.at(2);
    expect(s0?.assignments.at(0)?.effectiveAttendance).toBe(100);
    expect(s1?.assignments.at(0)?.effectiveAttendance).toBe(100);
    expect(csvEventAttendance(exportScheduleToCsv(w1!, s1!), 'E_MOVE')).toBe('100');

    expect(w2?.events.get('E_MOVE')?.expectedAttendance).toBe(180);
    expect(result.final.assignments.at(0)?.effectiveAttendance).toBe(180);
    expect(result.final.impact.attendanceServedDelta).toBe(80);
    expect(csvEventAttendance(exportScheduleToCsv(w2!, result.final), 'E_MOVE')).toBe('180');

    const doneScenario = makeCompletedAfterMoveScenario();
    const doneResult = solveScenario(doneScenario);
    const doneWorlds = buildStepWorlds(doneScenario, doneResult);
    const doneWorld2 = doneWorlds.at(2)!;
    expect(doneResult.final.assignments.at(0)?.status).toBe('completed');
    expect(doneWorld2.events.get('E_DONE')?.expectedAttendance).toBe(100);
    expect(csvEventAttendance(exportScheduleToCsv(doneWorld2, doneResult.final), 'E_DONE')).toBe('100');
  });

  it('rejects every single-figure mutation across all 18 snapshot accounting probes', () => {
    const scenario = makeTamperScenario();
    const result = solveScenario(scenario);
    const worlds = buildStepWorlds(scenario, result);
    const prevSnap = result.snapshots.at(1)!;
    const snap = result.snapshots.at(2)!;
    const world = worlds.at(2)!;

    expect(validateSnapshot(world, snap, prevSnap).valid).toBe(true);
    const firstLog = snap.changeLog.at(0)!;
    expect(firstLog).toBeDefined();

    const tamper = (label: string, mutate: (base: Snapshot) => Snapshot): void => {
      const next = mutate(snap);
      expect(validateSnapshot(world, next, prevSnap).valid, `Expected invalid when mutating ${label}`).toBe(false);
    };

    tamper('totalSpend', (s) => ({ ...s, totalSpend: s.totalSpend + 1 }));
    tamper('remainingFunds', (s) => ({ ...s, remainingFunds: s.remainingFunds + 1 }));
    tamper('lockedSpend', (s) => ({ ...s, lockedSpend: s.lockedSpend + 1 }));
    tamper('fixedOverhead', (s) => ({ ...s, fixedOverhead: s.fixedOverhead + 1 }));
    tamper('budget', (s) => ({ ...s, budget: s.budget + 1 }));
    tamper('changeLog[0].costBefore', (s) => ({
      ...s, changeLog: s.changeLog.map((c, idx) => (idx === 0 ? { ...c, costBefore: (c.costBefore ?? 0) + 1 } : c)),
    }));
    tamper('changeLog[0].costAfter', (s) => ({
      ...s, changeLog: s.changeLog.map((c, idx) => (idx === 0 ? { ...c, costAfter: (c.costAfter ?? 0) + 1 } : c)),
    }));
    tamper('changeLog[0].costDelta', (s) => ({
      ...s, changeLog: s.changeLog.map((c, idx) => (idx === 0 ? { ...c, costDelta: (c.costDelta ?? 0) + 1 } : c)),
    }));
    tamper('impact.eventsCompletedLocked', (s) => ({ ...s, impact: { ...s.impact, eventsCompletedLocked: s.impact.eventsCompletedLocked + 1 } }));
    tamper('impact.eventsKept', (s) => ({ ...s, impact: { ...s.impact, eventsKept: s.impact.eventsKept + 1 } }));
    tamper('impact.eventsMoved', (s) => ({ ...s, impact: { ...s.impact, eventsMoved: s.impact.eventsMoved + 1 } }));
    tamper('impact.eventsCancelledNow', (s) => ({ ...s, impact: { ...s.impact, eventsCancelledNow: s.impact.eventsCancelledNow + 1 } }));
    tamper('impact.eventsReinstated', (s) => ({ ...s, impact: { ...s.impact, eventsReinstated: s.impact.eventsReinstated + 1 } }));
    tamper('impact.spendDelta', (s) => ({ ...s, impact: { ...s.impact, spendDelta: s.impact.spendDelta + 1 } }));
    tamper('impact.attendanceServedDelta', (s) => ({ ...s, impact: { ...s.impact, attendanceServedDelta: s.impact.attendanceServedDelta + 1 } }));
    tamper('impact.priorityScoreDelta', (s) => ({ ...s, impact: { ...s.impact, priorityScoreDelta: s.impact.priorityScoreDelta + 1 } }));
    tamper('unassignedVolunteerIds', (s) => ({ ...s, unassignedVolunteerIds: ['TAMPER_VOL'] }));
    tamper('unassignedBySlot', (s) => ({ ...s, unassignedBySlot: { ...s.unassignedBySlot, S1: ['TAMPER_VOL'] } }));

    const overheadSnap = result.snapshots.at(1)!;
    const overheadWorld = worlds.at(1)!;
    const step0Snap = result.snapshots.at(0)!;
    expect(validateSnapshot(overheadWorld, overheadSnap, step0Snap).valid).toBe(true);
    expect(overheadSnap.fixedOverhead - step0Snap.fixedOverhead).toBe(15000);
    expect(overheadSnap.impact.spendDelta).toBe(15000);
  });

  it('exports separated event counts and change-log cost delta columns in CSV', () => {
    const scenario = makePostMoveAttendanceScenario();
    const result = solveScenario(scenario);
    const worlds = buildStepWorlds(scenario, result);
    const scheduleCsv = exportScheduleToCsv(worlds.at(-1)!, result.final);
    expect(scheduleCsv).toContain('SUMMARY,Completed Events');
    expect(scheduleCsv).toContain('SUMMARY,Scheduled Events');
    expect(scheduleCsv).toContain('SUMMARY,Cancelled Events');

    const step1 = result.snapshots.at(1)!;
    const logCsv = exportChangeLogToCsv(step1);
    expect(logCsv).toContain('Cost Before (INR),Cost After (INR),Cost Delta (INR)');
    const entry = step1.changeLog.at(0)!;
    expect(entry).toBeDefined();
    expect(logCsv).toContain(`,${entry.costBefore},${entry.costAfter},${entry.costDelta}`);
  });
});
