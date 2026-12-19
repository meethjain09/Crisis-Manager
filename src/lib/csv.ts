import { escapeCsvCell, type Snapshot, type SolveResult, type WorldState } from '../engine';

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
] as const;

function toCsvRow(cells: readonly (string | number | boolean | null | undefined)[]): string {
  return cells.map((cell) => escapeCsvCell(cell)).join(',');
}

function summaryRow(label: string, value: number): string {
  const blanks: string[] = Array.from({ length: 17 }, () => '');
  return toCsvRow(['SUMMARY', label, ...blanks, value]);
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
      ]),
    );
  }

  lines.push('');
  lines.push(summaryRow('Fixed Overhead', snapshot.fixedOverhead));
  lines.push(summaryRow('Locked Spend', snapshot.lockedSpend));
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
    ]),
  );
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
      ]),
    );
  }

  return `${lines.join('\n')}\n`;
}

export function exportSolveResultToJson(result: SolveResult): string {
  return `${JSON.stringify(result, null, 2)}\n`;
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
