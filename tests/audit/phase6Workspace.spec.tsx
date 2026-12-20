// @vitest-environment jsdom
import { cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useWorkspaceSolve } from '../../src/lib/workspace/useWorkspaceSolve';
import { VolunteersView } from '../../src/components/volunteers/VolunteersView';
import { KpiStrip } from '../../src/components/kpi/KpiStrip';
import { ValidationModal } from '../../src/components/kpi/ValidationModal';
import { AuditSidebar } from '../../src/components/changelog/AuditSidebar';
import { ImportExportModal } from '../../src/components/modals/ImportExportModal';
import { loadPlanDrafts, savePlanDraft } from '../../src/lib/workspace/planDraftStore';
import { loadUserPlans, saveUserPlans } from '../../src/lib/workspace/scenarioStore';
import { buildStepWorlds, solveScenario, type Scenario } from '../../src/engine';
import { fixture } from './fixtures';

afterEach(()=>{ cleanup(); localStorage.clear(); vi.restoreAllMocks(); });
function props(scenario:Scenario, step=0) {
  const solveResult=solveScenario(scenario);
  return {open:true,scenario,solveResult,snapshot:solveResult.snapshots.at(step)!,world:buildStepWorlds(scenario,solveResult).at(step)!,
    onClose:()=>{},onImportScenario:()=>{}};
}
const exportsTab=()=>fireEvent.click(screen.getByRole('tab',{name:/export output/i}));
const schedule=()=>screen.getByRole('button',{name:/schedule.*csv/i}) as HTMLButtonElement;

it('blocks a delayed result from the previous plan even when names and selected steps match',()=>{
  const s=fixture(13), late=props(s);
  const edit={...s,budget:s.budget+1};
  const current=props(edit);
  const ui=render(<ImportExportModal {...current}/>);
  exportsTab();
  expect(schedule().disabled).toBe(false);
  ui.rerender(<ImportExportModal {...late} scenario={edit}/>);
  expect(schedule().disabled).toBe(true);
  ui.rerender(<ImportExportModal {...current} world={props(edit,1).world}/>);
  expect(schedule().disabled).toBe(true);
});

it('blocks invalid input even before draft state arrives, and keeps raw draft fields on reload',()=>{
  const s=fixture(13);
  const invalid={...s,events:[],totalAttendees:1234};
  const {result}=renderHook(()=>useWorkspaceSolve({scenario:invalid,fallbackScenario:s,activeDraft:null,activeStep:0}));
  expect(result.current.activeSnapshot.validation.valid).toBe(false);
  savePlanDraft('x',{planId:'p',scenario:invalid,issues:['empty'],updatedAt:'today'});
  expect(loadPlanDrafts('x').get('p')?.scenario).toEqual(invalid);
});

it('offers only a diagnostic report and scenario when fixed work exceeds the budget',()=>{
  const s=fixture(6); s.events[0]!.scheduledVenueId='R';
  render(<ImportExportModal {...props(s)}/>);
  exportsTab();
  expect(schedule().disabled).toBe(true);
  expect(screen.getByRole('button',{name:/diagnostic report/i}).hasAttribute('disabled')).toBe(false);
});

it('keeps historical JSON and both CSV downloads bound to the selected step after saving and reopening',async()=>{
  const s=fixture(13);
  saveUserPlans('x',[{id:'p',scenario:s,updatedAt:'today'}]);
  const restored=loadUserPlans('x')[0]!.scenario;
  const data=props(restored);
  const files:Blob[]=[];
  Object.defineProperty(URL,'createObjectURL',{configurable:true,value:(blob:Blob)=>{files.push(blob);return 'blob:local';}});
  Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:()=>{}});
  vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
  render(<ImportExportModal {...data}/>);
  exportsTab();
  for(const button of screen.getAllByRole('button',{name:/download.*(solveresult|schedule|change log)/i})) fireEvent.click(button);
  const texts=await Promise.all(files.map(blob=>new Promise<string>(resolve=>{
    const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.readAsText(blob);
  })));
  expect(texts).toHaveLength(3);
  const json=JSON.parse(texts[0]!);
  expect(json.selectedStep).toBe(0);
  expect(json.snapshots).toEqual(JSON.parse(JSON.stringify(data.solveResult.snapshots)));
  expect(json.scenario).toEqual(restored);
  for(const csv of texts.slice(1)) expect(csv).toContain(data.snapshot.scenarioRevision);
});

it('previews changed replay totals from an older result before allowing import',()=>{
  const s=fixture(13);
  render(<ImportExportModal {...props(s)}/>);
  fireEvent.change(screen.getByRole('textbox'),{target:{value:JSON.stringify({
    scenario:s,rulesVersion:'old',final:{totalSpend:999,assignments:[]}
  })}});
  expect(document.body.textContent).toMatch(/999.*150/);
  expect(screen.getByRole('button',{name:/load pasted/i}).hasAttribute('disabled')).toBe(true);
});

it('marks a failed edit unresolved even when the fallback is also invalid',()=>{
  const bad={...fixture(13),events:[],slots:[]};
  const {result}=renderHook(()=>useWorkspaceSolve({scenario:bad,fallbackScenario:bad,activeDraft:null,activeStep:0}));
  expect(result.current.blocked).toBe(true);
  expect(result.current.activeSnapshot.validation.valid).toBe(false);
  expect(result.current.activeSnapshot.search?.outcome).not.toBe('feasible');
});

it('preserves an older stored plan verbatim when saving a later revision',()=>{
  const key='crisis-manager-plans-v1:test';
  const legacy={id:'p',scenario:fixture(13),updatedAt:'today',rulesVersion:'legacy',result:{final:{totalSpend:999}}};
  localStorage.setItem(key,JSON.stringify([legacy]));
  const loaded=loadUserPlans('test');
  expect(localStorage.getItem(key)).toBe(JSON.stringify([legacy]));
  saveUserPlans('test',[{...loaded[0]!,scenario:{...legacy.scenario,budget:6000}}]);
  expect(localStorage.getItem('crisis-manager-original:test:p')).toBe(JSON.stringify(legacy));
  expect(loadUserPlans('test')[0]!.scenario.budget).toBe(6000);
});

it('blocks result downloads during a delayed file read and ignores that file after a new paste',async()=>{
  render(<ImportExportModal {...props(fixture(13))}/>);
  let finish!:(text:string)=>void;
  const read=new Promise<string>(resolve=>{finish=resolve;});
  fireEvent.change(screen.getByLabelText(/upload scenario file/i),{target:{files:{item:()=>({text:()=>read})}}});
  exportsTab();
  expect(schedule().disabled).toBe(true);
  fireEvent.click(screen.getByRole('tab',{name:/import scenario/i}));
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'new draft'}});
  finish(JSON.stringify(fixture(14)));
  await read;
  expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('new draft');
});

it('shows draft issues without claiming any passed schedule checks',()=>{
  const s=fixture(13);
  const {result}=renderHook(()=>useWorkspaceSolve({scenario:s,fallbackScenario:s,activeDraft:{
    planId:'p',scenario:s,issues:['Review volunteer shift'],updatedAt:'today'},activeStep:0}));
  render(<ValidationModal open snapshot={result.current.activeSnapshot} onClose={()=>{}}/>);
  expect(screen.getByRole('dialog').textContent).toContain('Review volunteer shift');
  expect(screen.getByRole('dialog').textContent).not.toContain('PASS');
});

it('shows the financial impact of an overhead-only step without calling it a no-op',()=>{
  const result=solveScenario(fixture(14));
  render(<AuditSidebar snapshots={result.snapshots} activeSnapshot={result.final} selectedEventId={null} onSelectEvent={()=>{}}/>);
  expect(document.body.textContent).toContain('+₹500');
  expect(document.body.textContent).not.toContain('Update had no effect');
});

it('exposes a versioned local original for comparison before replacing plans',()=>{
  const s=fixture(13);
  const original=JSON.stringify({scenario:s,rulesVersion:'old',result:{final:{totalSpend:999}}});
  render(<ImportExportModal {...props(s)} original={original}/>);
  exportsTab();
  expect(screen.getByRole('dialog').textContent).toMatch(/999.*150/);
});

it('counts the original crew on an interrupted event even without a restart',()=>{
  const s=fixture(10), result=solveScenario(s);
  const world=buildStepWorlds(s,result).at(-1)!;
  expect(result.final.assignments[0]?.status).toBe('cancelled');
  render(<VolunteersView world={world} snapshot={result.final}/>);
  const row=screen.getAllByRole('cell',{name:'V'})[0]!.closest('tr');
  expect(row?.textContent).toContain('1 /');
  expect(row?.textContent).not.toContain('Idle');
});

it('makes a bounded result visible even when the schedule is feasible',()=>{
  const snap=solveScenario(fixture(13)).final;
  snap.search!.limitReached=true;
  render(<KpiStrip snapshot={snap} onJumpToVolunteers={()=>{}} onOpenValidation={()=>{}}/>);
  expect(screen.getByRole('button',{name:/schedule health/i}).textContent).toMatch(/search limit/i);
});
