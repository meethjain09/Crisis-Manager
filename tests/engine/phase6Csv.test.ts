import { describe, expect, it } from 'vitest';
import { createInitialWorldState, solveScenario, type Scenario } from '../../src/engine';
import { exportChangeLogToCsv, exportScheduleToCsv } from '../../src/lib/csv';

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text.at(i)!;
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { row.push(cell); cell = ''; }
    else if (char === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (char !== '\r') cell += char;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const scenario: Scenario = {
  name: 'phase six', currency: 'INR', budget: 100000,
  slots: [
    { id: 'S1', index: 0, day: 1, start: '09:00', end: '10:00' },
    { id: 'S2', index: 1, day: 1, start: '10:00', end: '11:00' },
  ],
  venues: [{ id: 'V1', name: 'Room, "A"\n東京', capacity: 50, costPerSlot: 500, closedSlotIds: [] }],
  events: [{ id: 'E1', name: 'Talk, "one"\n二', category: 'talk', priority: 5, expectedAttendance: 20, durationSlots: 2, minVolunteers: 1, baseCost: 1000, scheduledSlotId: 'S1', scheduledVenueId: 'V1' }],
  volunteers: [{ id: 'VOL1', name: 'A', availableSlotIds: ['S1', 'S2'] }],
  operatingCosts: { volunteerCostPerSlot: 100, fixedOverhead: 1000 }, updates: [],
};

describe('phase 6 CSV exports', () => {
  it('exports step metadata and full staffing/cost details as valid escaped CSV cells', () => {
    const world = createInitialWorldState(scenario);
    const snapshot = solveScenario(scenario).final;
    const csv = exportScheduleToCsv(world, { ...snapshot, scenarioRevision: 'rev,"one"\n二', rulesVersion: 'rules-6' } as typeof snapshot);
    const rows = parseCsv(csv);
    const headers = rows[0]!;
    expect(rows.filter((row) => row[0] === 'SUMMARY').every((row) => row.length === headers.length)).toBe(true);
    const event = Object.fromEntries(headers.map((header, index) => [header, rows[1]!.at(index)]));
    expect(rows[1]).toHaveLength(headers.length);
    expect(event['Schedule Step']).toBe('0');
    expect(event['Scenario Revision']).toBe('rev,"one"\n二');
    expect(event['Rules Version']).toBe('rules-6');
    expect(event['Event Name']).toBe('Talk, "one"\n二');
    expect(event['Room Name']).toBe('Room, "A"\n東京');
    expect(JSON.parse(event['Attempts JSON']!)).toEqual([]);
    expect(event['Incurred Cost (INR)']).toBe('0');
    const freeStaff = rows.find((row) => row[1] === 'Future Free Staff by Slot (JSON)');
    expect(JSON.parse(freeStaff?.[2] ?? 'null')).toEqual({ S1: [], S2: [] });
  });

  it('exports historical change details plus separate budget accounting rows with signed deltas', () => {
    const snapshot = solveScenario(scenario).final;
    const entry = {
      updateId: 'U,"1"\n東京', eventId: 'E1', action: 'moved_slot' as const,
      from: { slotId: 'S1', slotIds: ['S1', 'S2'], venueId: 'V1', volunteerIds: ['VOL1'] },
      to: { slotId: 'S2', slotIds: ['S2', 'S3'], venueId: 'V1', volunteerIds: ['VOL2'] },
      reasonCode: 'COST_CHANGED' as const, reason: 'cap, "updated"\n理由',
      costBefore: 2000, costAfter: 1500, costDelta: -500,
      statusBefore: 'scheduled' as const, statusAfter: 'scheduled' as const,
      cause: 'venue closed, "urgent"\n更新',
    };
    const csv = exportChangeLogToCsv({ ...snapshot, step: 3, updateSummary: 'Cap reduced, "late"\n更新', scenarioRevision: 'r3', rulesVersion: 'v6', impact: { ...snapshot.impact, overheadDelta: -250, budgetBefore: 1000, budgetAfter: 500, spendDelta: -250 }, changeLog: [entry] } as typeof snapshot);
    const rows = parseCsv(csv);
    const headers = rows[0]!;
    const change = Object.fromEntries(headers.map((header, index) => [header, rows[1]!.at(index)]));
    expect(rows[1]).toHaveLength(headers.length);
    expect(change['Step']).toBe('3');
    expect(change['Scenario Revision']).toBe('r3');
    expect(change['Rules Version']).toBe('v6');
    expect(change['From Volunteer IDs']).toBe('VOL1');
    expect(change['To Volunteer IDs']).toBe('VOL2');
    expect(change['From Slot IDs']).toBe('S1 | S2');
    expect(change['To Slot IDs']).toBe('S2 | S3');
    expect(change['Status Before']).toBe('scheduled');
    expect(change['Status After']).toBe('scheduled');
    expect(change['Reason']).toBe('cap, "updated"\n理由');
    expect(change['Update ID']).toBe('U,"1"\n東京');
    expect(change.Cause).toBe('venue closed, "urgent"\n更新');
    expect(change['Cost Delta (INR)']).toBe('-500');
    expect(rows.some((row) => row.includes('budget_cap') && row.includes('Budget Cap Delta (INR)'))).toBe(true);
    expect(rows.some((row) => row.includes('spend') && row.includes('Total Spend Delta (INR)'))).toBe(true);
    const stepSummary = rows.find((row) => row.includes('summary'))!;
    const summary = Object.fromEntries(headers.map((header, index) => [header, stepSummary.at(index)]));
    expect(summary['Cause']).toBe('Cap reduced, "late"\n更新');
    expect(summary['Row Type']).toBe('summary');
    const overheadOnly = parseCsv(exportChangeLogToCsv({ ...snapshot, changeLog: [], impact: { ...snapshot.impact, overheadDelta: -10, spendDelta: -10 } }));
    expect(overheadOnly.some((row) => row.includes('no_op'))).toBe(false);
    const noOpCsv = parseCsv(exportChangeLogToCsv({ ...snapshot, changeLog: [], impact: { ...snapshot.impact, budgetBefore: snapshot.impact.budgetAfter, overheadDelta: 0, spendDelta: 0 } }));
    expect(noOpCsv.some((row) => row.includes('no_op') && row.includes('No event or financial changes'))).toBe(true);
  });
});
