import { expect, it } from 'vitest';
import { solveScenario, type Scenario } from '../../src/engine';

type Assignment = {
  eventId: string;
  status: string;
  slotId?: string;
  venueId?: string;
  volunteerIds: string[];
  cost: { total: number };
};
type Score = [number, number, number, number];

const slots = ['A', 'B', 'C'];
const rooms = ['R0', 'R1', 'R2'];
const volunteers = ['V0', 'V1', 'V2'];
const capacities = [100, 170, 250];

function popcount(value: number): number {
  let count = 0;
  for (; value !== 0; value &= value - 1) count++;
  return count;
}

function compareScores(a: Score, b: Score): number {
  for (let index = 0; index < a.length; index++) {
    const left = a.at(index)!;
    const right = b.at(index)!;
    if (left !== right) return left > right ? 1 : -1;
  }
  return 0;
}

function scoreAssignments(assignments: Assignment[], events: Scenario['events'], previous?: Assignment[]): Score {
  let count = 0;
  let priority = 0;
  let spend = 0;
  let changes = 0;
  for (const event of events) {
    const current = assignments.find(assignment => assignment.eventId === event.id);
    const old = previous?.find(assignment => assignment.eventId === event.id);
    if (previous && (!old || (old.status === 'cancelled') !== (current?.status === 'cancelled') ||
      (current?.status !== 'cancelled' && old &&
        (old.slotId !== current?.slotId || old.venueId !== current?.venueId ||
          old.volunteerIds.join('|') !== current?.volunteerIds.join('|'))))) changes++;
    if (!current || current.status === 'cancelled') continue;
    count++;
    priority += event.priority;
    spend += current.cost.total;
  }
  return [count, priority, -spend, -changes];
}

// Complete enumeration for one-slot events on three slots, rooms, and volunteers.
function oracle(
  events: Scenario['events'],
  budget: number,
  closedRooms: Set<string>,
  availability: Map<string, number>,
  maxSlots: number[],
  roomRates: number[],
  previous?: Assignment[],
): { score: Score; spend: number } {
  let bestScore: Score = [-1, -1, -Infinity, -Infinity];
  let bestSpend = Infinity;
  const current: Assignment[] = [];

  const visit = (eventIndex: number, roomMask: number, volunteerMask: number, spend: number): void => {
    if (spend > budget) return;
    if (eventIndex === events.length) {
      const score = scoreAssignments(current, events, previous);
      if (compareScores(score, bestScore) > 0) {
        bestScore = score;
        bestSpend = spend;
      }
      return;
    }
    const retained = current.filter(assignment => assignment.status !== 'cancelled').length;
    if (retained + events.length - eventIndex < bestScore.at(0)!) return;

    const event = events.at(eventIndex)!;
    if (event.speakerId === 'CANCELLED') {
      current.push({ eventId: event.id, status: 'cancelled', volunteerIds: [], cost: { total: 0 } });
      visit(eventIndex + 1, roomMask, volunteerMask, spend);
      current.pop();
      return;
    }

    for (let slotIndex = 0; slotIndex < slots.length; slotIndex++) {
      const slot = slots.at(slotIndex)!;
      if (!((availability.get(event.id) ?? 0) & (1 << slotIndex))) continue;
      for (let roomIndex = 0; roomIndex < rooms.length; roomIndex++) {
        const room = rooms.at(roomIndex)!;
        const roomBit = 1 << (slotIndex * rooms.length + roomIndex);
        if ((roomMask & roomBit) || closedRooms.has(`${room}:${slot}`) || capacities.at(roomIndex)! < event.expectedAttendance) continue;
        for (let volunteerIndex = 0; volunteerIndex < volunteers.length; volunteerIndex++) {
          const volunteer = volunteers.at(volunteerIndex)!;
          const volunteerBit = 1 << (slotIndex * volunteers.length + volunteerIndex);
          const usedShifts = popcount(volunteerMask & (1 << volunteerIndex) | volunteerMask & (1 << (volunteers.length + volunteerIndex)) | volunteerMask & (1 << (2 * volunteers.length + volunteerIndex)));
          if ((volunteerMask & volunteerBit) || !((availability.get(`staff:${volunteer}`) ?? 0) & (1 << slotIndex)) || usedShifts >= maxSlots.at(volunteerIndex)!) continue;
          const cost = event.baseCost + roomRates.at(roomIndex)! + 50;
          current.push({ eventId: event.id, status: 'scheduled', slotId: slot, venueId: room, volunteerIds: [volunteer], cost: { total: cost } });
          visit(eventIndex + 1, roomMask | roomBit, volunteerMask | volunteerBit, spend + cost);
          current.pop();
        }
      }
    }
    current.push({ eventId: event.id, status: 'cancelled', volunteerIds: [], cost: { total: 0 } });
    visit(eventIndex + 1, roomMask, volunteerMask, spend);
    current.pop();
  };

  visit(0, 0, 0, 0);
  return { score: bestScore, spend: bestSpend };
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function generatedScenario(seed: number): Scenario {
  const random = seededRandom(seed);
  const pick = (limit: number) => Math.floor(random() * limit);
  const events = Array.from({ length: 6 }, (_, index) => ({
    id: `E${index}`,
    name: `E${index}`,
    category: 'workshop',
    priority: 5,
    expectedAttendance: [60, 120, 210].at(pick(3))!,
    durationSlots: 1,
    minVolunteers: 1,
    baseCost: 500 + pick(2500),
    speakerId: index === 5 ? 'P5' : `P${index}`,
    allowedSlotIds: slots.filter(() => random() < 0.78),
  }));
  for (const event of events) if (!event.allowedSlotIds.length) event.allowedSlotIds.push(slots.at(pick(3))!);
  const staff = volunteers.map(id => ({
    id,
    name: id,
    availableSlotIds: slots.filter(() => random() < 0.78),
    maxSlots: 1 + pick(3),
  }));
  for (const volunteer of staff) if (!volunteer.availableSlotIds.length) volunteer.availableSlotIds.push(slots.at(pick(3))!);
  const budget = 6500 + pick(9500);

  return {
    name: `seed-${seed}`,
    currency: 'INR',
    budget,
    slots: slots.map((id, index) => ({
      id,
      index,
      day: 1,
      start: `${String(9 + index).padStart(2, '0')}:00`,
      end: `${String(10 + index).padStart(2, '0')}:00`,
    })),
    venues: rooms.map((id, index) => ({
      id,
      name: id,
      capacity: capacities.at(index)!,
      costPerSlot: [500, 1500, 1500].at(index)!,
      closedSlotIds: [],
    })),
    events,
    volunteers: staff,
    operatingCosts: { volunteerCostPerSlot: 50, fixedOverhead: 0 },
    updates: [
      { id: 'cancel', atSlotId: null, type: 'SPEAKER_CANCEL', speakerId: 'P5' },
      { id: 'close', atSlotId: null, type: 'VENUE_CLOSE', venueIds: ['R0', 'R2'] },
      { id: 'cut', atSlotId: null, type: 'SPONSOR_WITHDRAW', percent: 30 },
    ],
  } as Scenario;
}

it('matches an independent exhaustive bit-mask oracle over 500 seeded four-snapshot problems', () => {
  const divergences: string[] = [];
  for (let seed = 1; seed <= 500; seed++) {
    const scenario = generatedScenario(seed);
    const result = solveScenario(scenario);
    let budget = scenario.budget;
    const closedRooms = new Set<string>();
    const snapshots = [0, 1, 2, 3].map(index => result.snapshots.at(index)!);

    for (let step = 0; step < 4; step++) {
      if (step === 1) scenario.events.find(event => event.id === 'E5')!.speakerId = 'CANCELLED';
      if (step === 2) for (const room of ['R0', 'R2']) for (const slot of slots) closedRooms.add(`${room}:${slot}`);
      if (step === 3) budget -= Math.round(budget * 0.3);
      const snapshot = snapshots.at(step)!;
      const previous = step ? snapshots.at(step - 1)!.assignments as Assignment[] : undefined;
      const actual = scoreAssignments(snapshot.assignments as Assignment[], scenario.events, previous);
      const availability = new Map<string, number>();
      for (const event of scenario.events) {
        availability.set(event.id, (event.allowedSlotIds ?? []).reduce((mask, id) => mask | (1 << slots.indexOf(id)), 0));
      }
      for (const volunteer of scenario.volunteers) {
        availability.set(`staff:${volunteer.id}`, volunteer.availableSlotIds.reduce((mask, id) => mask | (1 << slots.indexOf(id)), 0));
      }
      const expected = oracle(
        scenario.events,
        budget,
        closedRooms,
        availability,
        scenario.volunteers.map(volunteer => volunteer.maxSlots ?? 3),
        scenario.venues.map(venue => venue.costPerSlot),
        previous,
      );
      if (!snapshot.validation.valid || snapshot.totalSpend !== expected.spend || compareScores(actual, expected.score) !== 0) {
        divergences.push(`seed=${seed} step=${step} valid=${snapshot.validation.valid} actual=${actual.join('/')} oracle=${expected.score.join('/')} spend=${snapshot.totalSpend}/${expected.spend}`);
      }
    }
  }
  expect(divergences.slice(0, 20), `first oracle divergences (total ${divergences.length})`).toEqual([]);
}, 120_000);
