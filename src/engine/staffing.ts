import type { WorldState } from './worldState.js';
import type { Assignment, EventId, FestEvent, SlotId, Volunteer, VolunteerId } from './types.js';

export interface VolunteerUsage {
  busyBySlot: Map<SlotId, Set<VolunteerId>>;
  assignedSlotCount: Map<VolunteerId, number>;
}

export function createVolunteerUsage(
  existing?: readonly Pick<Assignment, 'status' | 'slotIds' | 'volunteerIds'>[],
): VolunteerUsage {
  const usage: VolunteerUsage = {
    busyBySlot: new Map(),
    assignedSlotCount: new Map(),
  };
  for (const assignment of existing ?? []) {
    if (assignment.status === 'cancelled') continue;
    commitVolunteers(usage, assignment.slotIds, assignment.volunteerIds);
  }
  return usage;
}

export function commitVolunteers(
  usage: VolunteerUsage,
  slotIds: readonly SlotId[],
  volunteerIds: readonly VolunteerId[],
): void {
  for (const sId of slotIds) {
    const busy = usage.busyBySlot.get(sId) ?? new Set<VolunteerId>();
    for (const vId of volunteerIds) {
      busy.add(vId);
    }
    usage.busyBySlot.set(sId, busy);
  }
  for (const vId of volunteerIds) {
    usage.assignedSlotCount.set(vId, (usage.assignedSlotCount.get(vId) ?? 0) + slotIds.length);
  }
}

export function releaseVolunteers(
  usage: VolunteerUsage,
  slotIds: readonly SlotId[],
  volunteerIds: readonly VolunteerId[],
): void {
  for (const sId of slotIds) {
    const busy = usage.busyBySlot.get(sId);
    if (!busy) continue;
    for (const vId of volunteerIds) {
      busy.delete(vId);
    }
  }
  for (const vId of volunteerIds) {
    const next = (usage.assignedSlotCount.get(vId) ?? 0) - slotIds.length;
    if (next <= 0) {
      usage.assignedSlotCount.delete(vId);
    } else {
      usage.assignedSlotCount.set(vId, next);
    }
  }
}

export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function buildSkillSupply(world: WorldState): Map<string, number> | null {
  let supply: Map<string, number> | null = null;
  for (const vol of world.volunteers.values()) {
    const skills = vol.skills;
    if (!skills || skills.length === 0) continue;
    if (supply === null) supply = new Map<string, number>();
    if (skills.length === 1) {
      const sk = skills.at(0)!;
      supply.set(sk, (supply.get(sk) ?? 0) + 1);
    } else {
      for (const sk of new Set(skills)) supply.set(sk, (supply.get(sk) ?? 0) + 1);
    }
  }
  return supply;
}
function volunteerScarcity(vol: Volunteer, supply: ReadonlyMap<string, number> | null): number {
  const skills = vol.skills;
  if (supply === null || !skills || skills.length === 0) return 0;
  if (skills.length === 1) {
    const sk = skills.at(0)!;
    return 1 / Math.max(1, supply.get(sk) ?? 1);
  }
  let score = 0;
  for (const sk of new Set(skills)) score += 1 / Math.max(1, supply.get(sk) ?? 1);
  return score;
}
function compareVolunteers(
  a: Volunteer,
  b: Volunteer,
  preferredSet: ReadonlySet<VolunteerId>,
  usage: VolunteerUsage,
  skillSupply: ReadonlyMap<string, number> | null,
): number {
  const aPref = preferredSet.has(a.id) ? 0 : 1;
  const bPref = preferredSet.has(b.id) ? 0 : 1;
  if (aPref !== bPref) return aPref - bPref;
  const aScarcity = volunteerScarcity(a, skillSupply);
  const bScarcity = volunteerScarcity(b, skillSupply);
  if (aScarcity !== bScarcity) return aScarcity - bScarcity;
  if (a.availableSlotIds.length !== b.availableSlotIds.length) return a.availableSlotIds.length - b.availableSlotIds.length;
  const aLoad = usage.assignedSlotCount.get(a.id) ?? 0;
  const bLoad = usage.assignedSlotCount.get(b.id) ?? 0;
  return aLoad !== bLoad ? aLoad - bLoad : compareIds(a.id, b.id);
}

function countCoveredSkills(volunteer: Volunteer, remainingSkills: ReadonlySet<string>): number {
  let count = 0;
  for (const skill of volunteer.skills ?? []) {
    if (remainingSkills.has(skill)) count++;
  }
  return count;
}

export function allocateVolunteersForEvent(
  world: WorldState,
  event: FestEvent,
  occupiedSlotIds: readonly SlotId[],
  usage: VolunteerUsage,
  preferredVolunteerIds?: readonly VolunteerId[],
): VolunteerId[] | null {
  const eligible: Volunteer[] = [];
  for (const vol of world.volunteers.values()) {
    const freeAll = occupiedSlotIds.every((sId) => {
      if (!vol.availableSlotIds.includes(sId)) return false;
      const overlapping = world.slotOverlaps.get(sId) ?? [sId];
      return overlapping.every((oId) => !usage.busyBySlot.get(oId)?.has(vol.id));
    });
    if (!freeAll) continue;
    const currentLoad = usage.assignedSlotCount.get(vol.id) ?? 0;
    if (vol.maxSlots !== undefined && currentLoad + occupiedSlotIds.length > vol.maxSlots) {
      continue;
    }
    eligible.push(vol);
  }

  const preferredSet = new Set(preferredVolunteerIds ?? []);
  const skillSupply = buildSkillSupply(world);
  const remainingSkills = new Set(event.requiredSkills ?? []);
  const picked: Volunteer[] = [];
  const pickedIds = new Set<VolunteerId>();

  while (remainingSkills.size > 0) {
    let best: Volunteer | undefined;
    let bestCoverage = 0;
    for (const vol of eligible) {
      if (pickedIds.has(vol.id)) continue;
      const coverage = countCoveredSkills(vol, remainingSkills);
      if (coverage === 0) continue;
      if (
        best === undefined ||
        coverage > bestCoverage ||
        (coverage === bestCoverage && compareVolunteers(vol, best, preferredSet, usage, skillSupply) < 0)
      ) {
        best = vol;
        bestCoverage = coverage;
      }
    }
    if (!best || bestCoverage === 0) return null;
    picked.push(best);
    pickedIds.add(best.id);
    for (const skill of best.skills ?? []) {
      remainingSkills.delete(skill);
    }
  }

  const shortfall = event.minVolunteers - picked.length;
  if (shortfall > 0) {
    const remaining = eligible
      .filter((v) => !pickedIds.has(v.id))
      .sort((a, b) => compareVolunteers(a, b, preferredSet, usage, skillSupply));
    if (remaining.length < shortfall) return null;
    for (const vol of remaining.slice(0, shortfall)) {
      picked.push(vol);
      pickedIds.add(vol.id);
    }
  }

  return picked.map((v) => v.id).sort(compareIds);
}

export function trySkillVolunteerSwap(params: {
  world: WorldState;
  event: FestEvent;
  occupiedSlotIds: readonly SlotId[];
  usage: VolunteerUsage;
  activeAssignments: Iterable<Assignment>;
  getEvent: (id: EventId) => FestEvent | undefined;
}): { volunteerIds: VolunteerId[]; swappedAssignment: Assignment; newOtherVols: VolunteerId[] } | null {
  const { world, event, occupiedSlotIds, usage, activeAssignments, getEvent } = params;
  const reqSkills = event.requiredSkills ?? [];
  if (reqSkills.length === 0) return null;
  const reqSet = new Set(reqSkills);
  const occOverlap = new Set<SlotId>();
  for (const sId of occupiedSlotIds) {
    for (const oId of world.slotOverlaps.get(sId) ?? [sId]) occOverlap.add(oId);
  }

  for (const otherAssign of activeAssignments) {
    if (otherAssign.locked || otherAssign.status === 'cancelled' || otherAssign.eventId === event.id) continue;
    if (!otherAssign.slotIds.some((sId) => occOverlap.has(sId))) continue;
    const holdsNeeded = otherAssign.volunteerIds.some((vId) =>
      (world.volunteers.get(vId)?.skills ?? []).some((sk) => reqSet.has(sk)),
    );
    if (!holdsNeeded) continue;
    const otherEvent = getEvent(otherAssign.eventId);
    if (!otherEvent) continue;

    releaseVolunteers(usage, otherAssign.slotIds, otherAssign.volunteerIds);
    const volunteerIds = allocateVolunteersForEvent(world, event, occupiedSlotIds, usage);
    if (volunteerIds !== null) {
      commitVolunteers(usage, occupiedSlotIds, volunteerIds);
      const newOtherVols = allocateVolunteersForEvent(world, otherEvent, otherAssign.slotIds, usage);
      releaseVolunteers(usage, occupiedSlotIds, volunteerIds);
      commitVolunteers(usage, otherAssign.slotIds, otherAssign.volunteerIds);
      if (newOtherVols !== null) {
        return { volunteerIds, swappedAssignment: otherAssign, newOtherVols };
      }
    } else {
      commitVolunteers(usage, otherAssign.slotIds, otherAssign.volunteerIds);
    }
  }
  return null;
}
