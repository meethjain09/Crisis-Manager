import { useState } from 'react';
import type { Scenario } from '../../engine';
import { formatInr } from '../../lib/format';
import { EventsEditor } from './EventsEditor';
import { GlobalsAndSlotsEditor } from './GlobalsAndSlotsEditor';
import { VenuesEditor } from './VenuesEditor';
import { VolunteersEditor } from './VolunteersEditor';
import { moveHorizontalTabFocus } from '../layout/horizontalTabs';

interface ScenarioEditorViewProps {
  scenario: Scenario;
  onChangeScenario: (next: Scenario) => void;
  onResetPreset: () => void;
  onLoadBlankStarter: () => void;
  onDuplicatePlan?: () => void;
  onDeletePlan?: () => void;
  canDeletePlan?: boolean;
  draftIssues?: readonly string[];
  onDiscardDraft?: () => void;
}

type EditorSubTab = 'globals' | 'venues' | 'events' | 'volunteers';

export function ScenarioEditorView({
  scenario,
  onChangeScenario,
  onResetPreset,
  onLoadBlankStarter,
  onDuplicatePlan,
  onDeletePlan,
  canDeletePlan = false,
  draftIssues = [],
  onDiscardDraft,
}: ScenarioEditorViewProps) {
  const [subTab, setSubTab] = useState<EditorSubTab>('globals');

  const subTabs: ReadonlyArray<{ id: EditorSubTab; label: string }> = [
    { id: 'globals', label: 'Globals & Slots' },
    { id: 'venues', label: `Venues (${scenario.venues.length})` },
    { id: 'events', label: `Events (${scenario.events.length})` },
    { id: 'volunteers', label: `Volunteers (${scenario.volunteers.length})` },
  ];

  const attendees = scenario.totalAttendees;

  return (
    <section className="cm-surface cm-panel cm-editor space-y-4">
      {draftIssues.length > 0 ? (
        <div
          role="alert"
          className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 p-3 text-xs text-rose-950 dark:text-rose-200 flex flex-wrap items-start justify-between gap-3"
        >
          <div className="space-y-1 max-w-2xl">
            <div className="font-semibold">
              Unsaved invalid draft preserved locally ({draftIssues.length} issue{draftIssues.length === 1 ? '' : 's'})
            </div>
            <p className="text-[11px] opacity-90">
              Other saved plans are unaffected. Fix the issues below to commit changes, or discard this draft to revert.
            </p>
            <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
              {draftIssues.map((issue, idx) => (
                <li key={`${idx}-${issue.slice(0, 12)}`}>{issue}</li>
              ))}
            </ul>
          </div>
          {onDiscardDraft ? (
            <button
              type="button"
              onClick={onDiscardDraft}
              className="rounded-lg border border-rose-400 dark:border-rose-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-rose-900 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/50"
            >
              Discard Draft
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/40 p-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-blue-950 dark:text-blue-200 leading-relaxed max-w-xl">
          Active setup · {attendees !== undefined && `${attendees.toLocaleString('en-IN')} attendees · `}{scenario.volunteers.length} volunteers · {scenario.venues.length} venues · {scenario.events.length} events · {formatInr(scenario.budget)}. Valid edits re-solve immediately.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              if (window.confirm(`Replace "${scenario.name}" with a minimal starter?`)) onLoadBlankStarter();
            }}
            className="cm-control"
          >
            New Minimal Custom Fest
          </button>
          <button
            type="button"
            onClick={() => {
              if (window.confirm(`Restore the defaults for "${scenario.name}"?`)) onResetPreset();
            }}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            Restore defaults
          </button>
          {onDuplicatePlan ? (
            <button
              type="button"
              onClick={onDuplicatePlan}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              Duplicate Plan
            </button>
          ) : null}
          {onDeletePlan ? (
            <button
              type="button"
              disabled={!canDeletePlan}
              onClick={() => {
                if (window.confirm(`Delete "${scenario.name}"?`)) onDeletePlan();
              }}
              className="rounded-lg border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-rose-800 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-40"
            >
              Delete Plan
            </button>
          ) : null}
        </div>
      </div>

      <div role="tablist" aria-label="Scenario editor sections" onKeyDown={moveHorizontalTabFocus} className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-3">
        {subTabs.map((tab) => {
          const selected = subTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`editor-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              aria-controls={`editor-panel-${tab.id}`}
              onClick={() => setSubTab(tab.id)}
              className={
                selected
                  ? 'rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 px-3 py-1.5 text-xs font-semibold'
                  : 'rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div id={`editor-panel-${subTab}`} role="tabpanel" aria-labelledby={`editor-tab-${subTab}`}>
        {subTab === 'globals' ? (
          <GlobalsAndSlotsEditor scenario={scenario} onChange={onChangeScenario} />
        ) : subTab === 'venues' ? (
          <VenuesEditor scenario={scenario} onChange={onChangeScenario} />
        ) : subTab === 'events' ? (
          <EventsEditor scenario={scenario} onChange={onChangeScenario} />
        ) : (
          <VolunteersEditor scenario={scenario} onChange={onChangeScenario} />
        )}
      </div>
    </section>
  );
}
