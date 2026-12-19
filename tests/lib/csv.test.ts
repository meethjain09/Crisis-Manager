import { describe, expect, it } from 'vitest';
import { createInitialWorldState, solveScenario, type Scenario } from '../../src/engine';
import { exportChangeLogToCsv, exportScheduleToCsv, exportSolveResultToJson } from '../../src/lib/csv';

function makeFormulaScenario(): Scenario {
  return {
    name: 'CSV Formula Safety Fest',
    currency: 'INR',
    budget: 200000,
    slots: [{ id: 'S1', index: 0, day: 1, start: '09:00', end: '11:00' }],
    venues: [{ id: 'V1', name: '+cmd Room', capacity: 200, costPerSlot: 5000, closedSlotIds: [] }],
    events: [
      {
        id: 'E1',
        name: '=SUM(A1)',
        category: 'workshop',
        priority: 9,
        expectedAttendance: 100,
        durationSlots: 1,
        minVolunteers: 1,
        baseCost: 10000,
        scheduledSlotId: 'S1',
        scheduledVenueId: 'V1',
      },
      {
        id: 'E2',
        name: '@evil',
        category: 'talk',
        priority: 5,
        expectedAttendance: 50,
        durationSlots: 1,
        minVolunteers: 1,
        baseCost: 8000,
        scheduledSlotId: 'S1',
        scheduledVenueId: 'V1',
      },
    ],
    volunteers: [
      { id: 'VOL1', name: '-1+1', availableSlotIds: ['S1'] },
    ],
    operatingCosts: { volunteerCostPerSlot: 500, fixedOverhead: 5000 },
    updates: [],
  };
}

describe('csv export helpers', () => {
  it('includes required headers, summary rows, and neutralizes formula-injection cells', () => {
    const scenario = makeFormulaScenario();
    const world = createInitialWorldState(scenario);
    const result = solveScenario(scenario);
    const snap = result.final;

    // Force negative remainingFunds check via shallow copy for CSV negative number safety test.
    const negSnap = { ...snap, remainingFunds: -118400 };
    const scheduleCsv = exportScheduleToCsv(world, negSnap);

    expect(scheduleCsv).toContain(
      'Event ID,Event Name,Category,Priority,Attendance,Status,Locked,Disposition,Slot(s),Room ID,Room Name,Room Capacity,Staff Count,Min Staff,Volunteer IDs,Base Cost (INR),Venue Cost (INR),Staff Cost (INR),Sunk Cost (INR),Total Cost (INR)',
    );
    expect(scheduleCsv).toContain("'=SUM(A1)");
    expect(scheduleCsv).toContain("'+cmd Room");
    expect(scheduleCsv).toContain("'@evil");
    expect(scheduleCsv).toContain(`SUMMARY,Total Spend,,,,,,,,,,,,,,,,,,${negSnap.totalSpend}`);
    expect(scheduleCsv).toContain('SUMMARY,Remaining Funds,,,,,,,,,,,,,,,,,,-118400');
    expect(scheduleCsv).toContain('SUMMARY,Unassigned Volunteers (Full Fest),');

    const logSnap = {
      ...snap,
      changeLog: [
        ...snap.changeLog,
        {
          updateId: 'U1',
          eventId: 'E_X',
          action: 'cancelled' as const,
          from: null,
          to: null,
          reasonCode: 'MANUAL_CANCEL' as const,
          reason: '-1+1 injected reason',
        },
      ],
    };
    const logCsv = exportChangeLogToCsv(logSnap);
    expect(logCsv).toContain(
      'Step,Update ID,Event ID,Action,From Slot,From Room,To Slot,To Room,Reason Code,Reason',
    );
    expect(logCsv).toContain("'-1+1 injected reason");

    const jsonText = exportSolveResultToJson(result);
    expect(JSON.parse(jsonText)).toEqual(result);
  });
});
