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
});
