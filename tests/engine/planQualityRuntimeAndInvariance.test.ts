import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildStepWorlds,
  parseScenarioStrict,
  solveScenario,
  validateSnapshot,
  type FestEvent,
  type Scenario,
  type Update,
} from '../../src/engine';

function loadSample(file: 'default-scenario.json' | 'demo-case.json'): Scenario {
  const raw = file === 'default-scenario.json'
    ? readFileSync('samples/default-scenario.json', 'utf8')
    : readFileSync('samples/demo-case.json', 'utf8');
  return parseScenarioStrict(JSON.parse(raw) as unknown);
}

function nextRand(state: { seed: number }): number {
  state.seed = (Math.imul(state.seed, 1664525) + 1013904223) >>> 0;
  return state.seed / 4294967296;
}

function bruteForceMaxEvents(scenario: Scenario): number {
  const { events, venues, slots, volunteers, operatingCosts, budget } = scenario;
  const n = events.length;
  const options: Array<{ slotIdx: number; venueIdx: number } | null> = [null];
  for (let s = 0; s < slots.length; s++) {
    for (let v = 0; v < venues.length; v++) options.push({ slotIdx: s, venueIdx: v });
  }
  let best = 0;
  const chosen: Array<{ slotIdx: number; venueIdx: number } | null> = Array.from({ length: n }, () => null);
  const volAvail = volunteers.map((vol) => new Set(vol.availableSlotIds));

  const dfs = (idx: number, active: number, spend: number): void => {
    if (spend > budget || active + (n - idx) <= best) return;
    if (idx === n) {
      const volSlots = new Array<number>(volunteers.length).fill(0);
      const volBusy = slots.map(() => new Set<number>());
      const checkVol = (ei: number): boolean => {
        if (ei === n) return true;
        const ch = chosen.at(ei);
        const ev = events.at(ei);
        if (!ch || !ev) return checkVol(ei + 1);
        const slot = slots.at(ch.slotIdx);
        if (!slot) return false;
        const avail = volunteers.map((_, vi) => vi).filter((vi) =>
          (volAvail.at(vi)?.has(slot.id) ?? false) && !(volBusy.at(ch.slotIdx)?.has(vi) ?? false) &&
          (volSlots.at(vi) ?? 0) < (volunteers.at(vi)?.maxSlots ?? 99),
        );
        if (avail.length < ev.minVolunteers) return false;
        const pickVols = (start: number, picked: number[]): boolean => {
          if (picked.length === ev.minVolunteers) {
            for (const vi of picked) { volBusy.at(ch.slotIdx)?.add(vi); volSlots.splice(vi, 1, (volSlots.at(vi) ?? 0) + 1); }
            const ok = checkVol(ei + 1);
            for (const vi of picked) { volBusy.at(ch.slotIdx)?.delete(vi); volSlots.splice(vi, 1, (volSlots.at(vi) ?? 0) - 1); }
            return ok;
          }
          for (let p = start; p < avail.length; p++) {
            const vi = avail.at(p);
            if (vi !== undefined && pickVols(p + 1, [...picked, vi])) return true;
          }
          return false;
        };
        return pickVols(0, []);
      };
      if (checkVol(0)) best = active;
      return;
    }
    const ev = events.at(idx)!;
    for (const opt of options) {
      if (opt === null) {
        chosen.splice(idx, 1, null);
        dfs(idx + 1, active, spend + (ev.sunkCost ?? 0));
        continue;
      }
      const slot = slots.at(opt.slotIdx)!;
      const venue = venues.at(opt.venueIdx)!;
      if (venue.capacity < ev.expectedAttendance || venue.closedSlotIds.includes(slot.id)) continue;
      if (ev.allowedSlotIds !== undefined && !ev.allowedSlotIds.includes(slot.id)) continue;
      let clash = false;
      for (let k = 0; k < idx; k++) {
        const prev = chosen.at(k);
        if (prev && prev.slotIdx === opt.slotIdx && prev.venueIdx === opt.venueIdx) { clash = true; break; }
      }
      if (clash) continue;
      const cost = ev.baseCost + venue.costPerSlot + ev.minVolunteers * operatingCosts.volunteerCostPerSlot;
      chosen.splice(idx, 1, opt);
      dfs(idx + 1, active + 1, spend + cost);
    }
  };
  dfs(0, 0, operatingCosts.fixedOverhead);
  return best;
}

describe('Prompt 23 — exchange speedup, cross-slot 1-hop, refill & invariance', () => {
  it('solves 120-event (4x) room-saturated contention validly, keeping >=90 events in <300ms', () => {
    const base = loadSample('default-scenario.json');
    const events: FestEvent[] = [...base.events];
    for (let copy = 1; copy <= 3; copy++) {
      for (const ev of base.events) {
        const clone: FestEvent = {
          ...ev, id: `${ev.id}_C${copy}`, scheduledSlotId: undefined, scheduledVenueId: undefined,
          initialStatus: undefined, speakerId: ev.speakerId !== undefined ? `${ev.speakerId}_C${copy}` : undefined,
        };
        events.push(clone);
      }
    }
    const big: Scenario = { ...base, name: '4x Contention', budget: base.budget * 4, events };
    solveScenario(big); // V8 JIT warmup before steady-state contention timing
    const t0 = performance.now();
    const res = solveScenario(big);
    const elapsed = performance.now() - t0;
    const s0Active = res.snapshots.at(0)!.assignments.filter((a) => a.status !== 'cancelled').length;
    const finActive = res.final.assignments.filter((a) => a.status !== 'cancelled').length;
    expect(res.final.validation.valid).toBe(true);
    expect(s0Active).toBeGreaterThanOrEqual(90);
    expect(finActive).toBeGreaterThanOrEqual(90);
    expect(elapsed).toBeLessThan(300);
  });

  it('performs cross-slot 1-hop augmenting relocation at Step 0 and Step K', () => {
    const makeBase = (events: FestEvent[], updates: Update[]): Scenario => ({
      name: 'Cross-Slot 1-Hop', currency: 'INR', budget: 100000,
      slots: [
        { id: 'S1', index: 0, day: 1, start: '09:00', end: '11:00' },
        { id: 'S2', index: 1, day: 1, start: '11:00', end: '13:00' },
      ],
      venues: [
        { id: 'R_BIG', name: 'Big Hall', capacity: 200, costPerSlot: 2000, closedSlotIds: [] },
        { id: 'R_SMALL', name: 'Small Room', capacity: 80, costPerSlot: 1000, closedSlotIds: [] },
      ],
      events,
      volunteers: [
        { id: 'V1', name: 'Asha', availableSlotIds: ['S1', 'S2'] },
        { id: 'V2', name: 'Rohan', availableSlotIds: ['S1', 'S2'] },
      ],
      operatingCosts: { volunteerCostPerSlot: 200, fixedOverhead: 0 },
      updates,
    });

    const flex: FestEvent = {
      id: 'E_FLEX', name: 'Flex Workshop', category: 'workshop', priority: 9,
      expectedAttendance: 180, durationSlots: 1, minVolunteers: 1, baseCost: 1000,
      allowedSlotIds: ['S1', 'S2'], scheduledSlotId: 'S1', scheduledVenueId: 'R_BIG',
    };
    const pinned: FestEvent = {
      id: 'E_PINNED', name: 'Pinned Workshop', category: 'workshop', priority: 5,
      expectedAttendance: 180, durationSlots: 1, minVolunteers: 1, baseCost: 1000,
      allowedSlotIds: ['S1'],
    };

    const res0 = solveScenario(makeBase([flex, pinned], []));
    expect(res0.final.validation.valid).toBe(true);
    expect(res0.final.assignments.filter((a) => a.status !== 'cancelled')).toHaveLength(2);
    expect(res0.final.assignments.find((a) => a.eventId === 'E_FLEX')?.slotId).toBe('S2');
    expect(res0.final.assignments.find((a) => a.eventId === 'E_PINNED')?.slotId).toBe('S1');

    const resK = solveScenario(makeBase([flex], [{ id: 'U1', type: 'EVENT_ADD', atSlotId: 'S1', event: pinned }]));
    expect(resK.final.validation.valid).toBe(true);
    expect(resK.final.assignments.filter((a) => a.status !== 'cancelled')).toHaveLength(2);
    expect(resK.final.assignments.find((a) => a.eventId === 'E_FLEX')?.slotId).toBe('S2');
    expect(resK.final.assignments.find((a) => a.eventId === 'E_PINNED')?.slotId).toBe('S1');
  });

  it('unlocks a budget-blocked event by downsizing one unlocked active event', () => {
    const scenario: Scenario = {
      name: 'Budget-Unlocking Refill', currency: 'INR', budget: 6000,
      slots: [
        { id: 'S1', index: 0, day: 1, start: '09:00', end: '11:00' },
        { id: 'S2', index: 1, day: 1, start: '11:00', end: '13:00' },
      ],
      venues: [
        { id: 'R_EXP', name: 'Expensive Hall', capacity: 100, costPerSlot: 4000, closedSlotIds: [] },
        { id: 'R_CHEAP', name: 'Value Hall', capacity: 100, costPerSlot: 1500, closedSlotIds: [] },
      ],
      events: [
        { id: 'E1', name: 'Lead Talk', category: 'talk', priority: 8, expectedAttendance: 50, durationSlots: 1, minVolunteers: 1, baseCost: 1000, scheduledSlotId: 'S1', scheduledVenueId: 'R_EXP' },
        { id: 'E2', name: 'Side Talk', category: 'talk', priority: 5, expectedAttendance: 50, durationSlots: 1, minVolunteers: 1, baseCost: 1000, allowedSlotIds: ['S2'] },
      ],
      volunteers: [
        { id: 'V1', name: 'A', availableSlotIds: ['S1', 'S2'] },
        { id: 'V2', name: 'B', availableSlotIds: ['S1', 'S2'] },
      ],
      operatingCosts: { volunteerCostPerSlot: 0, fixedOverhead: 0 },
      updates: [],
    };
    const res = solveScenario(scenario);
    expect(res.final.validation.valid).toBe(true);
    expect(res.final.assignments.filter((a) => a.status !== 'cancelled')).toHaveLength(2);
    expect(res.final.totalSpend).toBe(5000);
  });

  it('preserves demo-case invariance, survives repeated disruptions, and hits >=90% of exhaustive optimal over 20 seeds', () => {
    const demo = loadSample('demo-case.json');
    const venueMap = new Map<string, string>([['V_MAIN', 'HALL_M'], ['V_300', 'HALL_X'], ['V_220', 'HALL_Y'], ['V_120', 'HALL_Z']]);
    const eventMap = new Map<string, string>(demo.events.map((e, i) => [e.id, e.id === 'WS200' ? 'SESSION_ALPHA' : `EVT_${i}`]));
    const volMap = new Map<string, string>(demo.volunteers.map((v, i) => [v.id, `STAFF_${i}`]));
    const renamed: Scenario = {
      ...demo,
      name: 'Renamed Reversed Demo',
      venues: [...demo.venues].reverse().map((v) => ({ ...v, id: venueMap.get(v.id) ?? v.id })),
      events: [...demo.events].reverse().map((e) => ({
        ...e, id: eventMap.get(e.id) ?? e.id,
        scheduledVenueId: e.scheduledVenueId !== undefined ? (venueMap.get(e.scheduledVenueId) ?? e.scheduledVenueId) : undefined,
      })),
      volunteers: [...demo.volunteers].reverse().map((v) => ({ ...v, id: volMap.get(v.id) ?? v.id })),
      updates: demo.updates.map((u) => (u.type === 'VENUE_CLOSE' ? { ...u, venueIds: u.venueIds.map((id) => venueMap.get(id) ?? id) } : u)),
    };
    const renamedRes = solveScenario(renamed);
    expect(renamedRes.snapshots.every((s) => s.validation.valid)).toBe(true);
    expect(renamedRes.final.assignments.filter((a) => a.status !== 'cancelled')).toHaveLength(5);
    expect(renamedRes.final.totalSpend).toBe(335750);
    const alpha = renamedRes.final.assignments.find((a) => a.eventId === 'SESSION_ALPHA');
    expect(alpha?.venueId).toBe('HALL_Y');
    expect(alpha?.venueId).not.toBe('HALL_Z');

    const chainScenario: Scenario = {
      ...demo,
      updates: [
        { id: 'U1', type: 'VENUE_CLOSE', atSlotId: 'S2', venueIds: ['V_300'] },
        { id: 'U2', type: 'VENUE_CLOSE', atSlotId: 'S2', venueIds: ['V_300'] },
        { id: 'U3', type: 'SPONSOR_WITHDRAW', atSlotId: 'S2', amount: 80000 },
        { id: 'U4', type: 'BUDGET_CHANGE', atSlotId: 'S2', delta: 50000 },
        { id: 'U5', type: 'SPEAKER_CANCEL', atSlotId: 'S3', speakerId: 'SPK_P1' },
      ],
    };
    const chainRes = solveScenario(chainScenario);
    const chainWorlds = buildStepWorlds(chainScenario, chainRes);
    chainRes.snapshots.forEach((snap, idx) => {
      const prev = idx > 0 ? chainRes.snapshots.at(idx - 1) ?? null : null;
      expect(validateSnapshot(chainWorlds.at(idx)!, snap, prev).valid).toBe(true);
    });

    const rng = { seed: 42 };
    let totalActual = 0;
    let totalOptimal = 0;
    for (let s = 0; s < 20; s++) {
      const slotIds = ['S1', 'S2', 'S3'];
      const events: FestEvent[] = Array.from({ length: 4 }, (_, i) => ({
        id: `E${i}`, name: `Event ${i}`, category: 'talk',
        priority: 1 + Math.floor(nextRand(rng) * 10),
        expectedAttendance: 40 + Math.floor(nextRand(rng) * 120),
        durationSlots: 1, minVolunteers: 1,
        baseCost: 1000 + Math.floor(nextRand(rng) * 5) * 1000,
        sunkCost: Math.floor(nextRand(rng) * 2) * 500,
        allowedSlotIds: nextRand(rng) < 0.35 ? [slotIds.at(Math.floor(nextRand(rng) * 3))!] : undefined,
      }));
      const small: Scenario = {
        name: `Seed-${s}`, currency: 'INR', budget: 10000 + Math.floor(nextRand(rng) * 14) * 1000,
        slots: [
          { id: 'S1', index: 0, day: 1, start: '09:00', end: '10:00' },
          { id: 'S2', index: 1, day: 1, start: '10:00', end: '11:00' },
          { id: 'S3', index: 2, day: 1, start: '11:00', end: '12:00' },
        ],
        venues: [
          { id: 'R1', name: 'R1', capacity: 100, costPerSlot: 1500, closedSlotIds: [] },
          { id: 'R2', name: 'R2', capacity: 180, costPerSlot: 3000, closedSlotIds: [] },
        ],
        events,
        volunteers: [
          { id: 'V1', name: 'V1', availableSlotIds: slotIds, maxSlots: 2 },
          { id: 'V2', name: 'V2', availableSlotIds: slotIds, maxSlots: 2 },
        ],
        operatingCosts: { volunteerCostPerSlot: 500, fixedOverhead: 1000 },
        updates: [],
      };
      const r = solveScenario(small);
      expect(r.final.validation.valid).toBe(true);
      totalActual += r.final.assignments.filter((a) => a.status !== 'cancelled').length;
      totalOptimal += bruteForceMaxEvents(small);
    }
    expect(totalActual).toBeGreaterThanOrEqual(totalOptimal * 0.9);
  });
});
