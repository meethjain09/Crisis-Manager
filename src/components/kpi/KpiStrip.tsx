import type { Snapshot } from '../../engine';
import { formatInr } from '../../lib/format';
import { Icon } from '../layout/Icon';
import { scheduleCounts } from '../overview/overviewData';

interface KpiStripProps {
  snapshot: Snapshot;
  rosterSize?: number;
  onJumpToVolunteers: () => void;
  onOpenValidation: () => void;
  showHealth?: boolean;
}

export function KpiStrip({ snapshot, rosterSize, onJumpToVolunteers, onOpenValidation, showHealth = true }: KpiStripProps) {
  const counts = scheduleCounts(snapshot);
  const deficit = snapshot.remainingFunds < 0;
  return (
    <section aria-label="Key schedule metrics" className="cm-metrics">
      <div className="cm-surface cm-metric">
        <span>Events retained <Icon name="table" /></span>
        <strong>{counts.retained} / {counts.total}</strong>
        <small>{counts.cancelled} cancelled{!snapshot.validation.valid && ' · Unvalidated'}</small>
      </div>
      <div className="cm-surface cm-metric">
        <span>Completed <Icon name="check" /></span>
        <strong>{counts.completed}</strong>
        <small>{counts.scheduled} scheduled{counts.in_progress > 0 && ` · ${counts.in_progress} running`}</small>
      </div>
      <div className="cm-surface cm-metric">
        <span>{deficit ? 'Deficit' : 'Funds left'} <Icon name="wallet" /></span>
        <strong className={deficit ? 'cm-negative' : ''}>{formatInr(snapshot.remainingFunds)}</strong>
        <small>{formatInr(snapshot.totalSpend)} spent</small>
      </div>
      <button type="button" className="cm-surface cm-metric" onClick={onJumpToVolunteers}>
        <span>Unassigned <Icon name="volunteers" /></span>
        <strong>{snapshot.unassignedVolunteerIds.length}{rosterSize !== undefined && ` / ${rosterSize}`}</strong>
        <small>Across festival</small>
      </button>
      {showHealth && <button type="button" className="cm-control" onClick={onOpenValidation}>
        Schedule Health · {snapshot.validation.valid ? 'VALID ✓' : 'INVALID'}{snapshot.search?.limitReached && ' · Search limit reached'}
      </button>}
    </section>
  );
}
