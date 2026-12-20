import type { ReactNode } from 'react';
import type { ThemeMode } from '../../lib/theme';
import type { SavedPlan } from '../../lib/workspace/scenarioStore';
import type { SyncStatus } from '../../lib/workspace/syncManager';
import { Icon } from './Icon';

interface HeaderBarProps {
  plans: readonly SavedPlan[];
  activePlanId: string;
  onSelectPlan: (planId: string) => void;
  scale: string;
  syncStatus: SyncStatus;
  onRetrySync: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenImportExport: () => void;
  menu: ReactNode;
}

const syncLabels = new Map<SyncStatus, string>([
  ['demo-local', 'Demo · Local'],
  ['local-only', 'Local only'],
  ['synced', 'Synced'],
  ['syncing', 'Syncing…'],
  ['offline-pending', 'Sync pending · Retry'],
]);

export function ThemeButton({ theme, onToggleTheme }: Pick<HeaderBarProps, 'theme' | 'onToggleTheme'>) {
  return <button type="button" className="cm-control cm-theme-button" onClick={onToggleTheme}
    aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>
    <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
  </button>;
}

export function HeaderBar({ plans, activePlanId, onSelectPlan, scale, syncStatus, onRetrySync, theme, onToggleTheme, onOpenImportExport, menu }: HeaderBarProps) {
  const activePlan = plans.find((plan) => plan.id === activePlanId);
  const retry = syncStatus === 'offline-pending' || syncStatus === 'synced';
  return (
    <header className="cm-header">
      {menu}
      <div className="cm-plan-heading">
        <h1>{activePlan?.scenario.name ?? 'Crisis Manager'}</h1>
        <p>{scale}</p>
      </div>
      <div className="cm-header-actions">
        {retry ? <button type="button" className="cm-sync" onClick={onRetrySync}>{syncLabels.get(syncStatus)}</button>
          : <span className="cm-sync">{syncLabels.get(syncStatus)}</span>}
        <select className="cm-control cm-plan-select" aria-label="My Plans" value={activePlanId} onChange={(e) => onSelectPlan(e.target.value)}>
          {plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.id === 'preset-demo' ? plan.scenario.name + ' · 200-seat workshop' : plan.scenario.name}</option>)}
        </select>
        <button type="button" className="cm-control" onClick={onOpenImportExport}><Icon name="files" /> <span>Import / Export</span></button>
        <ThemeButton theme={theme} onToggleTheme={onToggleTheme} />
      </div>
    </header>
  );
}
