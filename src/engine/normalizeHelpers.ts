import { sanitizeText } from './sanitize.js';
import type { EventCategory } from './types.js';

const INR_SUFFIXES: ReadonlyArray<readonly [string, number]> = [
  ['thousand', 1_000],
  ['crore', 10_000_000],
  ['lakhs', 100_000],
  ['lakh', 100_000],
  ['lac', 100_000],
  ['cr', 10_000_000],
  ['l', 100_000],
  ['k', 1_000],
];
const VALID_CATEGORIES = new Set<EventCategory>([
  'keynote', 'workshop', 'competition', 'cultural', 'talk', 'other',
]);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readProp(obj: Record<string, unknown>, ...keys: string[]): { value: unknown; key: string | undefined } {
  for (const key of keys) {
    if (Object.hasOwn(obj, key)) {
      const value = Reflect.get(obj, key);
      if (value !== undefined) return { value, key };
    }
  }
  return { value: undefined, key: undefined };
}

export function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is string => typeof item === 'string').map((s) => s.trim());
}

export function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const num = Number(value.trim());
    if (Number.isFinite(num)) return num;
  }
  return undefined;
}

export function parsePercent(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const cleaned = value.trim().split('%').join('').trim();
    const num = Number(cleaned);
    if (cleaned.length > 0 && Number.isFinite(num)) return num;
  }
  return undefined;
}

export function parseInrAmount(raw: unknown): number | undefined {
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.round(raw) : undefined;
  if (typeof raw !== 'string') return undefined;
  let cleaned = raw.trim().toLowerCase();
  for (const token of ['₹', 'inr', 'rs.', 'rs', ',', '_', ' ']) {
    cleaned = cleaned.split(token).join('');
  }
  if (cleaned.length === 0) return undefined;
  let multiplier = 1;
  for (const [suffix, mult] of INR_SUFFIXES) {
    if (cleaned.endsWith(suffix)) {
      multiplier = mult;
      cleaned = cleaned.slice(0, cleaned.length - suffix.length);
      break;
    }
  }
  if (cleaned.length === 0) return undefined;
  const numPart = Number(cleaned);
  if (!Number.isFinite(numPart)) return undefined;
  return Math.round(numPart * multiplier);
}

export function noteAlias(warnings: string[], scope: string, usedKey: string | undefined, canonical: string): void {
  if (usedKey !== undefined && usedKey !== canonical) {
    warnings.push(`${scope}: mapped alias "${usedKey}" -> "${canonical}"`);
  }
}

function normalizeCategory(raw: unknown, warnings: string[], eventId: string): EventCategory {
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase() as EventCategory;
    if (VALID_CATEGORIES.has(lower)) return lower;
    warnings.push(`Event "${eventId}": unknown category "${sanitizeText(raw, 40)}", defaulted to "other"`);
  }
  return 'other';
}

function normalizeUpdateType(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const key = raw.trim().toLowerCase().split('-').join('_').split(' ').join('_');
  switch (key) {
    case 'speaker_cancel':
    case 'speaker_cancellation':
      return 'SPEAKER_CANCEL';
    case 'venue_close':
    case 'venue_closure':
    case 'room_close':
    case 'room_closure':
      return 'VENUE_CLOSE';
    case 'sponsor_withdraw':
    case 'sponsor_withdrawal':
    case 'budget_drop':
    case 'budget_cut':
      return 'SPONSOR_WITHDRAW';
    case 'budget_change':
      return 'BUDGET_CHANGE';
    case 'volunteer_unavailable':
    case 'volunteer_drop':
      return 'VOLUNTEER_UNAVAILABLE';
    case 'attendance_change':
      return 'ATTENDANCE_CHANGE';
    case 'venue_add':
      return 'VENUE_ADD';
    case 'event_cancel':
    case 'event_cancellation':
      return 'EVENT_CANCEL';
    case 'cost_change':
      return 'COST_CHANGE';
    case 'event_add':
      return 'EVENT_ADD';
    default:
      return raw.trim().toUpperCase();
  }
}

export function normalizeVenue(raw: unknown, idx: number, warnings: string[]): Record<string, unknown> {
  if (!isRecord(raw)) return {};
  const id = String(readProp(raw, 'id', 'venueId').value ?? `V${idx + 1}`).trim();
  const capProp = readProp(raw, 'capacity', 'seats', 'maxCapacity');
  noteAlias(warnings, `Venue ${id}`, capProp.key, 'capacity');
  const costProp = readProp(raw, 'costPerSlot', 'cost', 'roomCost');
  noteAlias(warnings, `Venue ${id}`, costProp.key, 'costPerSlot');
  const closedProp = readProp(raw, 'closedSlotIds', 'closedSlots');
  noteAlias(warnings, `Venue ${id}`, closedProp.key, 'closedSlotIds');
  const nameRaw = readProp(raw, 'name', 'title').value;
  return {
    id,
    name: sanitizeText(typeof nameRaw === 'string' && nameRaw.trim() ? nameRaw : id, 120),
    capacity: asNumber(capProp.value),
    costPerSlot: parseInrAmount(costProp.value) ?? 0,
    closedSlotIds: asStringArray(closedProp.value) ?? [],
  };
}

export function normalizeEvent(raw: unknown, idx: number, warnings: string[]): Record<string, unknown> {
  if (!isRecord(raw)) return {};
  const id = String(readProp(raw, 'id', 'eventId').value ?? `E${idx + 1}`).trim();
  const nameRaw = readProp(raw, 'name', 'title').value;
  const prioProp = readProp(raw, 'priority', 'weight', 'importance');
  noteAlias(warnings, `Event ${id}`, prioProp.key, 'priority');
  let priority = asNumber(prioProp.value) ?? 5;
  if (prioProp.value === undefined) warnings.push(`Event ${id}: defaulted priority to 5`);
  if (priority > 10 && priority <= 100) {
    const scaled = Math.max(1, Math.min(10, Math.round(priority / 10)));
    warnings.push(`Event ${id}: scaled priority ${priority} -> ${scaled}`);
    priority = scaled;
  }
  const attProp = readProp(raw, 'expectedAttendance', 'attendance', 'attendees', 'size');
  noteAlias(warnings, `Event ${id}`, attProp.key, 'expectedAttendance');
  const durProp = readProp(raw, 'durationSlots', 'duration');
  noteAlias(warnings, `Event ${id}`, durProp.key, 'durationSlots');
  const volProp = readProp(raw, 'minVolunteers', 'minStaff', 'staff', 'volunteersRequired');
  noteAlias(warnings, `Event ${id}`, volProp.key, 'minVolunteers');
  const baseProp = readProp(raw, 'baseCost', 'cost', 'operatingCost');
  noteAlias(warnings, `Event ${id}`, baseProp.key, 'baseCost');
  const slotProp = readProp(raw, 'scheduledSlotId', 'slotId', 'slot');
  noteAlias(warnings, `Event ${id}`, slotProp.key, 'scheduledSlotId');
  const venueProp = readProp(raw, 'scheduledVenueId', 'venueId', 'roomId', 'room');
  noteAlias(warnings, `Event ${id}`, venueProp.key, 'scheduledVenueId');

  const out: Record<string, unknown> = {
    id,
    name: sanitizeText(typeof nameRaw === 'string' && nameRaw.trim() ? nameRaw : id, 120),
    category: normalizeCategory(readProp(raw, 'category', 'type').value, warnings, id),
    priority,
    expectedAttendance: asNumber(attProp.value),
    durationSlots: asNumber(durProp.value) ?? 1,
    minVolunteers: asNumber(volProp.value) ?? 0,
    baseCost: parseInrAmount(baseProp.value) ?? 0,
  };
  const requiredSkills = asStringArray(readProp(raw, 'requiredSkills', 'skills').value);
  if (requiredSkills !== undefined) Reflect.set(out, 'requiredSkills', requiredSkills);
  const sunkCost = parseInrAmount(readProp(raw, 'sunkCost').value);
  if (sunkCost !== undefined) Reflect.set(out, 'sunkCost', sunkCost);
  const speakerId = readProp(raw, 'speakerId', 'speaker').value;
  if (typeof speakerId === 'string' && speakerId.trim()) Reflect.set(out, 'speakerId', speakerId.trim());
  if (typeof slotProp.value === 'string' && slotProp.value.trim()) Reflect.set(out, 'scheduledSlotId', slotProp.value.trim());
  if (typeof venueProp.value === 'string' && venueProp.value.trim()) Reflect.set(out, 'scheduledVenueId', venueProp.value.trim());
  const allowedSlotIds = asStringArray(readProp(raw, 'allowedSlotIds').value);
  if (allowedSlotIds !== undefined) Reflect.set(out, 'allowedSlotIds', allowedSlotIds);
  if (readProp(raw, 'initialStatus').value === 'completed') Reflect.set(out, 'initialStatus', 'completed');
  return out;
}

export function normalizeUpdate(raw: unknown, idx: number, warnings: string[]): Record<string, unknown> {
  if (!isRecord(raw)) return {};
  const idRaw = readProp(raw, 'id', 'updateId').value;
  const id = typeof idRaw === 'string' && idRaw.trim() ? idRaw.trim() : `U${idx + 1}`;
  if (idRaw === undefined) warnings.push(`Update #${idx + 1}: auto-generated id "${id}"`);
  const atProp = readProp(raw, 'atSlotId', 'atSlot', 'effectiveAt', 'slot');
  noteAlias(warnings, `Update ${id}`, atProp.key, 'atSlotId');
  const typeRaw = readProp(raw, 'type', 'kind').value;
  const type = normalizeUpdateType(typeRaw);
  if (typeof typeRaw === 'string' && type !== typeRaw) {
    warnings.push(`Update ${id}: normalized type "${sanitizeText(typeRaw, 40)}" -> "${type}"`);
  }

  const out: Record<string, unknown> = {
    id, type,
    atSlotId: typeof atProp.value === 'string' && atProp.value.trim() ? atProp.value.trim() : null,
  };
  const desc = readProp(raw, 'description', 'reason', 'message').value;
  if (typeof desc === 'string' && desc.trim()) Reflect.set(out, 'description', sanitizeText(desc, 240));
  const completed = asStringArray(readProp(raw, 'completedEventIds').value);
  if (completed !== undefined) Reflect.set(out, 'completedEventIds', completed);
  const slotIds = asStringArray(readProp(raw, 'slotIds').value);
  if (slotIds !== undefined) Reflect.set(out, 'slotIds', slotIds);

  if (type === 'SPEAKER_CANCEL') {
    const spk = readProp(raw, 'speakerId', 'speaker').value;
    const ev = readProp(raw, 'eventId').value;
    if (typeof spk === 'string' && spk.trim()) Reflect.set(out, 'speakerId', spk.trim());
    if (typeof ev === 'string' && ev.trim()) Reflect.set(out, 'eventId', ev.trim());
  } else if (type === 'VENUE_CLOSE') {
    const plural = asStringArray(readProp(raw, 'venueIds', 'venues', 'rooms').value);
    const single = readProp(raw, 'venueId', 'roomId', 'room').value;
    if (plural !== undefined) Reflect.set(out, 'venueIds', plural);
    else if (typeof single === 'string' && single.trim()) {
      warnings.push(`Update ${id}: promoted singular venueId "${single.trim()}" -> venueIds`);
      Reflect.set(out, 'venueIds', [single.trim()]);
    }
  } else if (type === 'SPONSOR_WITHDRAW') {
    const amount = parseInrAmount(readProp(raw, 'amount', 'cut', 'loss').value);
    const percent = parsePercent(readProp(raw, 'percent', 'percentCut', 'pct').value);
    const sponsor = readProp(raw, 'sponsorName', 'sponsor').value;
    if (amount !== undefined) Reflect.set(out, 'amount', amount);
    if (percent !== undefined) Reflect.set(out, 'percent', percent);
    if (typeof sponsor === 'string' && sponsor.trim()) Reflect.set(out, 'sponsorName', sanitizeText(sponsor, 100));
  } else if (type === 'BUDGET_CHANGE') {
    const newBudget = parseInrAmount(readProp(raw, 'newBudget', 'budget').value);
    const delta = parseInrAmount(readProp(raw, 'delta', 'amount').value);
    const percentDelta = parsePercent(readProp(raw, 'percentDelta').value);
    if (newBudget !== undefined) Reflect.set(out, 'newBudget', newBudget);
    if (delta !== undefined) Reflect.set(out, 'delta', delta);
    if (percentDelta !== undefined) Reflect.set(out, 'percentDelta', percentDelta);
  } else if (type === 'VOLUNTEER_UNAVAILABLE') {
    const plural = asStringArray(readProp(raw, 'volunteerIds', 'volunteers').value);
    const single = readProp(raw, 'volunteerId').value;
    if (plural !== undefined) Reflect.set(out, 'volunteerIds', plural);
    else if (typeof single === 'string' && single.trim()) {
      warnings.push(`Update ${id}: promoted singular volunteerId "${single.trim()}" -> volunteerIds`);
      Reflect.set(out, 'volunteerIds', [single.trim()]);
    }
  } else if (type === 'ATTENDANCE_CHANGE') {
    Reflect.set(out, 'eventId', readProp(raw, 'eventId').value);
    Reflect.set(out, 'expectedAttendance', asNumber(readProp(raw, 'expectedAttendance', 'attendance').value));
  } else if (type === 'VENUE_ADD') {
    Reflect.set(out, 'venue', normalizeVenue(readProp(raw, 'venue').value, idx, warnings));
  } else if (type === 'EVENT_CANCEL') {
    Reflect.set(out, 'eventId', readProp(raw, 'eventId').value);
  } else if (type === 'COST_CHANGE') {
    for (const k of ['eventId', 'venueId'] as const) {
      const v = readProp(raw, k).value;
      if (typeof v === 'string' && v.trim()) Reflect.set(out, k, v.trim());
    }
    for (const k of ['baseCost', 'costPerSlot', 'volunteerCostPerSlot', 'fixedOverhead'] as const) {
      const v = parseInrAmount(readProp(raw, k).value);
      if (v !== undefined) Reflect.set(out, k, v);
    }
  } else if (type === 'EVENT_ADD') {
    Reflect.set(out, 'event', normalizeEvent(readProp(raw, 'event').value, idx, warnings));
  }
  return out;
}
