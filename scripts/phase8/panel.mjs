import { cases } from './cases.mjs';
import console from 'node:console';
import { performance } from 'node:perf_hooks';
/* global structuredClone */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { isDeepStrictEqual as same } from 'node:util';
import { solveScenario, normalizeScenarioInput } from '../../src/engine/index.ts';
import { check } from '../../tests/audit/check.ts';
const dir = 'node_modules/.cache/phase8/panels';
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(dir + '/cases.json', JSON.stringify(cases));
// Fixed single-slot starts, distinct speakers, interchangeable hosts, no cross-slot shift limit.
// Enumerate every event subset per slot, then combine feasible choices by count/priority.
function stateAt(raw, step) {
  const s = structuredClone(raw);
  if (s.rooms) {
    s.budget = 500000;
    s.venues = s.rooms;
    s.updates = s.disruptions;
  }
  let clock = 0;
  for (const u of s.updates.slice(0, step)) {
    clock = Number(u.atSlotId.slice(1));
    if (u.type === 'SPONSOR_WITHDRAW') s.budget -= Math.round((s.budget * u.percent) / 100);
    if (u.type === 'BUDGET_CHANGE') s.budget += u.delta;
    if (u.type === 'COST_CHANGE') s.operatingCosts.fixedOverhead = u.fixedOverhead;
    if (u.type === 'SPEAKER_CANCEL') s.events = s.events.filter((e) => e.speakerId !== u.speakerId);
    if (u.type === 'VENUE_CLOSE')
      for (const v of s.venues)
        if (u.venueIds.includes(v.id))
          v.closedSlotIds.push(...(u.slotIds ?? s.slots.slice(clock).map((t) => t.id)));
    if (u.type === 'VOLUNTEER_UNAVAILABLE')
      s.volunteers = s.volunteers.filter((v) => !u.volunteerIds.includes(v.id));
    if (u.type === 'ATTENDANCE_CHANGE')
      s.events.find((e) => e.id === u.eventId).expectedAttendance = u.expectedAttendance;
  }
  return { ...s, clock };
}
function options(s, t) {
  // A room fitting the largest remaining audience also fits every smaller one.
  // Exchanging that room with a dearer one cannot lower the total for this subset.
  const events = s.events
    .filter((e) => e.scheduledSlotId === t.id)
    .sort((a, b) => b.expectedAttendance - a.expectedAttendance);
  const rooms = s.venues
    .filter((v) => !v.closedSlotIds.includes(t.id))
    .sort((a, b) => a.costPerSlot - b.costPerSlot);
  const crew = s.volunteers.filter((v) => v.availableSlotIds.includes(t.id));
  const options = [];
  for (let mask = 0; mask < 2 ** events.length; mask++) {
    const chosen = events.filter((_, i) => mask & (1 << i));
    let rows = [],
      used = 0,
      priority = 0,
      cost = 0;
    for (const e of chosen) {
      const room = rooms.find((v) => v.capacity >= e.expectedAttendance && !rows.some((r) => r.room === v.id));
      if (!room || used + e.minVolunteers > crew.length) break;
      const fee = e.baseCost + room.costPerSlot + 200 * e.minVolunteers;
      const staff = crew.slice(used, used + e.minVolunteers).map((v) => v.id);
      used += e.minVolunteers;
      priority += e.priority;
      cost += fee;
      rows.push({ id: e.id, room: room.id, slot: t.id, staff, priority: e.priority, cost: fee });
    }
    if (rows.length === chosen.length) options.push({ rows, priority, cost, count: rows.length });
  }
  return options;
}

// Cross-check subset prices by trying all legal room permutations, including
// dropping each event. The generated crews are interchangeable in this panel.
function checkRoomPrices(s, t) {
  const events = s.events.filter((e) => e.allowedSlotIds.includes(t.id));
  const staff = s.volunteers.filter((v) => v.availableSlotIds.includes(t.id)).length;
  const rooms = s.venues.filter((v) => !v.closedSlotIds.includes(t.id));
  const prices = new Map();
  function visit(i, busy, remaining, mask, cost) {
    const e = events.at(i);
    if (!e) {
      prices.set(mask, Math.min(cost, prices.get(mask) ?? Infinity));
      return;
    }
    visit(i + 1, busy, remaining, mask, cost);
    if (remaining < e.minVolunteers) return;
    for (const [j, room] of rooms.entries()) {
      if (busy & (1 << j) || room.capacity < e.expectedAttendance) continue;
      const fee = e.baseCost + room.costPerSlot + e.minVolunteers * s.operatingCosts.volunteerCostPerSlot;
      visit(i + 1, busy | (1 << j), remaining - e.minVolunteers, mask | (1 << i), cost + fee);
    }
  }
  visit(0, 0, staff, 0, 0);
  const opts = options(s, t);
  assert.equal(opts.length, prices.size);
  for (const opt of opts) {
    const mask = opt.rows.reduce((m, row) => m | (1 << events.findIndex((e) => e.id === row.id)), 0);
    assert.equal(opt.cost, prices.get(mask));
  }
}

for (const sample of cases.filter((s) => s.name.endsWith('-0'))) {
  const state = stateAt(sample, 3);
  checkRoomPrices(state, state.slots.at(-1));
}

function reference(s, prior, target) {
  const locked = prior.filter((a) => Number(a.slot.slice(1)) < s.clock);
  const init = {
    count: locked.length,
    rows: locked,
    priority: locked.reduce((v, a) => v + a.priority, 0),
    cost: locked.reduce((v, a) => v + a.cost, s.operatingCosts.fixedOverhead),
  };
  let states = [init];
  for (const t of s.slots.slice(s.clock)) {
    const next = new Map(),
      opts = options(s, t);
    for (const a of states)
      for (const b of opts) {
        const cost = a.cost + b.cost;
        if (cost > s.budget) continue;
        const count = a.count + b.count,
          priority = a.priority + b.priority,
          key = count * 1000 + priority;
        if ((next.get(key)?.cost ?? Infinity) > cost)
          next.set(key, { count, priority, cost, rows: a.rows.concat(b.rows) });
      }
    states = [...next.values()];
  }
  states.sort((a, b) => b.count - a.count || b.priority - a.priority || a.cost - b.cost);
  return {
    best: states[0],
    minCost: Math.min(
      ...states.filter((a) => a.count === target.count && a.priority >= target.priority).map((a) => a.cost),
    ),
  };
}
const records = [];
const all = [];
for (const raw of cases) {
  const s = normalizeScenarioInput(raw).scenario;
  const start = performance.now();
  const res = solveScenario(s);
  const ms = performance.now() - start;
  const canonical = structuredClone(raw);
  if (canonical.rooms) {
    canonical.venues = canonical.rooms;
    canonical.budget = 500000;
    canonical.updates = canonical.disruptions;
  }
  const flags = check(canonical, res.snapshots);
  let prod = [],
    ref = [];
  const steps = [];
  for (const [i, snap] of res.snapshots.entries()) {
    const prefix = solveScenario({ ...s, updates: s.updates.slice(0, i) }).final;
    if (!same(prefix, snap)) flags.push(i + ':prefix');
    if (!snap.validation.valid) flags.push(i + ':invalid');
    const context = stateAt(raw, i);
    const rows = snap.assignments
      .filter((a) => a.status !== 'cancelled')
      .map((a) => ({
        slot: a.slotId,
        id: a.eventId,
        cost: a.cost.total,
        priority: s.events.find((e) => e.id === a.eventId).priority,
        room: a.venueId,
        staff: a.volunteerIds,
      }));
    const target = {
      count: rows.length,
      priority: rows.reduce((v, a) => v + a.priority, 0),
      cost: snap.totalSpend,
    };
    const { best, minCost } = reference(context, prod, target);
    const sequential = reference(context, ref, target).best;
    if (!i) assert.equal(best.count, 30);
    if (!best || target.count > best.count || minCost > target.cost) flags.push(i + ':reference mismatch');
    steps.push({
      i,
      ...target,
      done: snap.assignments.filter((a) => a.status === 'completed').length,
      attain: best.count,
      bestPriority: best.priority,
      seq: sequential.count,
      minCost,
      budget: context.budget,
      miss: best.count - target.count,
      method: snap.search?.method,
    });
    ref = sequential.rows;
    prod = rows;
    records.push([s.name + '-' + i, { snap, reference: best, sequential, product: prod }]);
  }
  all.push({ name: s.name, ms, flags, steps });
}
fs.writeFileSync(dir + '/records.json', JSON.stringify(records));
fs.writeFileSync(dir + '/results.json', JSON.stringify(all, null, 2));
assert.equal(all.length, 140);
assert.deepEqual(
  all.filter((item) => item.flags.length),
  [],
);
const flat = all.flatMap((r) => r.steps.map((t) => ({ ...t, name: r.name })));
console.log({
  cases: all.length,
  flags: all
    .filter((a) => a.flags.length)
    .map((a) => [a.name, a.flags])
    .slice(0, 4),
  steps: flat.length,
  misses: flat.filter((a) => a.miss).length,
  worst: flat.sort((a, b) => b.miss - a.miss)[0],
});
