import { useState } from 'react';
import { generateSecureId, type RestartProposal, type Snapshot, type Update, type WorldState } from '../engine';
import { formatInr } from '../lib/format';

interface Props {
  snapshot: Snapshot;
  world: WorldState;
  latest: boolean;
  compact?: boolean;
  onApprove: (update: Update) => void;
}

const button = 'rounded-lg border border-slate-300 px-3 py-1.5 font-semibold dark:border-slate-600';

function RestartReview({ proposal, world, onApprove }: { proposal: RestartProposal } & Pick<Props, 'world' | 'onApprove'>) {
  const [open, setOpen] = useState(false);
  const slots = proposal.slotIds.map(id => world.slotMap.get(id));
  if (!open) return (
    <button type="button" className={button} onClick={() => setOpen(true)}>Preview restart of {proposal.eventId}</button>
  );
  return (
    <div role="group" aria-label="Restart proposal" className="mt-2 rounded-lg bg-blue-50 p-3 dark:bg-blue-950/50 space-y-2">
      <p className="font-semibold">Restart {proposal.eventId} in {proposal.venueId} · {world.venues.get(proposal.venueId)?.name}</p>
      <p>{slots.map(s => s && `Day ${s.day} · ${s.id} · ${s.start}–${s.end}`).join(' / ')}</p>
      <p>Staff for all slots · {proposal.volunteerIds.join(', ') || 'None required'}</p>
      <p>Additional cost {formatInr(proposal.extraCost)} · Funds left {formatInr(proposal.remainingFunds)}</p>
      <p>No other events change. Approval reserves the full duration.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="rounded-lg px-3 py-1.5 font-semibold bg-blue-700 text-white"
          onClick={() => {
            setOpen(false);
            onApprove({ id: generateSecureId('RESTART'), atSlotId: world.clockSlotId, type: 'RESTART_APPROVE', proposal });
          }}>Approve full restart</button>
        <button type="button" className={button} onClick={() => setOpen(false)}>Decline</button>
      </div>
    </div>
  );
}

export function ChargesAndRestarts({ snapshot, world, latest, onApprove, compact = false }: Props) {
  const history = snapshot.assignments.filter(a => a.attempts?.length || a.status === 'cancelled' ||
    (world.events.get(a.eventId)?.sunkCost ?? 0) > 0);
  if (compact && history.length === 0) return null;
  const totals = (
    <div className="flex flex-wrap gap-x-5 gap-y-1 py-2">
      <span>Incurred including overhead <strong>{formatInr(snapshot.incurredSpend)}</strong></span>
      <span>Still booked <strong>{formatInr(snapshot.bookedSpend)}</strong></span>
      {snapshot.commitmentDeficit > 0 && <strong className="text-red-700 dark:text-red-300">Commitments exceed budget by {formatInr(snapshot.commitmentDeficit)}</strong>}
    </div>
  );
  return (
    <section aria-label="Charges and restarts" className={`cm-muted text-xs ${compact ? 'mt-3' : ''}`}>
      {!compact && totals}
      {history.length > 0 && (
        <details open={history.some(a => a.interrupted)} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3">
          <summary className="cursor-pointer font-semibold">Charges and restarts · {history.filter(a => a.interrupted).length} stopped</summary>
          {compact && totals}
          <div className="max-h-80 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-700">
            {history.slice().sort((a,b) => Number(!!b.interrupted) - Number(!!a.interrupted)).map(a => {
              const proposal = snapshot.restartProposals?.find(p => p.eventId === a.eventId);
              const event = world.events.get(a.eventId);
              const status = a.recovery === 'blocked' ? 'Permanently cancelled' : a.interrupted ? 'Interrupted' :
                a.recovery === 'ordinary' ? 'Eligible for ordinary recovery' : a.status.replace('_', ' ');
              return (
                <div key={a.eventId} className="space-y-1 py-2">
                  <p className="font-semibold">{a.eventId} · {event?.name} · {status} · {formatInr(a.incurred ?? 0)} incurred</p>
                  {!a.attempts && !!event?.sunkCost && <p>Pre-start cancellation charge {formatInr(event.sunkCost)}</p>}
                  {a.attempts?.map(attempt => (
                    <div key={attempt.number}>
                      <p>Attempt {attempt.number} · {attempt.venueId} · Staff {attempt.volunteerIds.join(', ') || 'none'} · Fixed fee {formatInr(attempt.fixedFee)}</p>
                      {attempt.worked.map(w => (
                        <p key={w.slotId}>{w.slotId} · {world.slotMap.get(w.slotId)?.start}–{w.end} · Room {formatInr(w.venueRate)} + staff {formatInr(w.staffRate * attempt.volunteerIds.length)}</p>
                      ))}
                      {attempt.cause && <p>Stopped at {attempt.stoppedAt} · {attempt.cause}</p>}
                    </div>
                  ))}
                  {a.recovery === 'approval' && (!latest ? <p>Review the latest step for restart options.</p> :
                    proposal && snapshot.validation.valid ?
                      <RestartReview key={JSON.stringify(proposal)} proposal={proposal} world={world} onApprove={onApprove} /> :
                      <p>No feasible restart available without changing other bookings.</p>)}
                </div>
              );
            })}
          </div>
        </details>
      )}
    </section>
  );
}
