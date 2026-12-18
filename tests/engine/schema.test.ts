import { describe, expect, it } from 'vitest';
import { parseScenarioStrict, safeParseScenarioStrict } from '../../src/engine/schema';
import type { Scenario } from '../../src/engine/types';

function makeValidScenario(): Scenario {
  return {
    name: 'Minimal Valid Festival',
    currency: 'INR',
    budget: 500000,
    slots: [
      { id: 'D1S1', index: 0, day: 1, start: '09:00', end: '11:00' },
      { id: 'D1S2', index: 1, day: 1, start: '11:00', end: '13:00' },
      { id: 'D2S1', index: 2, day: 2, start: '09:00', end: '11:00' },
    ],
    venues: [
      { id: 'V1', name: 'Main Hall', capacity: 220, costPerSlot: 10000, closedSlotIds: [] },
      { id: 'V2', name: 'Room B', capacity: 120, costPerSlot: 5000, closedSlotIds: ['D2S1'] },
    ],
    events: [
      {
        id: 'E1',
        name: 'AI Workshop',
        category: 'workshop',
        priority: 9,
        expectedAttendance: 200,
        durationSlots: 1,
        minVolunteers: 2,
        baseCost: 15000,
        speakerId: 'SPK1',
        scheduledSlotId: 'D1S1',
        scheduledVenueId: 'V1',
        allowedSlotIds: ['D1S1', 'D1S2'],
      },
    ],
    volunteers: [
      { id: 'VOL1', name: 'Asha', availableSlotIds: ['D1S1', 'D1S2'], maxSlots: 2 },
      { id: 'VOL2', name: 'Rohan', availableSlotIds: ['D1S1', 'D2S1'] },
    ],
    operatingCosts: {
      volunteerCostPerSlot: 500,
      fixedOverhead: 20000,
    },
    updates: [
      { id: 'U1', type: 'SPEAKER_CANCEL', atSlotId: 'D1S1', speakerId: 'SPK1' },
      { id: 'U2', type: 'VENUE_CLOSE', atSlotId: 'D1S2', venueIds: ['V1'] },
      { id: 'U3', type: 'SPONSOR_WITHDRAW', atSlotId: null, percent: 30 },
      { id: 'U4', type: 'SPONSOR_WITHDRAW', atSlotId: 'D2S1', amount: 50000 },
    ],
  };
}

describe('ScenarioSchema', () => {
  it('accepts a valid minimal scenario with supported updates', () => {
    const scenario = makeValidScenario();
    const parsed = parseScenarioStrict(scenario);
    expect(parsed.name).toBe('Minimal Valid Festival');
    expect(parsed.updates).toHaveLength(4);
  });

  it('rejects duplicate slot, venue, or event IDs', () => {
    const dupSlot = makeValidScenario();
    dupSlot.slots.push({ id: 'D1S1', index: 3, day: 2, start: '11:00', end: '13:00' });
    expect(safeParseScenarioStrict(dupSlot).success).toBe(false);

    const dupVenue = makeValidScenario();
    dupVenue.venues.push({ id: 'V1', name: 'Dup', capacity: 50, costPerSlot: 1000, closedSlotIds: [] });
    expect(safeParseScenarioStrict(dupVenue).success).toBe(false);

    const dupEvent = makeValidScenario();
    dupEvent.events.push({ ...dupEvent.events[0]!, name: 'Dup Event' });
    expect(safeParseScenarioStrict(dupEvent).success).toBe(false);
  });

  it('rejects non-contiguous slot indices or decreasing day order', () => {
    const gap = makeValidScenario();
    gap.slots[2] = { ...gap.slots[2]!, index: 3 };
    expect(safeParseScenarioStrict(gap).success).toBe(false);

    const badDay = makeValidScenario();
    badDay.slots[0] = { ...badDay.slots[0]!, day: 2 };
    badDay.slots[1] = { ...badDay.slots[1]!, day: 1 };
    expect(safeParseScenarioStrict(badDay).success).toBe(false);
  });

  it('rejects SPEAKER_CANCEL without speakerId/eventId and SPONSOR_WITHDRAW without amount/percent', () => {
    const badSpeaker = makeValidScenario();
    badSpeaker.updates = [{ id: 'U1', type: 'SPEAKER_CANCEL', atSlotId: 'D1S1' }];
    expect(() => parseScenarioStrict(badSpeaker)).toThrow(/SPEAKER_CANCEL/);

    const badSponsor = makeValidScenario();
    badSponsor.updates = [{ id: 'U1', type: 'SPONSOR_WITHDRAW', atSlotId: null }];
    expect(() => parseScenarioStrict(badSponsor)).toThrow(/SPONSOR_WITHDRAW/);
  });

  it('rejects unknown SlotId referenced in Update.atSlotId or Volunteer.availableSlotIds', () => {
    const badUpdateSlot = makeValidScenario();
    badUpdateSlot.updates = [
      { id: 'U1', type: 'SPONSOR_WITHDRAW', atSlotId: 'NO_SUCH_SLOT', amount: 1000 },
    ];
    expect(safeParseScenarioStrict(badUpdateSlot).success).toBe(false);

    const badVolSlot = makeValidScenario();
    badVolSlot.volunteers[0] = { ...badVolSlot.volunteers[0]!, availableSlotIds: ['GHOST_SLOT'] };
    expect(safeParseScenarioStrict(badVolSlot).success).toBe(false);

    const badNestedUpdateSlot = makeValidScenario();
    badNestedUpdateSlot.updates = [
      { id: 'U1', type: 'VENUE_CLOSE', atSlotId: 'D1S1', venueIds: ['V1'], slotIds: ['GHOST_SLOT'] },
    ];
    expect(safeParseScenarioStrict(badNestedUpdateSlot).success).toBe(false);
  });
});
