import { useRef, type KeyboardEvent } from 'react';
import { useModalFocusTrap } from '../../lib/useModalFocusTrap';
import { Icon } from './Icon';

export type WorkspaceTab = 'overview' | 'table' | 'grid' | 'changes' | 'volunteers' | 'editor';

interface RailProps {
  tabs: ReadonlyArray<{ id: WorkspaceTab; label: string }>;
  activeTab: WorkspaceTab;
  onTab: (id: WorkspaceTab, pointer: boolean) => void;
  open: boolean;
  onClose: () => void;
  onNewPlan: () => void;
  onDisruption?: () => void;
  onApi: () => void;
  onSignOut: () => void;
  name: string;
}

export function WorkspaceRail({ tabs, activeTab, onTab, open, onClose, onNewPlan, onDisruption, onApi, onSignOut, name }: RailProps) {
  const dialog = useModalFocusTrap(open, onClose);
  const tablist = useRef<HTMLDivElement>(null);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const buttons = [...(tablist.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])];
    const current = buttons.indexOf(event.target as HTMLButtonElement);
    if (current < 0) return;
    let next: number;
    switch (event.key) {
      case 'ArrowDown': next = (current + 1) % buttons.length; break;
      case 'ArrowUp': next = (current + buttons.length - 1) % buttons.length; break;
      case 'Home': next = 0; break;
      case 'End': next = buttons.length - 1; break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        buttons.at(current)?.click();
        return;
      default: return;
    }
    event.preventDefault();
    buttons.at(next)?.focus();
  }

  return <>
    {open && <div className="cm-rail-scrim" onClick={onClose} aria-hidden="true" />}
    <div ref={dialog} className={`cm-surface cm-rail${open ? ' cm-rail-open' : ''}`} id="workspace-rail"
      role={open ? 'dialog' : undefined} aria-modal={open || undefined} aria-label={open ? 'Workspace menu' : undefined} tabIndex={open ? -1 : undefined}>
      <div className="cm-rail-brand"><span className="cm-mark"><Icon name="brand" /></span><strong>Crisis Manager</strong>
        {open && <button className="cm-control cm-rail-close" type="button" onClick={onClose} aria-label="Close navigation"><Icon name="close" /></button>}
      </div>
      <div className="cm-rail-tabs" role="tablist" aria-label="Workspace views" aria-orientation="vertical" ref={tablist} onKeyDown={onKeyDown}>
        {tabs.map(({ id, label }) => <button key={id} id={`tab-${id}`} type="button" role="tab"
          aria-selected={id === activeTab} aria-controls={`panel-${id}`} tabIndex={id === activeTab ? 0 : -1} title={label} onClick={event => onTab(id, event.detail > 0)}>
          <Icon name={id} /><span>{label}</span>
        </button>)}
      </div>
      <div className="cm-rail-tools">
        <button type="button" title="New plan" onClick={onNewPlan}><Icon name="plus" /><span>New Plan</span></button>
        {onDisruption && <button type="button" title="Add disruption" onClick={onDisruption}><Icon name="bolt" /><span>Add disruption</span></button>}
      </div>
      <div className="cm-rail-account">
        <button type="button" onClick={onApi}>API</button>
        <div className="cm-profile"><span aria-hidden="true">{name.trim().split(/\s+/).slice(0, 2).map((part) => part.at(0)).join('').toUpperCase()}</span>
          <div><strong>{name}</strong><button type="button" onClick={onSignOut}>Sign Out</button></div>
        </div>
      </div>
    </div>
  </>;
}
