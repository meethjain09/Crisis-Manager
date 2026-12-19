import { generateSecureId, sanitizeText, type Scenario, type Slot, type Update } from '../../engine';

export function getLatestUpdateClockSlot(scenario: Scenario): Slot | undefined {
  let latest: Slot | undefined;
  for (const upd of scenario.updates) {
    if (upd.atSlotId === null) continue;
    const slot = scenario.slots.find((s) => s.id === upd.atSlotId);
    if (slot && (latest === undefined || slot.index > latest.index)) latest = slot;
  }
  return latest;
}

export type DisruptionFormType =
  | 'VENUE_CLOSE'
  | 'SPONSOR_WITHDRAW'
  | 'BUDGET_CHANGE'
  | 'SPEAKER_CANCEL'
  | 'VOLUNTEER_UNAVAILABLE'
  | 'ATTENDANCE_CHANGE'
  | 'EVENT_CANCEL';

export interface DisruptionFormValues {
  type: DisruptionFormType;
  atSlotId: string;
  selectedVenues: string[];
  sponsorMode: 'percent' | 'amount';
  sponsorValue: string;
  sponsorName: string;
  budgetMode: 'newBudget' | 'delta';
  budgetValue: string;
  speakerEventId: string;
  selectedVols: string[];
  targetEventId: string;
  newAttendance: string;
  description: string;
}

export function buildDisruptionUpdate(
  scenario: Scenario,
  values: DisruptionFormValues,
): { update?: Update; error?: string } {
  const id = generateSecureId('U_LIVE');
  const slotOrNull = values.atSlotId === '' ? null : values.atSlotId;
  const latestClockSlot = getLatestUpdateClockSlot(scenario);
  if (latestClockSlot !== undefined) {
    const selectedIdx = slotOrNull === null ? -1 : (scenario.slots.find((s) => s.id === slotOrNull)?.index ?? -1);
    if (slotOrNull === null || selectedIdx < latestClockSlot.index) {
      return { error: `Cannot backdate disruption before current effective clock (${latestClockSlot.id}).` };
    }
  }
  const cleanDesc = sanitizeText(values.description, 200);
  const base = {
    id,
    atSlotId: slotOrNull,
    ...(cleanDesc ? { description: cleanDesc } : {}),
  };

  switch (values.type) {
    case 'VENUE_CLOSE':
      if (values.selectedVenues.length === 0) {
        return { error: 'Select at least one venue to close.' };
      }
      return { update: { ...base, type: 'VENUE_CLOSE', venueIds: values.selectedVenues } };

    case 'SPONSOR_WITHDRAW': {
      const num = Number(values.sponsorValue);
      if (!Number.isFinite(num) || num <= 0 || (values.sponsorMode === 'percent' && num > 100)) {
        return {
          error:
            values.sponsorMode === 'percent'
              ? 'Percent must be between 1 and 100.'
              : 'Amount must be > 0.',
        };
      }
      const cleanSponsor = sanitizeText(values.sponsorName, 80);
      return {
        update: {
          ...base,
          type: 'SPONSOR_WITHDRAW',
          ...(values.sponsorMode === 'percent' ? { percent: num } : { amount: Math.round(num) }),
          ...(cleanSponsor ? { sponsorName: cleanSponsor } : {}),
        },
      };
    }

    case 'BUDGET_CHANGE': {
      const num = Math.round(Number(values.budgetValue));
      if (!Number.isFinite(num) || (values.budgetMode === 'newBudget' && num < 0)) {
        return {
          error:
            values.budgetMode === 'newBudget'
              ? 'New budget must be >= 0.'
              : 'Enter a valid integer delta.',
        };
      }
      return {
        update: {
          ...base,
          type: 'BUDGET_CHANGE',
          ...(values.budgetMode === 'newBudget' ? { newBudget: num } : { delta: num }),
        },
      };
    }

    case 'SPEAKER_CANCEL': {
      const ev = scenario.events.find((e) => e.id === values.speakerEventId);
      if (!ev) return { error: 'Select a valid event.' };
      return {
        update: {
          ...base,
          type: 'SPEAKER_CANCEL',
          ...(ev.speakerId ? { speakerId: ev.speakerId } : { eventId: ev.id }),
        },
      };
    }

    case 'VOLUNTEER_UNAVAILABLE':
      if (values.selectedVols.length === 0) {
        return { error: 'Select at least one volunteer.' };
      }
      return { update: { ...base, type: 'VOLUNTEER_UNAVAILABLE', volunteerIds: values.selectedVols } };

    case 'ATTENDANCE_CHANGE': {
      const att = Math.round(Number(values.newAttendance));
      if (!values.targetEventId || !Number.isFinite(att) || att < 0) {
        return { error: 'Enter a valid non-negative attendance integer.' };
      }
      return {
        update: {
          ...base,
          type: 'ATTENDANCE_CHANGE',
          eventId: values.targetEventId,
          expectedAttendance: att,
        },
      };
    }

    case 'EVENT_CANCEL':
      if (!values.targetEventId) return { error: 'Select an event to cancel.' };
      return { update: { ...base, type: 'EVENT_CANCEL', eventId: values.targetEventId } };
  }
}
