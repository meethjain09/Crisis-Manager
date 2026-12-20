import { describe, expect, it } from 'vitest';
import { normalizeScenarioInput, parseInrAmount } from '../../src/engine/normalize';
import { buildInitialPlan } from '../../src/engine/planner';
import { ScenarioInputError } from '../../src/engine/sanitize';

describe('normalizeScenarioInput & parseInrAmount', () => {
  it('parses Indian currency strings and shorthand suffixes', () => {
    expect(parseInrAmount('3.5 lakh')).toBe(350000);
    expect(parseInrAmount('INR 5,00,000')).toBe(500000);
    expect(parseInrAmount('₹45k')).toBe(45000);
    expect(parseInrAmount('1.2 cr')).toBe(12000000);
    expect(parseInrAmount(250000)).toBe(250000);
    expect(parseInrAmount('not-a-number')).toBeUndefined();
  });

  it('normalizes aliased judge JSON, strips XSS, emits warnings, and solves cleanly at Step 0', () => {
    const judgeJson = JSON.stringify({
      title: 'Judge <script>alert(1)</script> Festival',
      availableBudget: '3.5 lakh',
      timetable: [
        { id: 'S1', day: 1, start: '09:00', end: '11:00' },
        { id: 'S2', day: 1, start: '11:00', end: '13:00' },
      ],
      rooms: [
        { id: 'R1', name: 'Hall 220', seats: 220, cost: '₹8k' },
        { id: 'R2', name: 'Room 120', seats: 120, cost: '₹4k' },
      ],
      sessions: [
        {
          id: 'EV1',
          name: 'AI Lab',
          category: 'Workshop',
          weight: 90,
          attendees: 200,
          duration: 1,
          minStaff: 2,
          cost: '₹15k',
          slot: 'S1',
          room: 'R1',
        },
      ],
      staff: [
        { id: 'V1', name: 'Asha' },
        { id: 'V2', name: 'Rohan' },
      ],
      costs: { volunteerCostPerSlot: 250, fixedOverhead: '10k' },
      disruptions: [
        {
          type: 'venue_closure',
          atSlot: 'S2',
          venueId: 'R2',
          description: '<img src=x onerror=alert(1)>Water leak',
        },
        {
          type: 'budget_drop',
          atSlot: 'S2',
          percent: '30%',
        },
      ],
    });

    const { scenario, warnings } = normalizeScenarioInput(judgeJson);
    expect(scenario.name).toBe('Judge Festival');
    expect(scenario.budget).toBe(350000);
    expect(scenario.events.at(0)?.priority).toBe(9);
    expect(scenario.updates.at(0)?.type).toBe('VENUE_CLOSE');
    expect(scenario.updates.at(0)?.description).toBe('Water leak');
    expect(scenario.updates.at(1)?.type).toBe('SPONSOR_WITHDRAW');
    expect(warnings.length).toBeGreaterThan(5);

    const { snapshot } = buildInitialPlan(scenario);
    expect(snapshot.validation.valid).toBe(true);
  });

  it('rejects disguised HTML/SVG payloads with ScenarioInputError DISGUISED_MARKUP', () => {
    try {
      normalizeScenarioInput('<svg onload="alert(1)"></svg>');
      throw new Error('Expected DISGUISED_MARKUP');
    } catch (err) {
      expect(err).toBeInstanceOf(ScenarioInputError);
      expect((err as ScenarioInputError).code).toBe('DISGUISED_MARKUP');
    }
  });

  it('supports judge aliases totalBudget, root overhead/staffRate, newAttendance, budget_grant, and SPONSOR_WITHDRAW newBudget while rejecting empty SPONSOR_WITHDRAW', () => {
    const { scenario, warnings } = normalizeScenarioInput({
      title: 'Judge Aliases Extended',
      totalBudget: '5 lakh',
      overhead: '20,000',
      staffRate: 250,
      timetable: [
        { id: 'S1', day: 1, start: '09:00', end: '11:00' },
        { id: 'S2', day: 1, start: '11:00', end: '13:00' },
      ],
      rooms: [{ id: 'R1', name: 'Main', seats: 300, cost: 8000 }],
      events: [{ id: 'E1', name: 'Talk', attendance: 150, minStaff: 1, cost: 10000, slot: 'S2', room: 'R1' }],
      volunteers: [{ id: 'V1', shifts: ['S1', 'S2'] }],
      disruptions: [
        { id: 'U1', atSlotId: 'S2', type: 'SPONSOR_WITHDRAW', newBudget: '3.5 lakh' },
        { id: 'U2', atSlotId: 'S2', type: 'ATTENDANCE_CHANGE', eventId: 'E1', newAttendance: 220 },
        { id: 'U3', atSlotId: 'S2', type: 'budget_grant', delta: 25000 },
      ],
    });
    expect(scenario.budget).toBe(500000);
    expect(scenario.operatingCosts).toEqual({ volunteerCostPerSlot: 250, fixedOverhead: 20000 });
    expect(scenario.updates.at(0)).toMatchObject({ type: 'BUDGET_CHANGE', newBudget: 350000 });
    expect(scenario.updates.at(1)).toMatchObject({ type: 'ATTENDANCE_CHANGE', expectedAttendance: 220 });
    expect(scenario.updates.at(2)).toMatchObject({ type: 'BUDGET_CHANGE', delta: 25000 });
    expect(warnings.some((w) => w.includes('SPONSOR_WITHDRAW with newBudget'))).toBe(true);

    expect(() =>
      normalizeScenarioInput({
        name: 'Empty Withdraw',
        budget: 100000,
        slots: [{ id: 'S1', day: 1, start: '09:00', end: '11:00' }],
        venues: [{ id: 'V1', name: 'V1', capacity: 100, costPerSlot: 1000, closedSlotIds: [] }],
        events: [{ id: 'E1', name: 'E1', expectedAttendance: 50, minVolunteers: 0, baseCost: 1000 }],
        volunteers: [],
        operatingCosts: { volunteerCostPerSlot: 0, fixedOverhead: 0 },
        updates: [{ id: 'U1', atSlotId: 'S1', type: 'SPONSOR_WITHDRAW' }],
      }),
    ).toThrow(/SPONSOR_WITHDRAW/);
  });
});
