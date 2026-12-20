import {
  isBlankInput,
  parseStrictInrField,
  parseStrictNumberField,
  parseStrictPercentField,
} from './normalizeStrict.js';
import { ScenarioInputError, sanitizeText } from './sanitize.js';
import type { EventCategory } from './types.js';

export {
  asNumber,
  isBlankInput,
  parseInrAmount,
  parsePercent,
  parseStrictInrField,
  parseStrictNumberField,
  parseStrictPercentField,
} from './normalizeStrict.js';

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

export function asStringArray(value: unknown, field: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new ScenarioInputError('SCHEMA_INVALID', `${field}: expected a list of strings`);
  }
  return value.map((s: string) => s.trim());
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
    case 'speaker_cancellation': return 'SPEAKER_CANCEL';
    case 'venue_close':
    case 'venue_closure':
    case 'room_close':
    case 'room_closure': return 'VENUE_CLOSE';
    case 'sponsor_withdraw':
    case 'sponsor_withdrawal':
    case 'budget_drop':
    case 'budget_cut': return 'SPONSOR_WITHDRAW';
    case 'budget_change':
    case 'budget_grant': return 'BUDGET_CHANGE';
    case 'volunteer_unavailable':
    case 'volunteer_drop': return 'VOLUNTEER_UNAVAILABLE';
    case 'attendance_change': return 'ATTENDANCE_CHANGE';
    case 'venue_add': return 'VENUE_ADD';
    case 'event_cancel':
    case 'event_cancellation': return 'EVENT_CANCEL';
    case 'cost_change': return 'COST_CHANGE';
    case 'event_add': return 'EVENT_ADD';
    default: return raw.trim().toUpperCase();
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
    capacity: parseStrictNumberField(capProp.value, `Venue ${id}.capacity`),
    costPerSlot: parseStrictInrField(costProp.value, `Venue ${id}.costPerSlot`, 0, warnings),
    closedSlotIds: asStringArray(closedProp.value, `Venue ${id}.closedSlotIds`) ?? [],
  };
}

export function normalizeEvent(raw: unknown, idx: number, warnings: string[]): Record<string, unknown> {
  if (!isRecord(raw)) return {};
  const id = String(readProp(raw, 'id', 'eventId').value ?? `E${idx + 1}`).trim();
  const nameRaw = readProp(raw, 'name', 'title').value;
  const prioProp = readProp(raw, 'priority', 'weight', 'importance');
  noteAlias(warnings, `Event ${id}`, prioProp.key, 'priority');
  let priority = parseStrictNumberField(prioProp.value, `Event ${id}.priority`, 5, warnings) ?? 5;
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
    expectedAttendance: parseStrictNumberField(attProp.value, `Event ${id}.expectedAttendance`),
    durationSlots: parseStrictNumberField(durProp.value, `Event ${id}.durationSlots`, 1),
    minVolunteers: parseStrictNumberField(volProp.value, `Event ${id}.minVolunteers`, 0),
    baseCost: parseStrictInrField(baseProp.value, `Event ${id}.baseCost`, 0, warnings),
  };
  const requiredSkills = asStringArray(readProp(raw, 'requiredSkills', 'skills').value, `Event ${id}.requiredSkills`);
  if (requiredSkills !== undefined) Reflect.set(out, 'requiredSkills', requiredSkills);
  const sunkRaw = readProp(raw, 'sunkCost').value;
  if (!isBlankInput(sunkRaw)) Reflect.set(out, 'sunkCost', parseStrictInrField(sunkRaw, `Event ${id}.sunkCost`));
  const speakerId = readProp(raw, 'speakerId', 'speaker').value;
  if (typeof speakerId === 'string' && speakerId.trim()) Reflect.set(out, 'speakerId', speakerId.trim());
  if (typeof slotProp.value === 'string' && slotProp.value.trim()) Reflect.set(out, 'scheduledSlotId', slotProp.value.trim());
  if (typeof venueProp.value === 'string' && venueProp.value.trim()) Reflect.set(out, 'scheduledVenueId', venueProp.value.trim());
  const allowedSlotIds = asStringArray(readProp(raw, 'allowedSlotIds').value, `Event ${id}.allowedSlotIds`);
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
  const completed = asStringArray(readProp(raw, 'completedEventIds').value, `Update ${id}.completedEventIds`);
  if (completed !== undefined) Reflect.set(out, 'completedEventIds', completed);
  const slotIds = asStringArray(readProp(raw, 'slotIds').value, `Update ${id}.slotIds`);
  if (slotIds !== undefined) Reflect.set(out, 'slotIds', slotIds);

  if (type === 'RESTART_APPROVE') {
    Reflect.set(out, 'proposal', readProp(raw, 'proposal').value);
  } else if (type === 'SPEAKER_CANCEL') {
    const spk = readProp(raw, 'speakerId', 'speaker').value;
    const ev = readProp(raw, 'eventId').value;
    if (typeof spk === 'string' && spk.trim()) Reflect.set(out, 'speakerId', spk.trim());
    if (typeof ev === 'string' && ev.trim()) Reflect.set(out, 'eventId', ev.trim());
  } else if (type === 'VENUE_CLOSE') {
    const plural = asStringArray(readProp(raw, 'venueIds', 'venues', 'rooms').value, `Update ${id}.venueIds`);
    const single = readProp(raw, 'venueId', 'roomId', 'room').value;
    if (plural !== undefined) Reflect.set(out, 'venueIds', plural);
    else if (typeof single === 'string' && single.trim()) {
      warnings.push(`Update ${id}: promoted singular venueId "${single.trim()}" -> venueIds`);
      Reflect.set(out, 'venueIds', [single.trim()]);
    }
  } else if (type === 'SPONSOR_WITHDRAW') {
    const amount = parseStrictInrField(readProp(raw, 'amount', 'cut', 'loss').value, `Update ${id}.amount`);
    const percent = parseStrictPercentField(readProp(raw, 'percent', 'percentCut', 'pct').value, `Update ${id}.percent`);
    const newBudget = parseStrictInrField(readProp(raw, 'newBudget', 'revisedBudget').value, `Update ${id}.newBudget`);
    const sponsor = readProp(raw, 'sponsorName', 'sponsor').value;
    if (amount === undefined && percent === undefined && newBudget !== undefined) {
      Reflect.set(out, 'type', 'BUDGET_CHANGE');
      Reflect.set(out, 'newBudget', newBudget);
      warnings.push(`Update ${id}: mapped SPONSOR_WITHDRAW with newBudget -> BUDGET_CHANGE`);
    } else {
      if (amount !== undefined) Reflect.set(out, 'amount', amount);
      if (percent !== undefined) Reflect.set(out, 'percent', percent);
      if (typeof sponsor === 'string' && sponsor.trim()) Reflect.set(out, 'sponsorName', sanitizeText(sponsor, 100));
    }
  } else if (type === 'BUDGET_CHANGE') {
    const newBudget = parseStrictInrField(readProp(raw, 'newBudget', 'budget').value, `Update ${id}.newBudget`);
    const delta = parseStrictInrField(readProp(raw, 'delta', 'amount').value, `Update ${id}.delta`);
    const percentDelta = parseStrictPercentField(readProp(raw, 'percentDelta').value, `Update ${id}.percentDelta`);
    if (newBudget !== undefined) Reflect.set(out, 'newBudget', newBudget);
    if (delta !== undefined) Reflect.set(out, 'delta', delta);
    if (percentDelta !== undefined) Reflect.set(out, 'percentDelta', percentDelta);
  } else if (type === 'VOLUNTEER_UNAVAILABLE') {
    const plural = asStringArray(readProp(raw, 'volunteerIds', 'volunteers').value, `Update ${id}.volunteerIds`);
    const single = readProp(raw, 'volunteerId').value;
    if (plural !== undefined) Reflect.set(out, 'volunteerIds', plural);
    else if (typeof single === 'string' && single.trim()) {
      warnings.push(`Update ${id}: promoted singular volunteerId "${single.trim()}" -> volunteerIds`);
      Reflect.set(out, 'volunteerIds', [single.trim()]);
    }
  } else if (type === 'ATTENDANCE_CHANGE') {
    Reflect.set(out, 'eventId', readProp(raw, 'eventId').value);
    Reflect.set(out, 'expectedAttendance', parseStrictNumberField(readProp(raw, 'expectedAttendance', 'newAttendance', 'attendance').value, `Update ${id}.expectedAttendance`));
  } else if (type === 'VENUE_ADD') {
    Reflect.set(out, 'venue', normalizeVenue(readProp(raw, 'venue').value, idx, warnings));
  } else if (type === 'EVENT_CANCEL') {
    Reflect.set(out, 'eventId', readProp(raw, 'eventId').value);
  } else if (type === 'COST_CHANGE') {
    for (const k of ['eventId', 'venueId'] as const) {
      const v = readProp(raw, k).value;
      if (typeof v === 'string' && v.trim()) Reflect.set(out, k, v.trim());
    }
    const costAliasMap: ReadonlyArray<readonly [string, ...string[]]> = [
      ['baseCost', 'newBaseCost'],
      ['costPerSlot', 'newVenueCostPerSlot', 'newCostPerSlot'],
      ['volunteerCostPerSlot', 'newVolunteerCostPerSlot'],
      ['fixedOverhead', 'newFixedOverhead'],
    ];
    for (const [canonical, ...aliases] of costAliasMap) {
      const v = parseStrictInrField(readProp(raw, canonical, ...aliases).value, `Update ${id}.${canonical}`);
      if (v !== undefined) Reflect.set(out, canonical, v);
    }
  } else if (type === 'EVENT_ADD') {
    Reflect.set(out, 'event', normalizeEvent(readProp(raw, 'event').value, idx, warnings));
  }
  return out;
}
