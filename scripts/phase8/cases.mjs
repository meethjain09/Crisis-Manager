import assert from 'node:assert/strict';

const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
function make(round, f, k) {
  const name = 'R' + round + '-' + (k < 10 ? 'Q' : 'L') + '-' + f + '-' + k;
  let seed = 92843 * round + 137 * f + 101 * k;
  const roll = (n) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * n);
  };
  const count = round === 1 ? 6 : 5;
  const slots = list(count, (i) => {
    const h = round === 1 ? 9 + i : 10 + 2 * (i % 3);
    return {
      id: 'T' + i,
      index: i,
      day: round === 1 ? 1 : 1 + Math.floor(i / 3),
      start: String(h).padStart(2, '0') + ':00',
      end: h + 1 + ':00',
    };
  });
  const venues = list(10, (i) => ({
    id: 'R' + i,
    name: 'Hall ' + i,
    capacity: [70, 90, 110, 120, 145, 180, 195, 220, 300, 450].at(i),
    costPerSlot: 200 + 100 * roll(15) + i * 100,
    closedSlotIds: [],
  }));
  const volunteers = list(50, (i) => ({
    id: 'V' + i,
    name: 'Crew ' + i,
    availableSlotIds: slots
      .filter((_, t) => (round === 1 ? (i + t) % 4 !== 0 : i % 2 === t % 2 || i < 12))
      .map((t) => t.id),
    maxSlots: count,
    skills: ['host'],
  }));
  const events = list(30, (i) => {
    const t = i % count,
      j = Math.floor(i / count);
    return {
      id: 'E' + i,
      name: 'Session ' + i,
      category: 'workshop',
      scheduledSlotId: 'T' + t,
      allowedSlotIds: ['T' + t],
      priority: 1 + roll(10),
      baseCost: 6300 + roll(69) * 100,
      expectedAttendance: [55, 80, 105, 115, 145, 175].at(j) + roll(5),
      minVolunteers: 1 + roll(3),
      durationSlots: 1,
      speakerId: 'P' + i,
      ...(f === 1 ? { requiredSkills: ['host'] } : {}),
    };
  });
  const last = events.at(-1);
  last.expectedAttendance = 200;
  const speaker = { type: 'SPEAKER_CANCEL', speakerId: 'P' + (count + 3), atSlotId: 'T1' };
  const closure = { type: 'VENUE_CLOSE', venueIds: ['R' + roll(5), 'R' + (5 + roll(5))], atSlotId: 'T2' };
  const cut = { type: 'SPONSOR_WITHDRAW', percent: 30 + roll(16), atSlotId: 'T2' };
  let updates = [speaker, closure, cut];
  if (f === 1) {
    closure.slotIds = ['T2', 'T3'];
    updates.push({ type: 'VOLUNTEER_UNAVAILABLE', volunteerIds: ['V1', 'V3', 'V5'], atSlotId: 'T3' });
  }
  if (f === 2) {
    updates = [
      speaker,
      { type: 'COST_CHANGE', fixedOverhead: 40000 + roll(10) * 1000, atSlotId: 'T2' },
      closure,
      cut,
      { type: 'BUDGET_CHANGE', delta: 28000, atSlotId: 'T2' },
    ];
  }
  if (f === 3) {
    closure.venueIds = ['R8', 'R9'];
    if (k % 2) venues[7].closedSlotIds = [last.scheduledSlotId];
    updates = [speaker, cut, closure, { type: 'BUDGET_CHANGE', delta: 45000, atSlotId: 'T2' }];
  }
  if (f === 4) {
    events.reverse();
    updates = [
      closure,
      speaker,
      { type: 'ATTENDANCE_CHANGE', eventId: 'E28', expectedAttendance: 210 + roll(200), atSlotId: 'T2' },
      cut,
    ];
    speaker.atSlotId = 'T2';
  }
  const raw = {
    name,
    currency: 'INR',
    totalAttendees: 5000,
    budget: 500000,
    events,
    venues,
    volunteers,
    slots,
    operatingCosts: { fixedOverhead: 25000, volunteerCostPerSlot: 200 },
    updates: updates.map((u, i) => ({ ...u, id: 'U' + (i + 1) })),
  };
  if (f === 4) {
    const { budget, venues, updates, ...rest } = raw;
    assert.equal(budget, 500000);
    return { ...rest, availableBudget: '5 lakh', rooms: venues, disruptions: updates };
  }
  return raw;
}
export const cases = [];
for (const r of [1, 2]) for (let f = 0; f < 5; f++) for (let k = 0; k < 14; k++) cases.push(make(r, f, k));
