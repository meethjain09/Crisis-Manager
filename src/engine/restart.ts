import { bookResource } from './plannerBudget.js';
import { bookActiveAssignment, tryCandidateAt, type RepairCandidate, type StepContext } from './repairState.js';
import { commitVolunteers, createVolunteerUsage } from './staffing.js';
import type { RestartProposal, Snapshot, Update } from './types.js';
import type { WorldState } from './worldState.js';

// Preview is read-only. Preserve every other booking and search only free capacity.
export function proposeRestarts(world: WorldState, snapshot: Snapshot): RestartProposal[] {
  const waiting = snapshot.assignments.filter(a => a.recovery === 'approval');
  if (!snapshot.validation.valid || !waiting.length) return [];
  const venueBusy = new Map<string, string>();
  const speakerBusy = new Map<string, string>();
  const volUsage = createVolunteerUsage();
  for (const [id, shifts] of world.interruptedShifts) volUsage.assignedSlotCount.set(id, shifts.size);
  for (const a of snapshot.assignments) {
    if (!a.venueId) continue;
    bookResource(venueBusy, a.venueId, a.slotIds, a.eventId);
    const speaker = world.events.get(a.eventId)?.speakerId;
    if (speaker) bookResource(speakerBusy, speaker, a.slotIds, a.eventId);
    commitVolunteers(volUsage, a.slotIds, a.volunteerIds);
  }
  const proposals: RestartProposal[] = [];
  for (const a of waiting) {
    const event = world.events.get(a.eventId);
    const last = world.attempts.get(a.eventId)?.at(-1);
    if (!event || !last?.stoppedAt) continue;
    let best: RepairCandidate | undefined;
    for (const slot of world.slots) {
      for (const venue of world.venues.values()) {
        const candidate = tryCandidateAt({ world, venueBusy, speakerBusy, volUsage }, event, slot.id, venue.id);
        if (!candidate || candidate.cost.total - a.cost.total > snapshot.remainingFunds) continue;
        if (!best || candidate.cost.total < best.cost.total) best = candidate;
      }
    }
    if (!best) continue;
    const extraCost = best.cost.total - a.cost.total;
    // A revision number alone misses edits to an existing step. Use ordered
    // values, independent of JSON object key order and generated update IDs.
    const scheduleKey = JSON.stringify([
      snapshot.clockSlotId, snapshot.budget, snapshot.fixedOverhead, world.operatingCosts.volunteerCostPerSlot,
      snapshot.assignments.map(row => [row.eventId, row.status, row.venueId, row.slotIds, row.volunteerIds, row.cost.total]),
      world.slots.map(t => [t.id, t.day, t.start, t.end]), last.stoppedAt, last.venueId, last.volunteerIds,
      event.expectedAttendance, event.requiredSkills ?? [], event.speakerId, event.minVolunteers,
      best.venue.capacity, best.venue.costPerSlot,
    ]);
    proposals.push({
      eventId: event.id, attempt: last.number, revision: snapshot.step, scheduleKey,
      slotIds: best.slotIds, venueId: best.venue.id, volunteerIds: best.volunteerIds,
      extraCost, remainingFunds: snapshot.remainingFunds - extraCost,
    });
  }
  return proposals;
}

export function matchApproval(snapshot: Snapshot, update: Update): RestartProposal | undefined {
  if (update.type !== 'RESTART_APPROVE' || update.atSlotId !== snapshot.clockSlotId || update.completedEventIds?.length) return;
  const p = update.proposal;
  return snapshot.restartProposals?.find(q =>
    q.eventId === p.eventId && q.revision === p.revision && q.attempt === p.attempt &&
    q.scheduleKey === p.scheduleKey && q.venueId === p.venueId && q.extraCost === p.extraCost &&
    q.remainingFunds === p.remainingFunds && JSON.stringify(q.slotIds) === JSON.stringify(p.slotIds) &&
    JSON.stringify(q.volunteerIds) === JSON.stringify(p.volunteerIds));
}

export function applyApproval(ctx: StepContext): boolean {
  const p = ctx.world.approvedRestart;
  const start = p?.slotIds[0];
  if (!p || !start) return false;
  const event = ctx.world.events.get(p.eventId);
  const old = ctx.assignmentsByEvent.get(p.eventId);
  if (!event || old?.status !== 'cancelled') return false;
  const candidate = tryCandidateAt(ctx, event, start, p.venueId);
  if (!candidate || JSON.stringify(candidate.slotIds) !== JSON.stringify(p.slotIds) ||
      JSON.stringify(candidate.volunteerIds) !== JSON.stringify(p.volunteerIds) ||
      candidate.cost.total - old.cost.total !== p.extraCost || p.remainingFunds < 0) return false;
  bookActiveAssignment(ctx, event, candidate, 'scheduled', false, {
    reasonCode: 'FUNDS_OR_ROOM_FREED',
    reason: `Organizer approved full restart of ${p.eventId} after attempt ${p.attempt} in ${p.venueId}. Additional INR ${p.extraCost}.`,
  });
  return true;
}
