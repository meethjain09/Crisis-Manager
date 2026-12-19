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

const skillSupplyCache = new WeakMap<WorldState, Map<string, number> | null>();
const volunteersBySlotCache = new WeakMap<WorldState, Map<SlotId, Volunteer[]>>();

function getVolunteersForSlot(world: WorldState, slotId: SlotId): Volunteer[] {
  let bySlot = volunteersBySlotCache.get(world);
  if (!bySlot) {
    bySlot = new Map<SlotId, Volunteer[]>();
    for (const vol of world.volunteers.values()) {
      for (const sId of new Set(vol.availableSlotIds)) {
        const list = bySlot.get(sId) ?? [];
        list.push(vol);
        bySlot.set(sId, list);
      }
    }
    volunteersBySlotCache.set(world, bySlot);
  }
  return bySlot.get(slotId) ?? [];
}

function buildSkillSupply(world: WorldState): Map<string, number> | null {
  if (skillSupplyCache.has(world)) return skillSupplyCache.get(world) ?? null;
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
  skillSupplyCache.set(world, supply);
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
  preferredSet: ReadonlySet<VolunteerId> | null,
  usage: VolunteerUsage,
  skillSupply: ReadonlyMap<string, number> | null,
): number {
  if (preferredSet !== null) {
    const aPref = preferredSet.has(a.id) ? 0 : 1;
    const bPref = preferredSet.has(b.id) ? 0 : 1;
    if (aPref !== bPref) return aPref - bPref;
  }
  if (skillSupply !== null) {
    const aScarcity = volunteerScarcity(a, skillSupply);
    const bScarcity = volunteerScarcity(b, skillSupply);
    if (aScarcity !== bScarcity) return aScarcity - bScarcity;
  }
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
  const reqSkills = event.requiredSkills;
  if (event.minVolunteers === 0 && (!reqSkills || reqSkills.length === 0)) return [];
  const preferredSet = preferredVolunteerIds && preferredVolunteerIds.length > 0 ? new Set(preferredVolunteerIds) : null;
  const eligible: Volunteer[] = [];
  const slotCount = occupiedSlotIds.length;
  const singleSlot = slotCount === 1 ? occupiedSlotIds.at(0) : undefined;
  const singleOverlaps = singleSlot !== undefined ? (world.slotOverlaps.get(singleSlot) ?? [singleSlot]) : undefined;
  const singleBusySet = singleSlot !== undefined && singleOverlaps !== undefined && singleOverlaps.length === 1
    ? usage.busyBySlot.get(singleSlot)
    : undefined;
  const hasMultiSingleOverlap = singleSlot !== undefined && singleOverlaps !== undefined && singleOverlaps.length > 1;
  const candidatePool = singleSlot !== undefined ? getVolunteersForSlot(world, singleSlot) : getVolunteersForSlot(world, occupiedSlotIds.at(0) ?? '');
  for (const vol of candidatePool) {
    const currentLoad = usage.assignedSlotCount.get(vol.id) ?? 0;
    if (vol.maxSlots !== undefined && currentLoad + slotCount > vol.maxSlots) continue;
    if (singleSlot !== undefined) {
      if (singleBusySet?.has(vol.id)) continue;
      if (!hasMultiSingleOverlap) { eligible.push(vol); continue; }
      let freeAll = true;
      for (const oId of singleOverlaps ?? []) {
        if (usage.busyBySlot.get(oId)?.has(vol.id)) { freeAll = false; break; }
      }
      if (freeAll) eligible.push(vol);
      continue;
    }
    let freeAll = true;
    for (const sId of occupiedSlotIds) {
      if (!vol.availableSlotIds.includes(sId)) { freeAll = false; break; }
      const overlapping = world.slotOverlaps.get(sId) ?? [sId];
      for (const oId of overlapping) {
        if (usage.busyBySlot.get(oId)?.has(vol.id)) { freeAll = false; break; }
      }
      if (!freeAll) break;
    }
    if (freeAll) eligible.push(vol);
  }
  if (eligible.length < event.minVolunteers) return null;

  const skillSupply = buildSkillSupply(world);
  const hasReqSkills = reqSkills !== undefined && reqSkills.length > 0;
  const picked: Volunteer[] = [];
  const pickedIds = hasReqSkills ? new Set<VolunteerId>() : null;

  if (hasReqSkills && pickedIds !== null) {
    const remainingSkills = new Set(reqSkills);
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
      for (const skill of best.skills ?? []) remainingSkills.delete(skill);
    }
  }

  const shortfall = event.minVolunteers - picked.length;
  if (shortfall > 0) {
    if (eligible.length - picked.length < shortfall) return null;
    // Exact linear top-k selection preserves compareVolunteers ordering without O(V log V) sort.
    const chosen: Volunteer[] = [];
    for (const vol of eligible) {
      if (pickedIds?.has(vol.id)) continue;
      const last = chosen.length === shortfall ? chosen.at(shortfall - 1) : undefined;
      if (last !== undefined && compareVolunteers(vol, last, preferredSet, usage, skillSupply) >= 0) continue;
      let idx = 0;
      while (idx < chosen.length) {
        const cur = chosen.at(idx);
        if (cur === undefined || compareVolunteers(cur, vol, preferredSet, usage, skillSupply) > 0) break;
        idx++;
      }
      if (idx < shortfall) {
        chosen.splice(idx, 0, vol);
        if (chosen.length > shortfall) chosen.pop();
      }
    }
    if (chosen.length < shortfall) return null;
    for (const vol of chosen) picked.push(vol);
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
