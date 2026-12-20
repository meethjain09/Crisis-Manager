import { expect, it } from 'vitest';
import { buildStepWorlds, solveScenario, validateSnapshot } from '../../src/engine';
import { fixture } from './fixtures';

it('binds all steps and worlds to a stable input revision including late edits', () => {
  const s = fixture(13);
  const result = solveScenario(s);
  expect(result.rulesVersion).toBeTruthy();
  expect(result.scenarioRevision).toBeTruthy();
  expect(result.final.scenarioRevision).toBe(result.scenarioRevision);
  for (const row of [...result.snapshots, ...buildStepWorlds(s, result)]) {
    expect(row.scenarioRevision).toBeTruthy();
    expect(row.scenarioRevision).toBe(result.snapshots.at(row.step)?.scenarioRevision);
    expect(row.rulesVersion).toBe(result.rulesVersion);
  }
  const { updates, ...base } = s;
  expect(solveScenario({ updates, ...base }).scenarioRevision).toBe(result.scenarioRevision);
  s.updates[0]!.id = 'edited';
  expect(solveScenario(s).scenarioRevision).not.toBe(result.scenarioRevision);
  expect(() => buildStepWorlds(s,result)).toThrow(/revision/i);
});

it('13 preserves the original staff-only transition and cause when a later update changes costs', () => {
  const s = fixture(13);
  s.updates.push({id:'new', type:'COST_CHANGE', atSlotId:null, fixedOverhead:400});
  const {snapshots, final} = solveScenario(s);
  expect(snapshots[1]!.changeLog).toMatchObject([{
    cause:expect.stringMatching(/volunteers unavailable.*V/i), action:'restaffed',
    statusBefore:'scheduled',statusAfter:'scheduled', costBefore:150,costAfter:150,costDelta:0,
    from:{slotIds:['A'], volunteerIds:['V']},to:{slotIds:['A'], volunteerIds:['V2']},
  }]);
  expect(final.changeLog).toEqual([]);
});

it('09 and 14 reconcile cap, overhead and no-effect steps independently', () => {
  const s = fixture(14);
  s.updates.push({id:'noop',type:'BUDGET_CHANGE',delta:0,atSlotId:null});
  const { snapshots, final } = solveScenario(s);
  expect(snapshots[1]!.impact).toMatchObject({overheadDelta:500,spendDelta:500,budgetDelta:0,noEffect:false});
  expect(final.impact).toMatchObject({overheadDelta:0,budgetDelta:0,noEffect:true});
  const cut = solveScenario(fixture(9)).final;
  expect(cut.impact.budgetDelta).toBe(200000-fixture(9).budget);
});

it('captures attendance and cost components even if placements and totals stay fixed', () => {
  const s = fixture(13);
  s.updates = [{id:'crowd', type:'ATTENDANCE_CHANGE',eventId:'E',expectedAttendance:170,atSlotId:null},
    {id:'fees', type:'COST_CHANGE',venueId:'R',costPerSlot:50,volunteerCostPerSlot:100,atSlotId:null}];
  const {snapshots, final} = solveScenario(s);
  expect(snapshots[1]!.changeLog).toMatchObject([{action:'attendance_updated',attendanceBefore:200,attendanceAfter:170}]);
  expect(final.changeLog).toMatchObject([{action:'cost_updated',costDelta:0, costBreakdownAfter:{staff:100,venue:50}}]);
});

it('rejects orphan rows, missing deltas, false statuses and false overhead totals', () => {
  const s=fixture(13), result=solveScenario(s), world=buildStepWorlds(s,result)[1]!;
  for(const edit of [
    (snap:typeof result.final)=>{snap.changeLog.push({...snap.changeLog[0]!,eventId:'absent'});},
    (snap:typeof result.final)=>{delete snap.changeLog[0]!.costDelta;},
    (snap:typeof result.final)=>{snap.changeLog[0]!.statusAfter='completed';},
    (snap:typeof result.final)=>{snap.impact.overheadDelta=1;},
  ]) {
    const snap=structuredClone(result.final);
    edit(snap);
    expect(validateSnapshot(world,snap,result.snapshots[0]!).valid).toBe(false);
  }
});

it('preserves the actual cause when free text omits the changed resource',()=>{
  const s=fixture(13);
  s.updates[0]!.description='Campus advisory';
  const log=solveScenario(s).final.changeLog[0]!;
  expect(log.cause).toContain('Campus advisory');
  expect(log.cause).toMatch(/volunteers unavailable.*V/i);
});
