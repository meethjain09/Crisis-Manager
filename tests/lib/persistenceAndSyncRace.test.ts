// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import App from '../../src/App';
import { createMinimalCustomScenario } from '../../src/data/presets';
import type { UserSession } from '../../src/lib/auth/authService';
import { loadUserPlans, saveUserPlans, type SavedPlan } from '../../src/lib/workspace/scenarioStore';
import {
  loadSyncMeta,
  markPendingSync,
  recordPlanTombstone,
  syncUserPlans,
} from '../../src/lib/workspace/syncManager';

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.classList.remove('dark');
  document.documentElement.dataset.theme = 'light';
});

afterEach(() => {
  cleanup();
});

function enterDemo(): void {
  render(createElement(App));
  const btn = screen.queryByRole('button', { name: 'Continue with Demo Workspace (1-Click)' });
  if (btn) fireEvent.click(btn);
}

function getPlanSelect(): HTMLSelectElement {
  return screen.getByLabelText('My Plans') as HTMLSelectElement;
}

describe('Prompt 19: draft isolation, import preview & delayed-sync concurrency', () => {
  it('1. isolates invalid slot edit in Plan 3 as recoverable draft without resetting Plan 0 or deleting plans', async () => {
    enterDemo();
    fireEvent.click(screen.getByRole('tab', { name: 'Edit Setup' }));
    const budgetInput = (await screen.findByLabelText('Available Budget (INR)')) as HTMLInputElement;
    fireEvent.change(budgetInput, { target: { value: '472000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate Plan' }));
    expect(getPlanSelect().options).toHaveLength(4);
    cleanup();

    enterDemo();
    expect(getPlanSelect().options).toHaveLength(4);
    const plan0Id = getPlanSelect().options.item(0)?.value ?? '';
    const plan3Id = getPlanSelect().options.item(3)?.value ?? '';
    fireEvent.click(screen.getByRole('tab', { name: 'Edit Setup' }));
    expect(((await screen.findByLabelText('Available Budget (INR)')) as HTMLInputElement).value).toBe('472000');

    fireEvent.change(getPlanSelect(), { target: { value: plan3Id } });
    const dayInput = (await screen.findByLabelText('Slot D1S1 day')) as HTMLInputElement;
    fireEvent.change(dayInput, { target: { value: '2' } });
    expect(dayInput.value).toBe('2');
    expect(screen.getByRole('button', { name: /Schedule Health/i }).textContent ?? '').toContain('INVALID');
    cleanup();

    enterDemo();
    expect(getPlanSelect().options).toHaveLength(4);
    fireEvent.change(getPlanSelect(), { target: { value: plan0Id } });
    fireEvent.click(screen.getByRole('tab', { name: 'Edit Setup' }));
    expect(((await screen.findByLabelText('Available Budget (INR)')) as HTMLInputElement).value).toBe('472000');

    fireEvent.change(getPlanSelect(), { target: { value: plan3Id } });
    expect(((await screen.findByLabelText('Slot D1S1 day')) as HTMLInputElement).value).toBe('2');
    const discardBtn = screen.getByRole('button', { name: 'Discard Draft' });
    fireEvent.click(discardBtn);
    expect(screen.getByRole('button', { name: /Schedule Health/i }).textContent ?? '').toContain('VALID ✓');
  });

  it('2. preserves valid sibling plans when another entry in localStorage is corrupt', () => {
    const validPlan: SavedPlan = {
      id: 'custom-valid-1',
      scenario: { ...createMinimalCustomScenario(), name: 'Saved Valid', budget: 472000 },
      updatedAt: '2026-12-19T00:00:00Z',
    };
    const raw = JSON.stringify([
      validPlan,
      { id: 'corrupt-2', scenario: { name: 'Broken' }, updatedAt: '2026-12-19T00:00:00Z' },
    ]);
    window.localStorage.setItem('crisis-manager-plans-v1:u1', raw);

    const loaded = loadUserPlans('u1');
    expect(loaded).toHaveLength(1);
    expect(loaded.at(0)?.id).toBe('custom-valid-1');
    expect(loaded.at(0)?.scenario.budget).toBe(472000);
    expect(window.localStorage.getItem('crisis-manager-plans-v1:u1')).toBe(raw);
  });

  it('3. prevents delayed sync response from clobbering newer in-flight edits or clearing tombstones', async () => {
    const session: UserSession = {
      userId: 'test',
      email: 'test@example.com',
      name: 'Tester',
      isDemo: false,
      token: 'tok-123',
    };
    const oldPlan: SavedPlan = {
      id: 'p1',
      scenario: { ...createMinimalCustomScenario(), name: 'Sync Test', budget: 430000 },
      updatedAt: '2026-12-19T00:00:00Z',
    };
    const newerPlan: SavedPlan = {
      id: 'p1',
      scenario: { ...createMinimalCustomScenario(), name: 'Sync Test', budget: 420000 },
      updatedAt: '2026-12-19T00:00:01Z',
    };
    saveUserPlans('test', [oldPlan]);

    let resolveFetch: ((res: Response) => void) | undefined;
    const fetchImpl: typeof fetch = () =>
      new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      });

    const syncPromise = syncUserPlans(session, [oldPlan], { fetchImpl, isOnline: true });

    saveUserPlans('test', [newerPlan]);
    markPendingSync('test');
    recordPlanTombstone('test', 'p-deleted-in-flight', '2026-12-19T00:00:01.500Z');

    resolveFetch?.(
      new Response(JSON.stringify({ ok: true, plans: [oldPlan], syncedAt: '2026-12-19T00:00:02Z' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const result = await syncPromise;
    expect(result.status).toBe('synced');
    expect(loadUserPlans('test').at(0)?.scenario.budget).toBe(420000);
    const meta = loadSyncMeta('test');
    expect(meta.pendingSync).toBe(true);
    expect(meta.tombstones.some((t) => t.id === 'p-deleted-in-flight')).toBe(true);
  });

  it('4. previews uploaded CSV with synthesized-data warnings before applying and supports Import as New Plan', async () => {
    enterDemo();
    const originalCount = getPlanSelect().options.length;
    const originalName = getPlanSelect().options.item(0)?.textContent ?? '';

    fireEvent.click(screen.getByRole('button', { name: 'Import / Export' }));
    await screen.findByRole('dialog');

    const flatCsv = [
      'event_id,event_name,attendance,priority,duration,base_cost,slot,room,room_capacity,room_cost,min_volunteers',
      'E1,Opening Talk,100,9,1,2000,S1,Main Hall,120,500,2',
      'E2,Workshop,60,7,1,1500,S2,Room B,80,300,1',
    ].join('\n');
    const file = new File([flatCsv], 'csv-120.csv', { type: 'text/csv' });
    Object.defineProperty(file, 'text', { value: async () => flatCsv });

    const fileList = { 0: file, length: 1, item: (i: number) => (i === 0 ? file : null) };
    const fileInput = screen.getByLabelText(/Upload Scenario File/i);
    fireEvent.change(fileInput, { target: { files: fileList } });

    await waitFor(() => {
      expect(screen.getByText(/Import Preview/i)).toBeTruthy();
    });
    expect(screen.getByRole('dialog').textContent ?? '').toMatch(/synthesized|default|auto-generated/i);
    expect(getPlanSelect().options).toHaveLength(originalCount);
    expect(getPlanSelect().options.item(0)?.textContent).toBe(originalName);

    fireEvent.click(screen.getByRole('button', { name: 'Import as New Plan' }));
    expect(getPlanSelect().options).toHaveLength(originalCount + 1);
    expect(getPlanSelect().options.item(0)?.textContent).toBe(originalName);
  });
});
