import { readFileSync } from 'node:fs';
import {
  computeActiveEventCost,
  computeCancelledEventCost,
  computeLockedSpend,
  computeTotalSpend,
} from '../src/engine/cost';
import { parseScenarioStrict } from '../src/engine/schema';
import { computeRubricScore } from '../src/engine/scorer';
import { getOccupiedSlots } from '../src/engine/slots';
import { validateSnapshot } from '../src/engine/validator';
import { computeUnassignedVolunteers, createInitialWorldState } from '../src/engine/worldState';
import type { Assignment, ChangeLogEntry, Scenario, Snapshot } from '../src/engine/types';

const SAMPLE_FILES = [
  'default-scenario.json',
  'demo-case.json',
  'cascade-recovery.json',
] as const;

function formatINR(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

function buildBaselineStep0Snapshot(scenario: Scenario): {
  world: ReturnType<typeof createInitialWorldState>;
  snapshot: Snapshot;
} {
  const world = createInitialWorldState(scenario);
  const busyBySlot = new Map<string, Set<string>>();
  const slotCount = new Map<string, number>();

  const assignments: Assignment[] = [];
  const changeLog: ChangeLogEntry[] = [];

  for (const eventId of world.eventOrder) {
    const event = world.events.get(eventId);
    if (!event) continue;

    const slotId = event.scheduledSlotId ?? null;
    const venueId = event.scheduledVenueId ?? null;
    const venue = venueId !== null ? world.venues.get(venueId) : undefined;
    const slotIds =
      slotId !== null ? (getOccupiedSlots(world.slots, slotId, event.durationSlots) ?? []) : [];

    if (!slotId || !venue || slotIds.length === 0) {
      const cost = computeCancelledEventCost(event);
      assignments.push({
        eventId: event.id,
        slotId: null,
        slotIds: [],
        venueId: null,
        volunteerIds: [],
        status: 'cancelled',
        disposition: 'initial',
        locked: false,
        cost,
      });
      changeLog.push({
        updateId: null,
        eventId: event.id,
        action: 'cancelled',
        from: null,
        to: null,
        reasonCode: 'INITIAL_PLAN',
        reason: 'Unscheduled in baseline timetable',
      });
      continue;
    }

    const volunteerIds: string[] = [];
    for (const vol of world.volunteers.values()) {
      if (volunteerIds.length >= event.minVolunteers) break;
      const used = slotCount.get(vol.id) ?? 0;
      if (vol.maxSlots !== undefined && used + slotIds.length > vol.maxSlots) continue;
      const availableAll = slotIds.every(
        (sId) => vol.availableSlotIds.includes(sId) && !busyBySlot.get(sId)?.has(vol.id),
      );
      if (!availableAll) continue;
      volunteerIds.push(vol.id);
    }

    for (const sId of slotIds) {
      const busy = busyBySlot.get(sId) ?? new Set<string>();
      for (const vId of volunteerIds) busy.add(vId);
      busyBySlot.set(sId, busy);
    }
    for (const vId of volunteerIds) {
      slotCount.set(vId, (slotCount.get(vId) ?? 0) + slotIds.length);
    }

    const cost = computeActiveEventCost(event, venue, volunteerIds.length, world.operatingCosts);
    assignments.push({
      eventId: event.id,
      slotId,
      slotIds,
      venueId: venue.id,
      volunteerIds,
      status: 'scheduled',
      disposition: 'initial',
      locked: false,
      cost,
    });
    changeLog.push({
      updateId: null,
      eventId: event.id,
      action: 'scheduled',
      from: null,
      to: { slotId, venueId: venue.id, volunteerIds },
      reasonCode: 'INITIAL_PLAN',
      reason: `Baseline scheduled at ${slotId} in ${venue.id} with ${volunteerIds.length} volunteers`,
    });
  }

  const totalSpend = computeTotalSpend(assignments, world.operatingCosts);
  const lockedSpend = computeLockedSpend(assignments);
  const { unassignedVolunteerIds, unassignedBySlot } = computeUnassignedVolunteers(
    world,
    assignments,
  );

  const snapshot: Snapshot = {
    step: 0,
    updateId: null,
    updateSummary: 'Initial baseline timetable',
    clockSlotId: null,
    budget: world.budget,
    fixedOverhead: world.operatingCosts.fixedOverhead,
    lockedSpend,
    totalSpend,
    remainingFunds: world.budget - totalSpend,
    assignments,
    unassignedVolunteerIds,
    unassignedBySlot,
    changeLog,
    impact: {
      budgetBefore: world.budget,
      budgetAfter: world.budget,
      eventsCompletedLocked: 0,
      eventsKept: assignments.filter((a) => a.status !== 'cancelled').length,
      eventsMoved: 0,
      eventsCancelledNow: assignments.filter((a) => a.status === 'cancelled').length,
      eventsReinstated: 0,
      spendDelta: 0,
      attendanceServedDelta: 0,
      priorityScoreDelta: 0,
    },
    validation: { valid: true, violations: [] },
    score: {
      completedEvents: 0,
      budgetEfficiency: 0,
      resourceAllocation: 0,
      disruptionAdaptation: 0,
      consistency: 0,
      total: 0,
    },
  };

  snapshot.validation = validateSnapshot(world, snapshot, null);
  snapshot.score = computeRubricScore(world, snapshot, null);
  return { world, snapshot };
}

type SampleFileName = (typeof SAMPLE_FILES)[number];

function readSampleLiteral(file: SampleFileName): string {
  switch (file) {
    case 'default-scenario.json':
      return readFileSync('samples/default-scenario.json', 'utf8');
    case 'demo-case.json':
      return readFileSync('samples/demo-case.json', 'utf8');
    case 'cascade-recovery.json':
      return readFileSync('samples/cascade-recovery.json', 'utf8');
  }
}

let failed = false;

for (const file of SAMPLE_FILES) {
  try {
    const raw = JSON.parse(readSampleLiteral(file)) as unknown;
    const scenario = parseScenarioStrict(raw);
    const { snapshot } = buildBaselineStep0Snapshot(scenario);
    const status = snapshot.validation.valid ? 'VALID' : 'INVALID';
    console.log(
      `${file.padEnd(24)} | events=${String(scenario.events.length).padStart(2)} | venues=${String(scenario.venues.length).padStart(2)} | vols=${String(scenario.volunteers.length).padStart(2)} | spend=${formatINR(snapshot.totalSpend).padStart(10)} | rem=${formatINR(snapshot.remainingFunds).padStart(10)} | ${status} | score=${snapshot.score.total}/100`,
    );
    if (!snapshot.validation.valid) {
      failed = true;
      for (const v of snapshot.validation.violations) {
        console.error(`  [${v.code}] ${v.eventId ?? '-'} — ${v.message}`);
      }
    }
  } catch (err) {
    failed = true;
    console.error(`${file}: FAILED — ${err instanceof Error ? err.message : String(err)}`);
  }
}

if (failed) {
  process.exit(1);
}
