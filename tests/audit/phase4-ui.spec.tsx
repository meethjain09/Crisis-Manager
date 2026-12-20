// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { WorkspaceView } from '../../src/components/WorkspaceView';
import { loadUserPlans, saveUserPlans } from '../../src/lib/workspace/scenarioStore';
import { solveScenario } from '../../src/engine';
import { fixture } from './fixtures';

afterEach(() => { cleanup(); localStorage.clear(); });

function open() {
  saveUserPlans('organizer', [{ id:'test', scenario:fixture(10), updatedAt:'2026-12-19' }]);
  render(<WorkspaceView session={{ userId:'organizer', name:'Organizer', email:'team@example.com', isDemo:true }}
    theme="light" onSignOut={() => {}} onToggleTheme={() => {}} />);
  fireEvent.change(screen.getByLabelText('Replay step'), { target: { value: '1' } });
  expect(screen.queryByRole('button', { name:/preview restart/i })).toBeNull();
  fireEvent.change(screen.getByLabelText('Replay step'), { target: { value: '2' } });
  return within(screen.getByRole('region', { name:/charges and restarts/i }));
}

it('declining a preview does not change the saved plan or reserve staff', () => {
  const panel = open();
  expect(panel.getByText(/interrupted/i)).toBeTruthy();
  fireEvent.click(panel.getByRole('button', { name:/preview restart/i }));
  const preview = panel.getByRole('group', { name:/restart proposal/i }).textContent;
  for (const term of ['R2','10:00','12:00','V','₹300','₹9,550','No other events change']) expect(preview).toContain(term);
  fireEvent.click(panel.getByRole('button', { name:/decline/i }));
  expect(panel.queryByRole('button', { name:/approve/i })).toBeNull();
  expect(loadUserPlans('organizer')[0]!.scenario.updates).toHaveLength(2);
});

it('persists one ordered organizer decision with worked history and separate totals', () => {
  const panel = open();
  fireEvent.click(panel.getByRole('button', { name:/preview restart/i }));
  fireEvent.click(panel.getByRole('button', { name:/approve/i }));
  const saved = loadUserPlans('organizer')[0]!.scenario;
  expect(saved.updates).toHaveLength(3);
  expect(saved.updates[2]!.type).toBe('RESTART_APPROVE');
  expect(solveScenario(saved).final.totalSpend).toBe(450);
  const current = screen.getByRole('region', { name:/charges and restarts/i }).textContent;
  for (const term of ['₹150','₹300','Attempt 1','09:00','10:00','R','V']) expect(current).toContain(term);
});
