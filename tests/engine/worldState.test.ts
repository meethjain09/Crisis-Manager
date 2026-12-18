import { describe, expect, it } from 'vitest';
import {
  applyUpdateToWorldState,
  computeUnassignedVolunteers,
  createInitialWorldState,
  describeUpdate,
} from '../../src/engine/worldState';
import type { Scenario } from '../../src/engine/types';

function makeScenario(): Scenario {
  return {
    name: 'WorldState Test Festival',
    currency: 'INR',
    budget: 500000,
    slots: [
      { id: 'D1S1', index: 0, day: 1, start: '09:00', end: '11:00' },
      { id: 'D1S2', index: 1, day: 1, start: '11:00', end: '13:00' },
      { id: 'D2S1', index: 2, day: 2, start: '09:00', end: '11:00' },
    ],
    venues: [
      { id: 'V1', name: 'Hall 1', capacity: 220, costPerSlot: 10000, closedSlotIds: [] },
    ],
    events: [
      {
        id: 'E1',
        name: 'Keynote',
        category: 'keynote',
        priority: 10,
        expectedAttendance: 200,
        durationSlots: 1,
        minVolunteers: 2,
        baseCost: 15000,
        speakerId: 'SPK1',
        initialStatus: 'completed',
      },
      {
        id: 'E2',
        name: 'Workshop',
        category: 'workshop',
        priority: 8,
        expectedAttendance: 100,
        durationSlots: 1,
        minVolunteers: 1,
        baseCost: 8000,
      },
    ],
    volunteers: [
      { id: 'VOL1', name: 'Asha', availableSlotIds: ['D1S1', 'D1S2', 'D2S1'] },
      { id: 'VOL2', name: 'Rohan', availableSlotIds: ['D1S1', 'D2S1'] },
    ],
    operatingCosts: { volunteerCostPerSlot: 500, fixedOverhead: 20000 },
    updates: [],
  };
}

describe('worldState', () => {
  it('initializes deep-cloned worldState and tracks initialStatus completed', () => {
    const scenario = makeScenario();
    const w0 = createInitialWorldState(scenario);
    expect(w0.step).toBe(0);
    expect(w0.clockSlotId).toBeNull();
    expect(w0.explicitlyCompletedIds.has('E1')).toBe(true);
    expect(w0.eventOrder).toEqual(['E1', 'E2']);
  });

  it('advances clock monotonically and never moves backward', () => {
    const w0 = createInitialWorldState(makeScenario());
    const w1 = applyUpdateToWorldState(w0, {
      id: 'U1',
      type: 'VENUE_CLOSE',
      atSlotId: 'D1S2',
      venueIds: ['V1'],
    });
    expect(w1.clockSlotId).toBe('D1S2');
    expect(w0.clockSlotId).toBeNull();

    const w2 = applyUpdateToWorldState(w1, {
      id: 'U2',
      type: 'SPONSOR_WITHDRAW',
      atSlotId: null,
      amount: 10000,
    });
    expect(w2.clockSlotId).toBe('D1S2');

    const w3 = applyUpdateToWorldState(w2, {
      id: 'U3',
      type: 'SPONSOR_WITHDRAW',
      atSlotId: 'D1S1',
      amount: 5000,
    });
    expect(w3.clockSlotId).toBe('D1S2');
  });

  it('handles SPEAKER_CANCEL (full vs partial) and EVENT_CANCEL', () => {
    const w0 = createInitialWorldState(makeScenario());
    const w1 = applyUpdateToWorldState(w0, {
      id: 'U1',
      type: 'SPEAKER_CANCEL',
      atSlotId: 'D1S2',
      speakerId: 'SPK1',
      slotIds: ['D1S2'],
    });
    expect(w1.cancelledSpeakers.has('SPK1')).toBe(false);
    expect(w1.speakerUnavailableSlots.get('SPK1')?.has('D1S2')).toBe(true);

    const w2 = applyUpdateToWorldState(w1, {
      id: 'U2',
      type: 'SPEAKER_CANCEL',
      atSlotId: 'D1S2',
      speakerId: 'SPK1',
    });
    expect(w2.cancelledSpeakers.has('SPK1')).toBe(true);

    const w3 = applyUpdateToWorldState(w2, {
      id: 'U3',
      type: 'EVENT_CANCEL',
      atSlotId: 'D2S1',
      eventId: 'E2',
      completedEventIds: ['E2'],
    });
    expect(w3.cancelledEventIds.has('E2')).toBe(true);
    expect(w3.explicitlyCompletedIds.has('E2')).toBe(true);
  });

  it('handles VENUE_CLOSE, SPONSOR_WITHDRAW, BUDGET_CHANGE, and VOLUNTEER_UNAVAILABLE', () => {
    const w0 = createInitialWorldState(makeScenario());
    const w1 = applyUpdateToWorldState(w0, {
      id: 'U1',
      type: 'SPONSOR_WITHDRAW',
      atSlotId: 'D1S2',
      percent: 30,
    });
    expect(w1.budget).toBe(350000);

    const w2 = applyUpdateToWorldState(w1, {
      id: 'U2',
      type: 'SPONSOR_WITHDRAW',
      atSlotId: 'D1S2',
      amount: 50000,
    });
    expect(w2.budget).toBe(300000);

    const w3 = applyUpdateToWorldState(w2, {
      id: 'U3',
      type: 'BUDGET_CHANGE',
      atSlotId: 'D1S2',
      delta: 25000,
    });
    expect(w3.budget).toBe(325000);

    const w4 = applyUpdateToWorldState(w3, {
      id: 'U4',
      type: 'VENUE_CLOSE',
      atSlotId: 'D1S2',
      venueIds: ['V1'],
    });
    expect(w4.venues.get('V1')?.closedSlotIds).toEqual(['D1S2', 'D2S1']);
    expect(w0.venues.get('V1')?.closedSlotIds).toEqual([]);

    const w5 = applyUpdateToWorldState(w4, {
      id: 'U5',
      type: 'VOLUNTEER_UNAVAILABLE',
      atSlotId: 'D2S1',
      volunteerIds: ['VOL1'],
    });
    expect(w5.volunteers.get('VOL1')?.availableSlotIds).toEqual(['D1S1', 'D1S2']);
  });

  it('handles ATTENDANCE_CHANGE, VENUE_ADD, COST_CHANGE, EVENT_ADD, and describeUpdate', () => {
    const w0 = createInitialWorldState(makeScenario());
    const w1 = applyUpdateToWorldState(w0, {
      id: 'U1',
      type: 'ATTENDANCE_CHANGE',
      atSlotId: null,
      eventId: 'E2',
      expectedAttendance: 150,
    });
    expect(w1.events.get('E2')?.expectedAttendance).toBe(150);

    const w2 = applyUpdateToWorldState(w1, {
      id: 'U2',
      type: 'VENUE_ADD',
      atSlotId: null,
      venue: { id: 'V2', name: 'Annex', capacity: 80, costPerSlot: 2000, closedSlotIds: [] },
    });
    expect(w2.venues.has('V2')).toBe(true);

    const w3 = applyUpdateToWorldState(w2, {
      id: 'U3',
      type: 'COST_CHANGE',
      atSlotId: null,
      eventId: 'E2',
      venueId: 'V1',
      baseCost: 9000,
      costPerSlot: 11000,
      volunteerCostPerSlot: 600,
      fixedOverhead: 25000,
    });
    expect(w3.events.get('E2')?.baseCost).toBe(9000);
    expect(w3.venues.get('V1')?.costPerSlot).toBe(11000);
    expect(w3.operatingCosts).toEqual({ volunteerCostPerSlot: 600, fixedOverhead: 25000 });

    const w4 = applyUpdateToWorldState(w3, {
      id: 'U4',
      type: 'EVENT_ADD',
      atSlotId: null,
      event: {
        id: 'E3',
        name: 'Bonus Panel',
        category: 'talk',
        priority: 5,
        expectedAttendance: 60,
        durationSlots: 1,
        minVolunteers: 1,
        baseCost: 3000,
      },
    });
    expect(w4.eventOrder).toEqual(['E1', 'E2', 'E3']);
    expect(describeUpdate({ id: 'U9', type: 'VENUE_CLOSE', atSlotId: 'D1S2', venueIds: ['V1'] })).toContain('U9 (at D1S2)');
  });

  it('computes full-fest and per-slot unassigned volunteers', () => {
    const w0 = createInitialWorldState(makeScenario());
    const result = computeUnassignedVolunteers(w0, [
      { status: 'scheduled', slotIds: ['D1S1'], volunteerIds: ['VOL1'] },
      { status: 'cancelled', slotIds: ['D1S2'], volunteerIds: ['VOL2'] },
    ]);
    expect(result.unassignedVolunteerIds).toEqual(['VOL2']);
    expect(result.unassignedBySlot['D1S1']).toEqual(['VOL2']);
    expect(result.unassignedBySlot['D1S2']).toEqual(['VOL1']);
    expect(result.unassignedBySlot['D2S1']).toEqual(['VOL1', 'VOL2']);
  });
});
