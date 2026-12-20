import type { Snapshot, Update, UpdateType } from '../../engine';
import { formatInr } from '../../lib/format';
import { Icon } from '../layout/Icon';

interface UpdateStepperProps {
  snapshots: readonly Snapshot[];
  activeStep: number;
  update?: Update;
  onSelectStep: (step: number) => void;
  onOpenValidation: () => void;
  onOpenDisruption: () => void;
}

const updateTitles = new Map<UpdateType, string>([
  ['SPEAKER_CANCEL', 'Speaker cancelled'],
  ['SPONSOR_WITHDRAW', 'Sponsor withdrawal'],
  ['BUDGET_CHANGE', 'Budget changed'],
  ['VOLUNTEER_UNAVAILABLE', 'Volunteer availability changed'],
  ['ATTENDANCE_CHANGE', 'Attendance revised'],
  ['VENUE_ADD', 'Venue added'],
  ['EVENT_CANCEL', 'Event cancelled'],
  ['COST_CHANGE', 'Operating costs changed'],
  ['EVENT_ADD', 'Event added'],
  ['RESTART_APPROVE', 'Restart approved'],
]);

export function UpdateStepper({ snapshots, activeStep, update, onSelectStep, onOpenValidation, onOpenDisruption }: UpdateStepperProps) {
  const maxStep = Math.max(0, snapshots.length - 1);
  const current = snapshots.at(activeStep);
  if (!current) return null;
  const { impact, search, validation } = current;
  const attention = search?.outcome === 'unresolved' ? 'Feasibility unresolved'
    : search?.outcome === 'deficit' ? `Deficit ${formatInr(current.commitmentDeficit)}`
      : search?.limitReached ? 'Search limit reached' : '';
  const primaryAtEnd = activeStep >= maxStep;
  const title = update?.type === 'VENUE_CLOSE' ? (update.venueIds.length === 1 ? 'Venue closed' : `${update.venueIds.length} venues closed`)
    : update ? updateTitles.get(update.type) ?? current.updateSummary : 'Starting plan';

  return (
    <nav aria-label="Disruption update timeline" className="cm-surface cm-stepper">
      <div className="cm-step-content">
        <div key={activeStep} className="cm-step-meta">
          <span>{maxStep ? `Step ${activeStep} of ${maxStep}` : 'Baseline'}</span>
          <span aria-hidden="true">·</span>
          <span>{current.clockSlotId ?? 'Pre-fest'}</span>
        </div>
        <h2>{title}</h2>
        <p className="cm-muted">{activeStep
          ? `${update?.type === 'VENUE_CLOSE' ? `${update.venueIds.join(', ')} · ` : ''}${impact.eventsMoved} moved · ${impact.eventsCancelledNow} newly cancelled${impact.eventsReinstated ? ` · ${impact.eventsReinstated} reinstated` : ''}`
          : current.updateSummary}</p>
        {update && <details className="cm-step-details"><summary>Update details</summary><p className="cm-muted">{current.updateSummary}</p></details>}
      </div>
      <button type="button" className={`cm-health ${validation.valid ? attention ? 'cm-warning' : 'cm-positive' : 'cm-negative'}`} onClick={onOpenValidation}>
        {validation.valid && <Icon name="check" />}
        <span>Schedule Health · {validation.valid ? 'VALID ✓' : 'INVALID'}{attention && ` · ${attention}`}</span>
      </button>
      <div className="cm-step-actions">
        {maxStep > 0 && <>
          <select aria-label="Replay step" className="cm-control cm-step-select" value={activeStep} onChange={(event) => onSelectStep(Number(event.target.value))}>
            {snapshots.map((snap) => <option key={snap.step} value={snap.step}>{snap.step ? `${snap.step}. ${snap.updateId ?? 'Update'}` : activeStep ? 'Back to baseline' : 'Baseline'}</option>)}
          </select>
          <button type="button" className="cm-control" disabled={activeStep <= 0} onClick={() => onSelectStep(activeStep - 1)}><Icon name="back" /> Back</button>
        </>}
        <button type="button" className="cm-control cm-primary" onClick={() => primaryAtEnd ? onOpenDisruption() : onSelectStep(activeStep + 1)}>
          {primaryAtEnd ? <>Add disruption <Icon name="plus" /></> : <>Next update <Icon name="next" /></>}
        </button>
      </div>
      {maxStep > 0 && <div role="progressbar" aria-label="Timeline step progress" aria-valuemin={0} aria-valuemax={maxStep} aria-valuenow={activeStep} className="cm-timeline-bar">
        <div style={{ transform: `scaleX(${activeStep / maxStep})` }} />
      </div>}
    </nav>
  );
}
