import { expect, it, vi } from 'vitest';
import { buildStepWorlds, normalizeScenarioInput, solveScenario, validateSnapshot, type Scenario } from '../../src/engine';
import { requestParsedDisruptions } from '../../src/lib/apiClient';
import { check } from './check';
import { fixture } from './fixtures';

function workshop(): Scenario {
  const s = fixture(10);
  s.events[0]!.baseCost = 1000;
  s.events[0]!.sunkCost = 200;
  s.slots.push({ id: 'D', index: 3, day: 2, start: '09:00', end: '10:00' });
  return s;
}

it('retains 12600 for E04 and releases only its unstarted 4600', () => {
  const { snapshots, final } = solveScenario(fixture(5));
  expect(snapshots[2]!.changeLog.find(c => c.eventId === 'E04')).toMatchObject({ costBefore: 17200, costAfter: 12600, costDelta: -4600 });
  expect(final.assignments.find(a => a.eventId === 'E04')).toMatchObject({ interrupted: true, status: 'cancelled', cost: { total: 12600 } });
  expect(final.totalSpend).toBeLessThanOrEqual(350000);
  expect(final.validation.valid).toBe(true);
});

it('records a partial hour once at its original rate and preserves the included deposit', () => {
  const s = workshop();
  s.slots[0]!.end = '10:30';
  s.events[0]!.durationSlots = 1;
  s.updates.push({ type: 'COST_CHANGE', id: 'retro', atSlotId: 'A', eventId: 'E', baseCost: 10, venueId: 'R', costPerSlot: 2 });
  const { final } = solveScenario(s);
  expect(final).toMatchObject({ incurredSpend: 1150, bookedSpend: 0, totalSpend: 1150, clockSlotId: 'B' });
  expect(final.assignments[0]).toMatchObject({
    interrupted: true, cost: { base: 800, sunk: 200, staff: 50, venue: 100, total: 1150 },
    attempts: [{ number: 1, venueId: 'R', volunteerIds: ['V'], fixedFee: 1000, stoppedAt: 'B', cause: expect.stringMatching(/closed/i),
      worked: [{ slotId: 'A', venueRate: 100, staffRate: 50, end: '10:00' }] }],
  });
  expect(final.updateSummary).toMatch(/effective at B, requested A/);
});

it('reprices future slots, separates locked commitments, and freezes history overnight', () => {
  const s = workshop();
  s.operatingCosts.fixedOverhead = 25;
  s.updates = [
    { id: 'rate', atSlotId: 'B', type: 'COST_CHANGE', eventId: 'E', baseCost: 1, venueId: 'R', costPerSlot: 200, volunteerCostPerSlot: 70 },
    { id: 'cut', atSlotId: 'B', type: 'BUDGET_CHANGE', newBudget: 1200 },
    { id: 'next', atSlotId: 'D', type: 'COST_CHANGE', venueId: 'R', costPerSlot: 10 },
  ];
  const { snapshots, final } = solveScenario(s);
  expect(snapshots[0]).toMatchObject({ incurredSpend: 25, bookedSpend: 1300 });
  expect(snapshots[1]).toMatchObject({ lockedSpend: 1420, incurredSpend: 1175, bookedSpend: 270, totalSpend: 1445, validation: { valid: true } });
  expect(snapshots[2]).toMatchObject({ remainingFunds: -245, commitmentDeficit: 245, incurredSpend: 1175, validation: { valid: false } });
  expect(snapshots[2]!.assignments[0]!.status).toBe('in_progress');
  expect(final).toMatchObject({ totalSpend: 1445, incurredSpend: 1445, bookedSpend: 0, commitmentDeficit: 245 });
  expect(final.assignments[0]!.attempts?.[0]?.worked.map(w => w.venueRate)).toEqual([100, 200]);
  expect(final.validation.violations.map(v => v.code)).toEqual(['OVER_BUDGET']);
});

it('handles a pre-start cancellation, reinstatement, and later interruption without double counting', () => {
  const s = workshop();
  s.updates.unshift({ id: 'cut', type: 'BUDGET_CHANGE', atSlotId: 'A', newBudget: 300 },
    { id: 'restore', type: 'BUDGET_CHANGE', atSlotId: 'A', newBudget: 2000 });
  const { snapshots } = solveScenario(s);
  expect(snapshots.map(a => [a.incurredSpend, a.bookedSpend, a.totalSpend])).toEqual([
    [0, 1300, 1300], [200, 0, 200], [200, 1100, 1300], [1150, 0, 1150], [1150, 0, 1150],
  ]);
});

it('never claims savings when pre-start cancellation costs more than running', () => {
  const s = workshop();
  s.events[0]!.sunkCost = 1500;
  s.updates = [{ id: 'cut', type: 'BUDGET_CHANGE', atSlotId: 'A', newBudget: 1299 },
    { id: 'stop', type: 'EVENT_CANCEL', atSlotId: 'A', eventId: 'E' }];
  const { snapshots, final } = solveScenario(s);
  expect(snapshots[1]!.assignments[0]!.status).toBe('scheduled');
  expect(final).toMatchObject({ totalSpend: 1500, incurredSpend: 1500, remainingFunds: -201 });
  expect(final.changeLog[0]!.reason).toMatch(/1,?500/);
  expect(final.changeLog[0]!.reason).not.toMatch(/saving/i);
});

it('shows percentage rounding order, prior-cap withdrawal and the zero floor', () => {
  const s = workshop();
  s.updates = [
    { id: 'rev', type: 'BUDGET_CHANGE', atSlotId: null, newBudget: 2005, percentDelta: -10, delta: 3 },
    { id: 'cut', type: 'SPONSOR_WITHDRAW', atSlotId: null, amount: 3, percent: 25 },
    { id: 'gone', type: 'SPONSOR_WITHDRAW', atSlotId: null, amount: 5000, description: 'Sponsor leaves' },
  ];
  const { snapshots, final } = solveScenario(s);
  expect(snapshots.map(a => a.budget)).toEqual([10000, 1808, 1353, 0]);
  expect(snapshots[2]!.updateSummary.replaceAll(',', '')).toContain('1353');
  expect(final.updateSummary).toMatch(/floor.*0|0.*floor/i);
});

it('detects a lost historical rate or forged cash figure on replay', () => {
  const s = workshop();
  const result = solveScenario(s);
  const world = buildStepWorlds(s, result).at(-1)!;
  const bad = structuredClone(result.final);
  bad.incurredSpend = 0;
  expect(validateSnapshot(world, bad, result.snapshots[1]!).valid).toBe(false);
  const changed = structuredClone(result.final);
  changed.assignments[0]!.attempts![0]!.worked[0]!.venueRate = 0;
  expect(validateSnapshot(world, changed, result.snapshots[1]!).valid).toBe(false);
});

function approval(s: Scenario, id = 'approved') {
  const { final } = solveScenario(s);
  expect(final.restartProposals).toHaveLength(1);
  return { id, type: 'RESTART_APPROVE' as const, atSlotId: final.clockSlotId, proposal: final.restartProposals![0]! };
}

it('proposes a full replacement without booking it and accepts only once through saved JSON', () => {
  const s = workshop();
  const update = approval(s);
  expect(update.proposal).toMatchObject({ eventId: 'E', attempt: 1, revision: 2, venueId: 'R2', slotIds: ['B','C'],
    volunteerIds: ['V'], extraCost: 300, remainingFunds: 8550 });
  s.updates.push(update, { ...update, id: 'again' }, { id: 'finish', type: 'BUDGET_CHANGE', atSlotId: 'D', delta: 0 });
  const result = solveScenario(s);
  expect(result.snapshots.map(a => [a.incurredSpend, a.bookedSpend, a.impact.eventsCompletedLocked])).toEqual([
    [0,1300,0],[1150,0,0],[1150,0,0],[1150,300,0],[1150,300,0],[1450,0,1],
  ]);
  expect(result.snapshots[3]!.changeLog[0]).toMatchObject({ costDelta: 300, reason: expect.stringMatching(/approv/i) });
  expect(result.snapshots[4]!.changeLog).toEqual([]);
  expect(result.final.assignments[0]!.attempts?.map(a => a.fixedFee)).toEqual([1000,0]);
  expect(solveScenario(normalizeScenarioInput(JSON.stringify(s)).scenario)).toEqual(result);
  expect(result.snapshots.every(a => a.validation.valid)).toBe(true);
  expect(check(s, result.snapshots)).toEqual([]);
});

it('requires a new approval for a second interruption and charges both attempts', () => {
  const s = workshop();
  s.slots.splice(3, 0, { id: 'C2', index: 3, day: 1, start: '12:00', end: '13:00' });
  s.slots[4]!.index = 4;
  s.volunteers[0]!.availableSlotIds.push('C2');
  s.venues.push({ ...s.venues[0]!, id: 'R3', name: 'R3', closedSlotIds: [] });
  const first = approval(s);
  s.updates.push(first, { id:'second', type:'VENUE_CLOSE', atSlotId:'C', venueIds:['R2'] },
    { ...first, id: 'duplicate' });
  const second = approval(s, 'approve2');
  expect(second.proposal).toMatchObject({ attempt: 2, extraCost: 300, remainingFunds: 8400, venueId: 'R3' });
  s.updates.push(second, { id: 'finish', type: 'BUDGET_CHANGE', atSlotId: 'D', delta: 0 });
  const result = solveScenario(s);
  expect(result.snapshots[5]!.assignments[0]).toMatchObject({ status: 'cancelled', interrupted: true, incurred: 1300 });
  expect(result.final).toMatchObject({ incurredSpend: 1600, bookedSpend: 0, validation: { valid: true } });
  expect(result.final.assignments[0]!.attempts?.map(a => a.worked.length)).toEqual([1,1,2]);
  expect(check(s, result.snapshots)).toEqual([]);
});

it.each(['price','room','clock','staff','speaker','cancel','budget','same step edit','tamper','revision'])('rejects stale or infeasible terms after %s', kind => {
  const s = workshop();
  const update = approval(s);
  const base = { id: 'change', atSlotId: 'B' };
  switch (kind) {
    case 'price': s.updates.push({ ...base, type:'COST_CHANGE', venueId:'R2', costPerSlot: 250 }); break;
    case 'room': s.updates.push({ ...base, type:'VENUE_CLOSE', venueIds:['R2'] }); break;
    case 'clock': s.updates.push({ ...base, atSlotId:'C', type:'BUDGET_CHANGE', delta:0 }); break;
    case 'staff': s.volunteers[0]!.maxSlots = 2; break;
    case 'speaker': s.updates.push({ ...base, type:'SPEAKER_CANCEL', eventId:'E' }); break;
    case 'cancel': s.updates.push({ ...base, type:'EVENT_CANCEL', eventId:'E' }); break;
    case 'budget': s.updates.push({ ...base, type:'BUDGET_CHANGE', newBudget: 1449 }); break;
    case 'same step edit': s.slots[2]!.end = '12:30'; break;
    case 'tamper': update.proposal.extraCost = 0; break;
    case 'revision': s.updates.push({ ...base, type:'BUDGET_CHANGE', delta:0 }); break;
  }
  s.updates.push(update);
  const { final } = solveScenario(s);
  expect(final.assignments[0]).toMatchObject({ status: 'cancelled', incurred: 1150 });
  expect(final.changeLog).toEqual([]);
  expect(final.updateSummary).toMatch(/stale|rejected/i);
  if (kind === 'price') expect(final.restartProposals?.[0]?.extraCost).toBe(600);
  if (['room','clock','staff','speaker','cancel','budget'].includes(kind)) expect(final.restartProposals ?? []).toEqual([]);
});

it('keeps an approved booking affordable after changes and preserves paid work if cut', () => {
  const s = workshop();
  s.updates.push(approval(s), { id:'rate', type:'COST_CHANGE', atSlotId:'B', eventId:'E', baseCost:3000, volunteerCostPerSlot:60 },
    { id:'cut', atSlotId:'B', type:'BUDGET_CHANGE', newBudget:1200 });
  const { snapshots, final } = solveScenario(s);
  expect(snapshots[4]!.totalSpend).toBe(1470);
  expect(final).toMatchObject({ totalSpend:1150, bookedSpend:0, validation:{valid:true} });
  expect(final.changeLog[0]!.costDelta).toBe(-320);
});

it('rejects restart instructions in AI suggestions', async () => {
  const s = workshop();
  const fake = { ok: true, provider:'gemini', cached:false, updates:[approval(s)] };
  vi.stubGlobal('fetch', async () => Response.json(fake));
  try {
    const response = await requestParsedDisruptions('restart E', s);
    expect(response.updates).toEqual([]);
  } finally { vi.unstubAllGlobals(); }
});

it('both validators reject a restart with matching costs but no approval in the input', () => {
  const s = workshop();
  s.updates.push(approval(s));
  const result = solveScenario(s);
  s.updates[2] = { type:'BUDGET_CHANGE', id:'approved', atSlotId:'B', delta:0 };
  expect(() => buildStepWorlds(s, result)).toThrow(/revision/i);
  const actual = solveScenario(s);
  const world = buildStepWorlds(s, actual).at(-1)!;
  expect(check(s,result.snapshots)).toContain('3:restart:E');
  const forged = { ...result.final, scenarioRevision: actual.scenarioRevision };
  const validation = validateSnapshot(world, forged, result.snapshots[2]!);
  expect(validation.valid).toBe(false);
  expect(validation.violations).toContainEqual(expect.objectContaining({ code: 'LOCKED_CHANGED', eventId:'E' }));
});

it('independent replay catches a misreported paid portion with the right total', () => {
  const s = workshop();
  const result = solveScenario(s);
  result.final.incurredSpend--;
  result.final.bookedSpend++;
  expect(check(s, result.snapshots)).toContain('2:cash');
});

it('retains first-attempt charges when another booking forces a same-time room swap', () => {
  const s = workshop();
  s.venues[1]!.capacity = 300;
  s.updates.push(approval(s),
    { type:'VENUE_ADD', atSlotId:'B', id:'small', venue:{ id:'R3', name:'R3', capacity:220, closedSlotIds:[], costPerSlot:150 } },
    { type:'EVENT_ADD', atSlotId:'B', id:'large', event:{
      id:'F', name:'F', category:'talk', priority:9, expectedAttendance:290, durationSlots:1,
      minVolunteers:0, baseCost:0, scheduledSlotId:'B', scheduledVenueId:'R2', allowedSlotIds:['B'],
    } });
  const { final } = solveScenario(s);
  expect(final.assignments[0]).toMatchObject({ venueId:'R3', incurred:1150, cost:{total:1550} });
  expect(final).toMatchObject({ totalSpend:1650, bookedSpend:500, validation:{valid:true} });
});

it('does not refund an included paid deposit when a reinstated fee drops below it', () => {
  const s = workshop();
  s.updates = [
    { id:'cut', atSlotId:'A', type:'BUDGET_CHANGE', newBudget:200 },
    { id:'restore', atSlotId:'A', type:'BUDGET_CHANGE', newBudget:2000 },
    { id:'price', atSlotId:'A', type:'COST_CHANGE', eventId:'E', baseCost:50 },
    { id:'start', atSlotId:'B', type:'BUDGET_CHANGE', delta:0 },
  ];
  const result = solveScenario(s);
  expect(result.snapshots[3]).toMatchObject({incurredSpend:200, bookedSpend:300, totalSpend:500});
  expect(result.final).toMatchObject({incurredSpend:350, bookedSpend:150, totalSpend:500});
  expect(check(s, result.snapshots)).toEqual([]);
});

it('protects the original 500 deposit inside a 1000 fee plus a 500 started room slot', () => {
  const s = workshop();
  s.venues.find(v => v.id === 'R2')!.costPerSlot = 500;
  s.events[0]!.sunkCost = 500;
  s.venues[0]!.costPerSlot = 500;
  s.operatingCosts.volunteerCostPerSlot = 0;
  expect(solveScenario(s).final.assignments[0]!.cost).toEqual({base:500, sunk:500, venue:500, staff:0, total:1500});
});

it('rejects merging an interruption and a replacement into one unapproved step', () => {
  const s = workshop();
  s.updates.push(approval(s));
  const result = solveScenario(s);
  const world = buildStepWorlds(s, result)[1]!;
  const forged = structuredClone(result.final);
  forged.step = 1;
  forged.updateId = 'interrupt';
  const errors = validateSnapshot(world, forged, result.snapshots[0]!).violations;
  expect(errors.some(e => e.code === 'LOCKED_CHANGED' && e.eventId === 'E')).toBe(true);
});

it('rejects silently discarding an accepted restart on replay', () => {
  const s = workshop();
  s.updates.push(approval(s));
  const result = solveScenario(s);
  const world = buildStepWorlds(s, result).at(-1)!;
  const missing = structuredClone(result.snapshots[2]!);
  missing.step = 3;
  missing.updateId = 'approved';
  expect(validateSnapshot(world, missing, result.snapshots[2]!).valid).toBe(false);
});

it('reconciles 120 price, closure, speaker and approval sequences against independent replay', () => {
  for (let i=0; i<120; i++) {
    const s = workshop();
    s.venues.find(v => v.id === 'R2')!.costPerSlot = 500;
    s.events[0]!.baseCost = i * 7;
    s.events[0]!.speakerId = 'P';
    s.operatingCosts.fixedOverhead = i * 3;
    s.volunteers[0]!.maxSlots = 2 + i % 3;
    s.updates = [
      { type:'COST_CHANGE', id:'before', atSlotId:'A', venueId:'R', costPerSlot:i*2, volunteerCostPerSlot:i },
      { type:'COST_CHANGE', id:'during', atSlotId:'B', venueId:'R', costPerSlot:i*4, volunteerCostPerSlot:i+10, eventId:'E', baseCost:900 },
      i%4 === 0 ? { type:'SPEAKER_CANCEL', id:'stop', atSlotId:'B', speakerId:'P' } :
        { type:'VENUE_CLOSE', id:'stop', atSlotId:'B', venueIds:['R'] },
      { type:'COST_CHANGE', id:'new', atSlotId:'A', venueId:'R2', costPerSlot:i+20 },
    ];
    const stopped = solveScenario(s).final;
    expect(stopped.totalSpend).toBe(13*i);
    const proposal = stopped.restartProposals?.[0];
    expect(!!proposal).toBe(i%4 !== 0 && i%3 !== 0);
    if (proposal && i%2) s.updates.push({ type:'RESTART_APPROVE', id:'yes', atSlotId:'B', proposal });
    s.updates.push({ type:'COST_CHANGE', id:'later', atSlotId:'C', venueId:'R2', costPerSlot:25 },
      { type:'BUDGET_CHANGE', id:'finish', atSlotId:'D', delta:0 });
    const result = solveScenario(s);
    expect(result.final.incurredSpend).toBe(13*i + (proposal && i%2 ? 3*i+65 : 0));
    expect(result.snapshots.every(a => a.validation.valid)).toBe(true);
    expect(check(s, result.snapshots)).toEqual([]);
  }
});
