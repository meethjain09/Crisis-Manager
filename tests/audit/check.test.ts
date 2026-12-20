import { expect, it } from 'vitest';
import { solveScenario } from '../../src/engine';
import type { Scenario } from '../../src/engine/types';
import { fixture } from './fixtures';
import { check } from './check';

function pair(): Scenario {
  const s = fixture(4);
  s.updates = [];
  for (const e of s.events) e.durationSlots = 1;
  return s;
}

it('checks attendance-only changes even when room, staff and cost stay the same', () => {
  const s = fixture(13);
  s.updates = [{ id: 'resize', type: 'ATTENDANCE_CHANGE', atSlotId: null, eventId: 'E', expectedAttendance: 210 }];
  const { snapshots } = solveScenario(s);
  expect(check(s, snapshots)).toEqual([]);
  const log = snapshots[1]!.changeLog[0]!;
  log.attendanceAfter = 200;
  expect(check(s, snapshots)).toContain('1:attendance log:E');
  snapshots[1]!.changeLog = [];
  expect(check(s, snapshots)).toContain('1:reason:E');
});

it('accepts adjacent room and staff bookings and equally valid alternative rooms', () => {
  for (const room of ['R', 'R2']) {
    const s = pair();
    s.venues.push({ ...s.venues[0]!, id: 'R2' });
    s.events[1]!.scheduledSlotId = 'B';
    for (const e of s.events) e.scheduledVenueId = room;
    const { snapshots } = solveScenario(s);
    expect(snapshots[0]!.assignments.map(a => a.venueId)).toEqual([room, room]);
    expect(check(s, snapshots)).toEqual([]);
  }
});

it('detects overlap between unequal slot IDs even when the result says valid', () => {
  const s = pair();
  const result = solveScenario(s);
  s.slots[1]!.start = '09:30';
  expect(check(s, result.snapshots)).toEqual(expect.arrayContaining(['0:room conflict:R', '0:staff conflict:V']));
});

it('rejects invented completion before opening', () => {
  const s = pair();
  const { snapshots } = solveScenario(s);
  snapshots[0]!.assignments[0]!.status = 'completed';
  expect(check(s, snapshots)).toContain('0:status:E1');
});

it('rejects a fabricated move and a log pointing to a different room', () => {
  const s = pair();
  const { snapshots } = solveScenario(s);
  const log = snapshots[0]!.changeLog[0]!;
  log.action = 'moved_venue';
  log.to!.venueId = 'Wrong';
  expect(check(s, snapshots)).toEqual(expect.arrayContaining(['0:action:E1', '0:log placement:E1']));
});

it('rejects a skipped available continuation slot on the same day', () => {
  const s = fixture(10);
  s.updates = [];
  const { snapshots } = solveScenario(s);
  snapshots[0]!.assignments[0]!.slotIds = ['A', 'C'];
  expect(check(s, snapshots)).toContain('0:duration:E');
});

it('does not demand a second cancellation reason for the same missing charge', () => {
  const s = fixture(4);
  s.updates.push({ type: 'BUDGET_CHANGE', atSlotId: 'B', id: 'noop', delta: 0 });
  const { snapshots } = solveScenario(s);
  for (const snap of snapshots.slice(1)) snap.assignments[0]!.cost.total = 0;
  expect(check(s, snapshots)).not.toContain('2:reason:E1');
});

it('rejects changing a completed assignment even when the other room fits', () => {
  const s = pair();
  s.venues.push({ ...s.venues[0]!, id: 'R2' });
  s.updates = [{ type: 'BUDGET_CHANGE', atSlotId: 'B', id: 'freeze', delta: 0 }];
  const { snapshots } = solveScenario(s);
  snapshots[1]!.assignments[0]!.venueId = 'R2';
  expect(check(s, snapshots)).toContain('1:history:E1');
});

it('detects a falsified count of completed events', () => {
  const s = pair();
  const { snapshots } = solveScenario(s);
  snapshots[0]!.impact.eventsCompletedLocked = 1;
  expect(check(s, snapshots)).toContain('0:completed count');
});

it('rejects a missing reason, a one-rupee discrepancy and a wrong idle roster', () => {
  const s = pair();
  const { snapshots } = solveScenario(s);
  const first = snapshots[0]!;
  first.changeLog[0]!.reason = ' ';
  first.totalSpend++;
  first.unassignedVolunteerIds.push('V');
  first.unassignedBySlot.A = ['V'];
  expect(check(s, snapshots)).toEqual(expect.arrayContaining([
    '0:reason:E1', '0:spend', '0:unused volunteers', '0:idle:A',
  ]));
});

it('detects a lost paid slot and a shift cap exceeded after interruption', () => {
  const s = fixture(4);
  const { snapshots } = solveScenario(s);
  const last = snapshots[1]!;
  last.assignments[0]!.cost.total = 0;
  Object.assign(last.assignments[1]!, {
    status: 'scheduled', slotId: 'B', slotIds: ['B', 'C'], venueId: 'R', volunteerIds: ['V'],
  });
  expect(check(s, snapshots)).toEqual(expect.arrayContaining(['1:cost:E1', '1:shift cap:V']));
});

it('checks direct closures without spreading them through a chain of overlaps', () => {
  const s = fixture(1);
  s.slots[2]!.start = '10:00';
  s.events[0]!.allowedSlotIds = ['C'];
  const { snapshots } = solveScenario(s);
  expect(snapshots[0]!.assignments[0]!.slotId).toBe('C');
  expect(check(s, snapshots)).toEqual([]);
  s.venues[0]!.closedSlotIds = ['B'];
  expect(check(s, snapshots)).toContain('0:closed:E');
});

it('checks all sample snapshots without trusting the validity flag', () => {
  for (const n of [2, 11, 12]) {
    const s = fixture(n);
    const { snapshots } = solveScenario(s);
    for (const snap of snapshots) snap.validation.valid = false;
    expect(check(s, snapshots)).toEqual([]);
  }
});

it('counts a started slot once across repeated updates and subsequent rate changes', () => {
  const s = fixture(10);
  s.events[0]!.baseCost = 1000;
  s.updates = [
    { id: 'u1', type: 'BUDGET_CHANGE', delta: 0, atSlotId: 'B' },
    { id: 'u2', type: 'COST_CHANGE', venueId: 'R', costPerSlot: 200, atSlotId: 'B' },
  ];
  const { snapshots } = solveScenario(s);
  snapshots[2]!.assignments[0]!.cost.total = 1300;
  expect(check(s, snapshots)).toContain('2:cost:E');
  Object.assign(snapshots[2]!.assignments[0]!.cost, { venue: 300, total: 1400 });
  expect(check(s, snapshots)).not.toContain('2:cost:E');
  expect(check(s, snapshots.slice(0, 1))).toContain('missing snapshot');
});
