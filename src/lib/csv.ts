import { escapeCsvCell, type Scenario, type Snapshot, type SolveResult, type WorldState } from '../engine';
import { isSlotBeforeClock } from '../engine/slots';

const SCHEDULE_HEADERS = [
  'Event ID',
  'Event Name',
  'Category',
  'Priority',
  'Attendance',
  'Status',
  'Locked',
  'Disposition',
  'Slot(s)',
  'Room ID',
  'Room Name',
  'Room Capacity',
  'Staff Count',
  'Min Staff',
  'Volunteer IDs',
  'Base Cost (INR)',
  'Venue Cost (INR)',
  'Staff Cost (INR)',
  'Sunk Cost (INR)',
  'Total Cost (INR)',
  'Schedule Step',
  'Scenario Revision',
  'Rules Version',
  'Attempts JSON',
  'Incurred Cost (INR)',
] as const;

const CHANGELOG_HEADERS = [
  'Step',
  'Update ID',
  'Event ID',
  'Action',
  'From Slot',
  'From Room',
  'To Slot',
  'To Room',
  'Reason Code',
  'Reason',
  'Cost Before (INR)',
  'Cost After (INR)',
  'Cost Delta (INR)',
  'Scenario Revision',
  'Rules Version',
  'From Volunteer IDs',
  'To Volunteer IDs',
  'From Slot IDs',
  'To Slot IDs',
  'Status Before',
  'Status After',
  'Row Type',
  'Delta (INR)',
  'Summary',
  'Cause',
] as const;

function toCsvRow(cells: readonly (string | number | boolean | null | undefined)[]): string {
  return cells.map((cell) => escapeCsvCell(cell)).join(',');
}

function summaryRow(label: string, value: number): string {
  const costColumn = SCHEDULE_HEADERS.indexOf('Total Cost (INR)');
  return toCsvRow(SCHEDULE_HEADERS.map((_, index) => {
    if (index === 0) return 'SUMMARY';
    if (index === 1) return label;
    return index === costColumn ? value : '';
  }));
}

export function exportScheduleToCsv(world: WorldState, snapshot: Snapshot): string {
  const lines: string[] = [toCsvRow(SCHEDULE_HEADERS)];

  for (const assignment of snapshot.assignments) {
    const event = world.events.get(assignment.eventId);
    const venue = assignment.venueId !== null ? world.venues.get(assignment.venueId) : undefined;
    lines.push(
      toCsvRow([
        assignment.eventId,
        event?.name ?? assignment.eventId,
        event?.category ?? 'other',
        assignment.effectivePriority ?? event?.priority ?? '',
        assignment.effectiveAttendance ?? event?.expectedAttendance ?? '',
        assignment.status,
        assignment.locked ? 'true' : 'false',
        assignment.disposition,
        assignment.slotIds.join(' | '),
        assignment.venueId ?? '',
        venue?.name ?? '',
        venue?.capacity ?? '',
        assignment.volunteerIds.length,
        event?.minVolunteers ?? '',
        assignment.volunteerIds.join(' | '),
        assignment.cost.base,
        assignment.cost.venue,
        assignment.cost.staff,
        assignment.cost.sunk,
        assignment.cost.total,
        snapshot.step,
        snapshot.scenarioRevision ?? '',
        snapshot.rulesVersion ?? '',
        JSON.stringify(assignment.attempts ?? []),
        assignment.incurred ?? 0,
      ]),
    );
  }

  lines.push('');
  lines.push(summaryRow('Fixed Overhead', snapshot.fixedOverhead));
  lines.push(summaryRow('Locked Spend', snapshot.lockedSpend));
  lines.push(summaryRow('Incurred Spend', snapshot.incurredSpend));
  lines.push(summaryRow('Total Spend', snapshot.totalSpend));
  lines.push(summaryRow('Revised Budget', snapshot.budget));
  lines.push(summaryRow('Remaining Funds', snapshot.remainingFunds));
  const completedCount = snapshot.assignments.filter((a) => a.status === 'completed').length;
  const inProgressCount = snapshot.assignments.filter((a) => a.status === 'in_progress').length;
  const scheduledCount = snapshot.assignments.filter((a) => a.status === 'scheduled').length;
  const cancelledCount = snapshot.assignments.filter((a) => a.status === 'cancelled').length;
  lines.push(
    toCsvRow([
      'SUMMARY',
      'Unassigned Volunteers (Full Fest)',
      snapshot.unassignedVolunteerIds.join(' | '),
      ...Array.from({ length: 22 }, () => ''),
    ]),
  );
  const futureFreeStaff = Object.fromEntries(
    world.slots
      .filter((slot) => !isSlotBeforeClock(world.slotMap, slot.id, snapshot.clockSlotId))
      .map((slot) => [slot.id, snapshot.unassignedBySlot[slot.id] ?? []]),
  );
  lines.push(toCsvRow(['SUMMARY', 'Future Free Staff by Slot (JSON)', JSON.stringify(futureFreeStaff), ...Array.from({ length: 22 }, () => '')]));
  lines.push(summaryRow('Completed Events', completedCount));
  lines.push(summaryRow('In-Progress Events', inProgressCount));
  lines.push(summaryRow('Scheduled Events', scheduledCount));
  lines.push(summaryRow('Cancelled Events', cancelledCount));

  return `${lines.join('\n')}\n`;
}

export function exportChangeLogToCsv(snapshot: Snapshot): string {
  const lines: string[] = [toCsvRow(CHANGELOG_HEADERS)];

  for (const entry of snapshot.changeLog) {
    lines.push(
      toCsvRow([
        snapshot.step,
        entry.updateId ?? 'STEP_0',
        entry.eventId,
        entry.action,
        entry.from?.slotId ?? '',
        entry.from?.venueId ?? '',
        entry.to?.slotId ?? '',
        entry.to?.venueId ?? '',
        entry.reasonCode,
        entry.reason,
        entry.costBefore ?? '',
        entry.costAfter ?? '',
        entry.costDelta ?? '',
        snapshot.scenarioRevision ?? '',
        snapshot.rulesVersion ?? '',
        entry.from?.volunteerIds.join(' | ') ?? '',
        entry.to?.volunteerIds.join(' | ') ?? '',
        entry.from?.slotIds?.join(' | ') ?? (entry.from?.slotId ?? ''),
        entry.to?.slotIds?.join(' | ') ?? (entry.to?.slotId ?? ''),
        entry.statusBefore ?? '',
        entry.statusAfter ?? '',
        'event',
        '',
        '',
        entry.cause ?? '',
      ]),
    );
  }

  const stepRow = (rowType: string, delta: number, label: string) => toCsvRow([
    snapshot.step, snapshot.updateId ?? 'STEP_0', '', rowType, '', '', '', '', '', snapshot.updateSummary,
    '', '', '', snapshot.scenarioRevision ?? '', snapshot.rulesVersion ?? '', '', '', '', '', '', '',
    rowType, delta, label, snapshot.updateSummary,
  ]);
  lines.push(stepRow('budget_cap', snapshot.impact.budgetAfter - snapshot.impact.budgetBefore, 'Budget Cap Delta (INR)'));
  lines.push(stepRow('overhead', snapshot.impact.overheadDelta ?? 0, 'Fixed Overhead Delta (INR)'));
  lines.push(stepRow('spend', snapshot.impact.spendDelta, 'Total Spend Delta (INR)'));
  const budgetDelta = snapshot.impact.budgetAfter - snapshot.impact.budgetBefore;
  if (snapshot.changeLog.length === 0 && budgetDelta === 0 && (snapshot.impact.overheadDelta ?? 0) === 0 && snapshot.impact.spendDelta === 0) {
    lines.push(stepRow('no_op', 0, 'No event or financial changes'));
  }
  lines.push(stepRow('summary', snapshot.impact.spendDelta, 'Step accounting summary'));

  return `${lines.join('\n')}\n`;
}

export function exportSolveResultToJson(result: SolveResult, scenario?: Scenario, selectedStep = result.final.step): string {
  return `${JSON.stringify(scenario ? { ...result, scenario, selectedStep } : result, null, 2)}\n`;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
