// @vitest-environment jsdom
import { cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { ImportExportModal } from '../../src/components/modals/ImportExportModal';
import { useWorkspaceSolve } from '../../src/lib/workspace/useWorkspaceSolve';
import { fixture } from './fixtures';

afterEach(cleanup);

it.each(['empty events', 'unknown update slot'])('blocks result downloads for draft with %s', problem => {
  const scenario = fixture(2);
  scenario.name = 'Edited draft';
  if (problem === 'empty events') scenario.events = [];
  else scenario.updates[0]!.atSlotId = 'INVALID';
  const fallbackScenario = fixture(2);
  const { result } = renderHook(() => useWorkspaceSolve({
    scenario, fallbackScenario, activeStep: 0,
    activeDraft: { scenario, planId: 'plan', issues: [problem], updatedAt: '2026-12-19' },
  }));
  const { activeWorld, activeSnapshot, solveResult } = result.current;
  expect(activeSnapshot.validation.valid).toBe(false);
  render(<ImportExportModal open scenario={scenario} snapshot={activeSnapshot} world={activeWorld}
    solveResult={solveResult} onClose={() => {}} onImportScenario={() => {}} />);
  fireEvent.click(screen.getByRole('tab', { name: /export output/i }));
  const enabled = screen.getAllByRole('button').filter(b => !b.hasAttribute('disabled'))
    .map(b => b.textContent).filter(name => /download.*(solveresult|schedule|change log)/i.test(name ?? ''));
  expect(enabled).toEqual([]);
});
