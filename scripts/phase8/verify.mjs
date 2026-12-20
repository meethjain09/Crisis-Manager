import console from 'node:console';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dir = 'node_modules/.cache/phase8/panels/';
const records = new Map(JSON.parse(fs.readFileSync(dir + 'records.json')));
const read = (key) => records.get(key);
const scenarios = JSON.parse(fs.readFileSync(dir + 'cases.json')),
  results = JSON.parse(fs.readFileSync(dir + 'results.json'));
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const rows = [];
for (const [idx, input] of scenarios.entries()) {
  const visits = results.at(idx),
    states = visits.steps;
  assert.equal(visits.name, input.name);
  assert.deepEqual(visits.flags, []);
  const before = { reference: [], sequential: [], product: [] };
  const events = new Map(input.events.map((e) => [e.id, e])),
    rooms = input.rooms ?? input.venues;
  let cap = 500000,
    oh = 25000,
    now = 0,
    closed = [],
    blocked = [],
    unavailable = [];
  const updates = input.updates ?? input.disruptions;
  for (const t of states) {
    const u = updates[t.i - 1];
    if (u) {
      now = input.slots.findIndex((x) => x.id === u.atSlotId);
      if (u.type === 'SPEAKER_CANCEL') blocked.push(u.speakerId);
      if (u.type === 'VENUE_CLOSE')
        for (const id of u.venueIds)
          for (const slot of u.slotIds ?? input.slots.slice(now).map((x) => x.id)) closed.push(id + '-' + slot);
      if (u.type === 'VOLUNTEER_UNAVAILABLE')
        for (const id of u.volunteerIds)
          for (const slot of input.slots.slice(now)) unavailable.push(id + '-' + slot.id);
      if (u.type === 'BUDGET_CHANGE') cap += u.delta;
      if (u.type === 'COST_CHANGE') oh = u.fixedOverhead;
      if (u.type === 'SPONSOR_WITHDRAW') cap -= Math.round((cap * u.percent) / 100);
      if (u.type === 'ATTENDANCE_CHANGE') events.get(u.eventId).expectedAttendance = u.expectedAttendance;
    }
    const actual = read(input.name + '-' + t.i);
    const past = (a) =>
      a
        .filter((x) => input.slots.findIndex((t) => t.id === x.slot) < now)
        .sort((a, b) => a.id.localeCompare(b.id));
    for (const mode of ['reference', 'sequential', 'product']) {
      const plan = mode === 'product' ? actual.product : Reflect.get(actual, mode).rows;
      assert.deepEqual(past(plan), past(mode === 'sequential' ? before.sequential : before.product));
      const busy = new Set(),
        used = new Set(),
        rosters = new Map();
      let cost = oh;
      for (const a of plan) {
        const e = events.get(a.id),
          v = rooms.find((r) => r.id === a.room);
        assert(!used.has(a.id));
        used.add(a.id);
        assert(!blocked.includes(e.speakerId));
        assert.equal(a.priority, e.priority);
        assert(e.durationSlots === 1 && e.allowedSlotIds.includes(a.slot) && v.capacity >= e.expectedAttendance);
        assert(!closed.includes(a.room + '-' + a.slot) && !v.closedSlotIds.includes(a.slot));
        const reserve = (id) => {
          const key = id + '-' + a.slot;
          assert(!busy.has(key));
          busy.add(key);
        };
        reserve(a.room);
        reserve(e.speakerId);
        assert(a.staff.length >= e.minVolunteers);
        const skills = new Set();
        for (const id of a.staff) {
          reserve(id);
          const v = input.volunteers.find((x) => x.id === id);
          assert(v.availableSlotIds.includes(a.slot) && !unavailable.includes(id + '-' + a.slot));
          for (const skill of v.skills) skills.add(skill);
          rosters.set(id, 1 + (rosters.get(id) ?? 0));
          assert(rosters.get(id) <= v.maxSlots);
        }
        assert((e.requiredSkills ?? []).every((s) => skills.has(s)));
        assert.equal(a.cost, v.costPerSlot + e.baseCost + a.staff.length * 200);
        cost += a.cost;
      }
      assert.equal(cost, mode === 'product' ? actual.snap.totalSpend : Reflect.get(actual, mode).cost);
      assert(cost <= cap);
      Reflect.set(before, mode, plan);
    }
    assert.equal(t.done, past(actual.product).length);
    assert.equal(cap, t.budget);
  }
  const end = states.at(-1),
    final = read(input.name + '-' + end.i);
  const seqPriority = final.sequential.priority;
  rows.push({
    case: input.name,
    done: end.done,
    retained: end.count,
    sameHistory: end.attain,
    seq: end.seq,
    priority: end.priority,
    seqPriority,
    cost: end.cost,
    minCost: end.minCost,
    misses:
      states
        .filter((t) => t.miss)
        .map((t) => t.i)
        .join('|') || '-',
    worstSaving: Math.max(...states.map((t) => t.cost - t.minCost)),
    completion: (30 * end.count) / end.seq,
    budget: 10 + 10 * avg(states.map((t) => t.minCost / t.cost)),
    recovery: 10 * avg(states.slice(1).map((t) => t.count / t.attain)),
    raw: (30 * end.count) / 30,
    actual: (30 * end.done) / 30,
    priorityScore: 30 * Math.min(1, end.priority / seqPriority),
  });
}
for (const tag of ['R1-Q', 'R1-L', 'R2-Q', 'R2-L', '']) {
  const a = rows.filter((r) => r.case.startsWith(tag)),
    mean = (k) => +avg(a.map((x) => Reflect.get(x, k))).toFixed(3);
  console.log(
    tag,
    a.length,
    Object.fromEntries(
      ['completion', 'budget', 'recovery', 'raw', 'actual', 'priorityScore'].map((k) => [k, mean(k)]),
    ),
    a.filter((r) => r.retained < r.seq).length,
    a.filter((r) => r.sameHistory > r.retained).length,
  );
}
console.log('worst', rows.sort((a, b) => a.completion - b.completion)[0]);
fs.writeFileSync(
  dir + 'measurements.csv',
  [Object.keys(rows[0]).join(','), ...rows.map((r) => Object.values(r).join(','))].join('\n'),
);
