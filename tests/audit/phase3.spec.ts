import { expect, it } from 'vitest';
import {
  buildStepWorlds, createInitialWorldState, normalizeScenarioInput, solveScenario, validateSnapshot,
  type Scenario, type Update,
} from '../../src/engine';
import { check } from './check';
import { fixture } from './fixtures';

function single() {
  const s = fixture(2);
  s.updates = [];
  s.events[0]!.speakerId = 'P';
  return s;
}

it.each([1, 2, 3])('blocks overlapping venue in case %i without closing an adjacent slot', n => {
  const s = fixture(n);
  s.slots[2]!.start = '10:00'; // A overlaps B, B overlaps C, A ends when C starts.
  const result = solveScenario(s);
  expect(result.final.assignments[0]!.status).toBe('cancelled');
  expect(check(s, result.snapshots)).toEqual([]);
  s.events[0]!.allowedSlotIds = ['C'];
  s.updates.push({ type: 'BUDGET_CHANGE', id: 'again', atSlotId: null, delta: 0 });
  expect(solveScenario(s).final.assignments[0]!.slotId).toBe('C');
});

const outages: Extract<Update, { slotIds?: string[] }>[] = [
  { type: 'VENUE_CLOSE', venueIds: ['R'], slotIds: ['A'], atSlotId: 'C', id: 'venue' },
  { type: 'SPEAKER_CANCEL', speakerId: 'P', slotIds: ['A'], atSlotId: 'C', id: 'speaker' },
  { type: 'VOLUNTEER_UNAVAILABLE', volunteerIds: ['V'], slotIds: ['A'], atSlotId: 'C', id: 'staff' },
];
it.each(outages)('ignores a finished $id outage even if it intersected a running booking', update => {
  const s = single();
  s.slots[2]!.start = '10:00';
  s.updates = [update];
  const result = solveScenario(s);
  expect(result.final.assignments[0]!.status).toBe('in_progress');
  expect(check(s, result.snapshots)).toEqual([]);
});

it.each(outages)('applies a live $id outage on the second occupied slot', update => {
  const s = single();
  Object.assign(s.events[0]!, { allowedSlotIds: ['A'], durationSlots: 2 });
  s.updates = [{ ...update, atSlotId: 'B', slotIds: ['C'] }];
  expect(solveScenario(s).final.assignments[0]!.status).toBe('cancelled');
});

it('discloses timetable breaks between occupied slots', () => {
  const s = single();
  Object.assign(s.events[0]!, { allowedSlotIds: ['A'], durationSlots: 2 });
  const { final } = solveScenario(s);
  expect(final.assignments[0]!.slotIds).toEqual(['A', 'C']);
  expect(final.changeLog[0]!.reason).toMatch(/break.*10:00.*11:00/i);
});

it.each(['future', 'running', 'cancelled'])('denies unsupported completion of a %s event', kind => {
  const s = single();
  if (kind === 'cancelled') s.volunteers = [];
  if (kind === 'running') s.events[0]!.allowedSlotIds = ['A'];
  s.updates = [{ type: 'BUDGET_CHANGE', id: 'claim', delta: 0, atSlotId: 'B', completedEventIds: ['E'] }];
  const { final } = solveScenario(s);
  expect(final.impact.eventsCompletedLocked).toBe(0);
  expect(final.validation.violations).toContainEqual(expect.objectContaining({ eventId: 'E', code: 'LOCKED_CHANGED' }));
});

it('rejects incomplete history on both direct solve and import', () => {
  expect(() => normalizeScenarioInput(fixture(6))).toThrow(/scheduledVenueId/);
  expect(() => solveScenario(fixture(6))).toThrow(/scheduledVenueId/);
  const corrected = fixture(6);
  corrected.events[0]!.scheduledVenueId = 'R';
  expect(check(fixture(6), solveScenario(corrected).snapshots)).toContain('0:history:E');
});

it('uses the edited timetable when an organizer revises a slot in place', () => {
  const s = single();
  Object.assign(s.events[0]!, { durationSlots: 2, allowedSlotIds: ['A'] });
  expect(solveScenario(s).final.assignments[0]!.slotIds).toEqual(['A', 'C']);
  s.slots[0]!.end = '09:30';
  expect(solveScenario(s).final.assignments[0]!.slotIds).toEqual(['A', 'B']);
});

it('does not validate an upcoming assignment with a fabricated lock', () => {
  const s = single();
  const snap = solveScenario(s).final;
  snap.assignments[0]!.locked = true;
  snap.changeLog[0]!.action = 'locked';
  snap.lockedSpend = snap.totalSpend;
  expect(validateSnapshot(createInitialWorldState(s), snap).valid).toBe(false);
});

it('does not report an eligible replacement as busy after a mid-slot interruption', () => {
  const s = single();
  s.events[0]!.allowedSlotIds = ['A'];
  s.updates = [{ type: 'EVENT_CANCEL', eventId: 'E', atSlotId: 'B', id: 'stop' }];
  const result = solveScenario(s);
  expect(result.final.unassignedBySlot.B).toEqual(['V']);
  expect(result.final.unassignedVolunteerIds).toEqual([]);
  expect(result.final.unassignedBySlot.A).toEqual([]);
  expect(check(s, result.snapshots)).not.toContain('1:idle:B');
  s.updates.push({ type: 'BUDGET_CHANGE', id: 'later', atSlotId: 'C', delta: 0 });
  expect(solveScenario(s).final.unassignedBySlot.B).toEqual(['V']);
});

function history(): Scenario {
  const s = single();
  Object.assign(s.events[0]!, { initialStatus: 'completed', scheduledSlotId: 'B', scheduledVenueId: 'R' });
  s.updates = [
    { id: 'rate', atSlotId: 'C', type: 'COST_CHANGE', venueId: 'R', costPerSlot: 900 },
    { id: 'attendance', atSlotId: 'C', type: 'ATTENDANCE_CHANGE', eventId: 'E', expectedAttendance: 501 },
    { id: 'close', atSlotId: 'C', type: 'VENUE_CLOSE', venueIds: ['R'], completedEventIds: ['E'] },
  ];
  return s;
}

it('keeps completed assignments identical under later changes', () => {
  const s = history();
  const result = solveScenario(s);
  for (const snap of result.snapshots.slice(1)) {
    expect(snap.validation.valid).toBe(true);
    expect(snap.assignments).toEqual(result.snapshots[0]!.assignments);
  }
  expect(check(s, result.snapshots)).toEqual([]);
});

it('keeps an original closure conflict visible across subsequent updates', () => {
  const s = history();
  s.venues[0]!.closedSlotIds = ['A'];
  for (const snap of solveScenario(s).snapshots) {
    expect(snap.assignments[0]!.status).toBe('completed');
    expect(snap.validation.violations.map(v => v.code)).toContain('VENUE_CLOSED');
  }
});

it.each(['effectiveAttendance', 'effectivePriority'] as const)('rejects altered historical %s despite matching totals', key => {
  const s = history();
  const result = solveScenario(s);
  const world = buildStepWorlds(s, result).at(-1)!;
  const snap = result.final;
  if (key === 'effectiveAttendance') {
    snap.assignments[0]!.effectiveAttendance!++;
    snap.impact.attendanceServedDelta++;
  } else {
    snap.assignments[0]!.effectivePriority!++;
    snap.impact.priorityScoreDelta++;
  }
  expect(validateSnapshot(world, snap, result.snapshots.at(-2)).valid).toBe(false);
  expect(check(s, result.snapshots)).toContain('3:history:E');
});

it('rejects an invented baseline room even with a matching log', () => {
  const s = history();
  s.venues.push({ ...s.venues[0]!, id: 'other' });
  const snap = solveScenario(s).snapshots[0]!;
  snap.assignments[0]!.venueId = 'other';
  snap.changeLog[0]!.to!.venueId = 'other';
  expect(validateSnapshot(createInitialWorldState(s), snap).valid).toBe(false);
});

it('keeps a historical start-window violation invalid after a later update', () => {
  const s = history();
  s.events[0]!.allowedSlotIds = ['C'];
  expect(solveScenario(s).final.validation.violations.map(v => v.code)).toContain('NOT_ALLOWED_SLOT');
});

it('rejects invented completed history in an event addition', () => {
  const s = single();
  s.updates = [{ id: 'insert', type: 'EVENT_ADD', atSlotId: null,
    event: { ...s.events[0]!, id: 'new', initialStatus: 'completed' } }];
  expect(() => normalizeScenarioInput(s)).toThrow(/initialStatus/);
});

it('does not let a second booking exceed a volunteer’s festival limit after a cancellation', () => {
  const s = fixture(4);
  s.updates.push({ id: 'repeat', type: 'BUDGET_CHANGE', atSlotId: 'B', delta: 0 });
  const result = solveScenario(s);
  for (const snap of result.snapshots.slice(1)) {
    expect(snap.assignments.find(a => a.eventId === 'E2')?.status).toBe('cancelled');
  }
  expect(check(s, result.snapshots).filter(issue => issue.includes('shift cap'))).toEqual([]);
});

it.each([200, 199])('checks exact capacity against %i seats', capacity => {
  const s = single();
  s.venues[0]!.capacity = capacity;
  const result = solveScenario(s);
  expect(result.final.assignments[0]!.status).toBe(capacity === 200 ? 'scheduled' : 'cancelled');
  expect(check(s, result.snapshots)).toEqual([]);
});

it.each(['speaker', 'volunteer', 'room'])('excludes overlapping bookings for the same %s', kind => {
  const s = single();
  s.events.push({ ...s.events[0]!, id: 'E2', speakerId: kind === 'speaker' ? 'P' : 'Q', allowedSlotIds: ['A'] });
  if (kind !== 'volunteer') s.volunteers.push({ ...s.volunteers[0]!, id: 'V2' });
  if (kind !== 'room') s.venues.push({ ...s.venues[0]!, id: 'R2' });
  const result = solveScenario(s);
  expect(result.final.assignments.filter(a => a.status === 'scheduled')).toHaveLength(1);
  expect(check(s, result.snapshots)).toEqual([]);
});

it('keeps scarce skills for a parallel session and rejects understaffed sessions', () => {
  const s = single();
  s.volunteers[0]!.skills = ['audio'];
  s.volunteers.push({ id: 'V2', name: 'V2', availableSlotIds: ['B'] });
  s.venues.push({ ...s.venues[0]!, id: 'R2' });
  s.events.push({ ...s.events[0]!, id: 'E2', priority: 1, speakerId: 'Q', requiredSkills: ['audio'] });
  const result = solveScenario(s);
  expect(result.final.assignments.map(a => a.volunteerIds)).toEqual([['V2'], ['V']]);
  expect(check(s, result.snapshots)).toEqual([]);
  s.volunteers = [];
  expect(solveScenario(s).final.assignments.every(a => a.status === 'cancelled')).toBe(true);
});
