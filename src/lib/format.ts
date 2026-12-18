import type { EventStatus, Slot, StepDisposition } from '../engine';

export function formatInr(amount: number): string {
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded).toLocaleString('en-IN');
  return rounded < 0 ? `-₹${abs}` : `₹${abs}`;
}

export function formatSignedInr(delta: number): string {
  const rounded = Math.round(delta);
  if (rounded === 0) return '₹0';
  return rounded > 0 ? `+${formatInr(rounded)}` : formatInr(rounded);
}

export function formatSlotShort(slot: Slot | undefined): string {
  if (!slot) return 'Unscheduled';
  return `${slot.id} · Day ${slot.day} ${slot.start}–${slot.end}`;
}

export function getStatusMeta(
  status: EventStatus,
  locked: boolean,
): { label: string; badgeClass: string } {
  if (status === 'completed') {
    return {
      label: locked ? 'Completed' : 'Completed',
      badgeClass:
        'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200 border-emerald-300 dark:border-emerald-800',
    };
  }
  if (status === 'in_progress') {
    return {
      label: locked ? 'In Progress' : 'In Progress',
      badgeClass:
        'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200 border-sky-300 dark:border-sky-800',
    };
  }
  if (status === 'scheduled') {
    return {
      label: 'Scheduled',
      badgeClass:
        'bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200 border-blue-300 dark:border-blue-800',
    };
  }
  return {
    label: 'Cancelled',
    badgeClass:
      'bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200 border-rose-300 dark:border-rose-800',
  };
}

export function getDispositionLabel(disposition: StepDisposition): string | null {
  switch (disposition) {
    case 'moved':
      return 'Moved';
    case 'restaffed':
      return 'Restaffed';
    case 'cancelled_now':
      return 'Cancelled This Step';
    case 'reinstated':
      return 'Reinstated';
    case 'locked':
      return 'Locked';
    default:
      return null;
  }
}

export function getActionBadgeClass(action: string): string {
  switch (action) {
    case 'cancelled':
      return 'bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200';
    case 'locked':
      return 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200';
    case 'reinstated':
      return 'bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200';
    case 'moved_venue':
    case 'moved_slot':
    case 'moved_slot_and_venue':
      return 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200';
    case 'restaffed':
      return 'bg-indigo-100 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-200';
    default:
      return 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200';
  }
}
