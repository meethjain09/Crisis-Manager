// Independent replay of canonical scenarios. Only type declarations come from the app.
import type { Assignment, Placement, Scenario, Snapshot } from '../../src/engine/types';

function sameIds(a: string[], b: string[]) {
  return JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
}

function samePlacement(a: Assignment, b: Assignment) {
  return a.venueId === b.venueId && a.slotId === b.slotId &&
    JSON.stringify(a.slotIds) === JSON.stringify(b.slotIds) && sameIds(a.volunteerIds, b.volunteerIds);
}

function matchesLog(row: Assignment | undefined, place: Placement | null) {
  if (!row || row.status === 'cancelled') return place === null;
  return place && row.venueId === place.venueId && row.slotId === place.slotId &&
    sameIds(row.volunteerIds, place.volunteerIds);
}

function action(before: Assignment | undefined, after: Assignment) {
  if (after.status === 'cancelled') return 'cancelled';
  if (after.status !== 'scheduled') return 'locked';
  if (!before) return 'scheduled';
  if (before.status === 'cancelled') return 'reinstated';
  const moved = before.venueId !== after.venueId;
  if (before.slotId !== after.slotId) return moved ? 'moved_slot_and_venue' : 'moved_slot';
  if (moved) return 'moved_venue';
  if (!sameIds(before.volunteerIds, after.volunteerIds)) return 'restaffed';
  return before.effectiveAttendance !== after.effectiveAttendance ? 'attendance_updated' : 'cost_updated';
}

function minute(day: number, time: string) {
  return day * 1440 + Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

export function check(scenario: Scenario, snapshots: Snapshot[]): string[] {
  if (snapshots.length !== scenario.updates.length + 1) return ['missing snapshot'];
  const s = structuredClone(scenario);
  const issues: string[] = [];
  const slots = s.slots.map(t => ({
    id: t.id, day: t.day, start: minute(t.day, t.start), end: minute(t.day, t.end),
  }));
  const slot = (id: string) => slots.find(t => t.id === id)!;
  const overlaps = (a: string, b: string) => slot(a).start < slot(b).end && slot(b).start < slot(a).end;
  const paid = new Map<string, number>();
  const priorCost = new Map<string, number>();
  const worked = new Map<string, string[]>();
  const stoppedAt = new Map<string, Map<string, number>>();
  const stoppedCount = new Map<string, number>();
  const deposits = new Map<string, number>();
  const interrupted = new Set<string>();
  const blocked = new Set<string>();
  const completed = new Set(s.events.filter(e => e.initialStatus === 'completed').map(e => e.id));
  const unavailable = new Map<string, string[]>();
  let clock = -1;
  let lastSpend = 0;
  for (const [i, snap] of snapshots.entries()) {
    const flag = (issue: string) => issues.push(i + ':' + issue);
    const u = i ? s.updates.at(i - 1) : undefined;
    const previous = i ? snapshots.at(i - 1) : undefined;
    const next = u?.atSlotId ? Math.max(clock, slot(u.atSlotId).start) : clock;
    const oldBudget = s.budget;

    // Charge only the interval crossed since the prior decision, at the prior rates.
    for (const a of previous?.assignments ?? []) {
      if (a.status === 'cancelled' || completed.has(a.eventId)) continue;
      const e = s.events.find(item => item.id === a.eventId);
      const room = s.venues.find(v => v.id === a.venueId);
      if (!e || !room) continue;
      for (const id of a.slotIds) {
        const t = slot(id);
        if (!t || t.start < clock || t.start >= next) continue;
        const cost = room.costPerSlot + s.operatingCosts.volunteerCostPerSlot * a.volunteerIds.length;
        paid.set(e.id, (paid.get(e.id) ?? Math.max(e.baseCost, deposits.get(e.id) ?? 0)) + cost);
        for (const v of a.volunteerIds) worked.set(v, [...(worked.get(v) ?? []), id]);
      }
      if (a.slotIds.length && a.slotIds.every(id => slot(id)?.end <= next)) completed.add(e.id);
    }
    clock = next;
    const affected = u && 'slotIds' in u && u.slotIds !== undefined
      ? u.slotIds.filter(id => slot(id).end > clock)
      : slots.filter(t => t.end > clock).map(t => t.id);
    for (const id of u?.completedEventIds ?? []) {
      if (!completed.has(id)) flag('unverified completion:' + id);
    }
    const priorAttendance = u?.type === 'ATTENDANCE_CHANGE'
      ? s.events.find(e => e.id === u.eventId)?.expectedAttendance : undefined;
    switch (u?.type) {
      case 'VENUE_ADD': s.venues.push(u.venue); break;
      case 'EVENT_ADD': s.events.push(u.event); break;
      case 'EVENT_CANCEL': blocked.add(u.eventId); break;
      case 'VENUE_CLOSE':
        for (const v of s.venues) if (u.venueIds.includes(v.id)) v.closedSlotIds.push(...affected);
        break;
      case 'VOLUNTEER_UNAVAILABLE':
        for (const v of s.volunteers) if (u.volunteerIds.includes(v.id)) {
          v.availableSlotIds = v.availableSlotIds.filter(id => !affected.some(t => overlaps(t, id)));
        }
        break;
      case 'SPEAKER_CANCEL':
        for (const e of s.events) if (u.eventId === e.id || (u.speakerId && e.speakerId === u.speakerId)) {
          if (!u.slotIds) blocked.add(e.id);
          else unavailable.set(e.id, [...(unavailable.get(e.id) ?? []), ...affected]);
        }
        break;
      case 'ATTENDANCE_CHANGE':
        for (const e of s.events) if (e.id === u.eventId && !completed.has(e.id)) e.expectedAttendance = u.expectedAttendance;
        break;
      case 'COST_CHANGE':
        if (u.fixedOverhead !== undefined) s.operatingCosts.fixedOverhead = u.fixedOverhead;
        if (u.volunteerCostPerSlot !== undefined) s.operatingCosts.volunteerCostPerSlot = u.volunteerCostPerSlot;
        for (const e of s.events) if (e.id === u.eventId && u.baseCost !== undefined) e.baseCost = u.baseCost;
        for (const v of s.venues) if (v.id === u.venueId && u.costPerSlot !== undefined) v.costPerSlot = u.costPerSlot;
        break;
      case 'BUDGET_CHANGE':
        s.budget = Math.max(0, Math.round((u.newBudget ?? s.budget) * (1 + (u.percentDelta ?? 0) / 100)) + (u.delta ?? 0));
        break;
      case 'SPONSOR_WITHDRAW':
        s.budget = Math.max(0, s.budget - (u.amount ?? 0) - Math.round(s.budget * (u.percent ?? 0) / 100));
        break;
    }

    if (snap.step !== i || snap.updateId !== (u?.id ?? null) ||
        (snap.clockSlotId === null ? -1 : slot(snap.clockSlotId)?.start) !== clock) flag('sequence');
    if (!sameIds(s.events.map(e => e.id), snap.assignments.map(a => a.eventId))) flag('event IDs');
    const busy = new Map<string, string[]>();
    const reserve = (kind: string, id: string, ids: string[]) => {
      const key = kind + ':' + id;
      const current = busy.get(key) ?? [];
      if (ids.some(t => current.some(other => overlaps(t, other)))) flag(kind + ' conflict:' + id);
      busy.set(key, [...current, ...ids]);
    };
    let spend = s.operatingCosts.fixedOverhead;
    let cash = spend;
    const changed: string[] = [];
    for (const e of s.events) {
      const a = snap.assignments.find(row => row.eventId === e.id);
      if (!a) continue;
      const prev = previous?.assignments.find(row => row.eventId === e.id);
      const done = completed.has(e.id);
      const started = paid.has(e.id);
      if (done && (a.status !== 'completed' || a.effectiveAttendance !== e.expectedAttendance ||
          a.effectivePriority !== e.priority || (prev && !samePlacement(prev, a)) ||
          (!prev && (e.scheduledVenueId !== a.venueId || e.scheduledSlotId !== a.slotId)))) flag('history:' + e.id);
      let amount = paid.get(e.id) ?? e.sunkCost ?? 0;
      if (a.status === 'cancelled') {
        if (started) interrupted.add(e.id);
        else if (!deposits.has(e.id) && e.sunkCost) deposits.set(e.id, Math.min(e.sunkCost, e.baseCost));
        if (prev && prev.status !== 'cancelled' && prev.slotIds.some(id => slot(id).start < clock)) {
          stoppedCount.set(e.id, (stoppedCount.get(e.id) ?? 0) + 1);
        }
        if (prev && started && prev.status !== 'cancelled') {
          for (const v of prev.volunteerIds) {
            const stops = stoppedAt.get(v) ?? new Map<string, number>();
            for (const id of prev.slotIds) if (slot(id).start < clock) stops.set(id, clock);
            stoppedAt.set(v, stops);
          }
        }
        if (a.venueId !== null || a.slotId !== null || a.volunteerIds.length || a.slotIds.length) flag('cancelled booking:' + e.id);
      } else {
        const room = s.venues.find(v => v.id === a.venueId);
        const times = a.slotIds.map(slot);
        if (!room || !times.length || times.some(t => !t)) {
          flag('placement:' + e.id);
          continue;
        }
        const first = times[0]!;
        const ids = a.slotIds;
        if (ids.length !== e.durationSlots || first.id !== a.slotId ||
            (e.allowedSlotIds && !e.allowedSlotIds.includes(first.id)) ||
            times.some((t, j) => {
              if (j === 0) return false;
              const end = times.at(j - 1)!.end;
              return t.day !== first.day || t.start < end ||
                slots.some(other => other.day === first.day && other.start >= end && other.start < t.start);
            })) flag('duration:' + e.id);
        if (interrupted.has(e.id)) {
          const proposal = u?.type === 'RESTART_APPROVE' ? u.proposal : undefined;
          if (!proposal || proposal.eventId !== e.id || proposal.revision !== i - 1 ||
              proposal.attempt !== stoppedCount.get(e.id) || proposal.venueId !== room.id ||
              JSON.stringify(proposal.slotIds) !== JSON.stringify(ids) || !sameIds(proposal.volunteerIds, a.volunteerIds) ||
              proposal.remainingFunds !== snap.remainingFunds || proposal.extraCost !== snap.totalSpend - lastSpend ||
              !previous?.restartProposals?.some(p => p.eventId === e.id && p.scheduleKey === proposal.scheduleKey)) {
            flag('restart:' + e.id);
          } else interrupted.delete(e.id);
        }
        if (!done && first.start < clock && (!started || !prev || !samePlacement(prev, a))) flag('past:' + e.id);
        const expected = done ? 'completed' : first.start < clock ? 'in_progress' : 'scheduled';
        if (a.status !== expected || a.locked !== (expected !== 'scheduled')) flag('status:' + e.id);
        if (!done && blocked.has(e.id)) flag('cancelled resource:' + e.id);
        if (room.capacity < e.expectedAttendance) flag('capacity:' + e.id);
        const remaining = times.filter(t => t.end > clock || !i);
        for (const t of remaining) {
          if (room.closedSlotIds.some(id => overlaps(id, t.id))) flag('closed:' + e.id);
          if (unavailable.get(e.id)?.some(id => overlaps(id, t.id))) flag('speaker unavailable:' + e.id);
        }
        reserve('room', room.id, ids);
        if (e.speakerId) reserve('speaker', e.speakerId, ids);
        const staff = s.volunteers.filter(v => a.volunteerIds.includes(v.id));
        if (staff.length !== a.volunteerIds.length || staff.length < e.minVolunteers ||
            e.requiredSkills?.some(skill => !staff.some(v => v.skills?.includes(skill)))) flag('staffing:' + e.id);
        for (const v of staff) {
          if (remaining.some(t => !v.availableSlotIds.includes(t.id))) flag('shift:' + v.id);
          reserve('staff', v.id, ids);
        }
        const future = times.filter(t => t.start >= clock);
        amount = (paid.get(e.id) ?? Math.max(e.baseCost, deposits.get(e.id) ?? 0)) + future.length *
          (room.costPerSlot + staff.length * s.operatingCosts.volunteerCostPerSlot);
        if (e.initialStatus === 'completed') {
          if (!i) {
            paid.set(e.id, amount);
            for (const v of staff) worked.set(v.id, [...(worked.get(v.id) ?? []), ...ids]);
          }
          amount = paid.get(e.id)!;
        }
      }
      cash += a.status === 'cancelled' ? amount : paid.get(e.id) ?? deposits.get(e.id) ?? 0;
      spend += amount;
      if (a.cost.total !== amount || a.cost.base + a.cost.venue + a.cost.staff + a.cost.sunk !== amount) flag('cost:' + e.id);
      const before = priorCost.get(e.id) ?? 0;
      priorCost.set(e.id, amount);
      const resized = u?.type === 'ATTENDANCE_CHANGE' && u.eventId === e.id && priorAttendance !== e.expectedAttendance;
      if (!prev || !samePlacement(prev, a) || prev.status !== a.status || before !== amount || resized) {
        changed.push(e.id);
        const log = snap.changeLog.find(row => row.eventId === e.id);
        if (!log?.reason.trim()) flag('reason:' + e.id);
        if (resized && (a.effectiveAttendance !== e.expectedAttendance ||
            log?.attendanceBefore !== priorAttendance || log?.attendanceAfter !== e.expectedAttendance)) {
          flag('attendance log:' + e.id);
        }
        if (log?.action !== action(prev, a) || log.updateId !== snap.updateId) flag('action:' + e.id);
        if (log && (!matchesLog(prev, log.from) || !matchesLog(a, log.to))) flag('log placement:' + e.id);
        if (log?.costBefore !== before || log.costAfter !== amount ||
            log.costDelta !== amount - before) flag('delta:' + e.id);
      }
    }
    if (!sameIds(changed, snap.changeLog.map(row => row.eventId))) flag('log');
    if (snap.impact.eventsCompletedLocked !== completed.size) flag('completed count');
    if (snap.budget !== s.budget || snap.impact.budgetBefore !== oldBudget || snap.impact.budgetAfter !== s.budget) flag('budget');
    if (snap.fixedOverhead !== s.operatingCosts.fixedOverhead || snap.totalSpend !== spend ||
        snap.remainingFunds !== s.budget - spend || snap.impact.spendDelta !== (i ? spend - lastSpend : 0)) flag('spend');
    if (snap.incurredSpend !== cash || snap.bookedSpend !== spend - cash) flag('cash');
    if (spend > s.budget) flag('over budget');
    lastSpend = spend;
    const idle = new Map(slots.map(t => [t.id, new Array<string>()]));
    const unused: string[] = [];
    for (const v of s.volunteers) {
      const assigned = busy.get('staff:' + v.id) ?? [];
      const used = new Set([...(worked.get(v.id) ?? []), ...assigned]);
      const cap = v.maxSlots ?? Infinity;
      if (used.size > cap) flag('shift cap:' + v.id);
      if (!used.size) unused.push(v.id);
      if (used.size < cap) for (const id of v.availableSlotIds) {
        const busyAtStart = [...used].some(other => overlaps(id, other) &&
          slot(id).start < (stoppedAt.get(v.id)?.get(other) ?? Infinity));
        if (!busyAtStart) idle.get(id)?.push(v.id);
      }
    }
    if (!sameIds(unused, snap.unassignedVolunteerIds)) flag('unused volunteers');
    for (const [id, available] of idle) {
      const actual = Object.getOwnPropertyDescriptor(snap.unassignedBySlot, id)?.value as string[] | undefined;
      if (!actual || !sameIds(available, actual)) flag('idle:' + id);
    }
  }
  return issues;
}
