import { parseCsvToRawScenario } from './csvImport.js';
import { DEFAULT_SLOT_END, DEFAULT_SLOT_START, type CsvImportDefaults } from './defaults.js';
import {
  asStringArray,
  isRecord,
  normalizeEvent,
  normalizeUpdate,
  normalizeVenue,
  noteAlias,
  parseStrictInrField,
  parseStrictNumberField,
  readProp,
} from './normalizeHelpers.js';
import { assertSafeUploadPayload, sanitizeText, ScenarioInputError } from './sanitize.js';
import { safeParseScenarioStrict } from './schema.js';
import type { Scenario } from './types.js';

export { parseInrAmount } from './normalizeHelpers.js';

function readArray(value: unknown, field: string): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new ScenarioInputError('SCHEMA_INVALID', `${field}: expected an array`);
  }
  return value;
}

export function normalizeScenarioInput(
  rawInput: unknown,
  csvDefaults?: Partial<CsvImportDefaults>,
): { scenario: Scenario; warnings: string[] } {
  let root: unknown = rawInput;
  const warnings: string[] = [];
  if (typeof rawInput === 'string') {
    assertSafeUploadPayload(rawInput);
    const trimmed = (rawInput.startsWith('\uFEFF') ? rawInput.slice(1) : rawInput).trimStart();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        root = JSON.parse(trimmed) as unknown;
      } catch (err) {
        throw new ScenarioInputError('PARSE_ERROR', `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`);
      }
    } else {
      const csvParsed = parseCsvToRawScenario(rawInput, csvDefaults);
      root = csvParsed.rawScenario;
      warnings.push(...csvParsed.warnings);
    }
  }
  if (!isRecord(root)) {
    throw new ScenarioInputError('SCHEMA_INVALID', 'Scenario root must be a JSON object');
  }
  const nameRaw = readProp(root, 'name', 'title').value;
  if (nameRaw === undefined) warnings.push('Root: defaulted name to "Imported Festival Scenario"');
  const attProp = readProp(root, 'totalAttendees', 'attendees', 'festivalAttendees');
  noteAlias(warnings, 'Root', attProp.key, 'totalAttendees');
  const budgetProp = readProp(root, 'budget', 'availableBudget', 'remainingBudget', 'totalBudget');
  noteAlias(warnings, 'Root', budgetProp.key, 'budget');
  const slotsProp = readProp(root, 'slots', 'timetable', 'timeSlots');
  noteAlias(warnings, 'Root', slotsProp.key, 'slots');
  const venuesProp = readProp(root, 'venues', 'rooms', 'halls');
  noteAlias(warnings, 'Root', venuesProp.key, 'venues');
  const eventsProp = readProp(root, 'events', 'schedule', 'sessions');
  noteAlias(warnings, 'Root', eventsProp.key, 'events');
  const volsProp = readProp(root, 'volunteers', 'staff', 'volunteerShifts');
  noteAlias(warnings, 'Root', volsProp.key, 'volunteers');
  const costsProp = readProp(root, 'operatingCosts', 'costs');
  noteAlias(warnings, 'Root', costsProp.key, 'operatingCosts');
  const updatesProp = readProp(root, 'updates', 'disruptions', 'changes');
  noteAlias(warnings, 'Root', updatesProp.key, 'updates');

  const rawSlots = readArray(slotsProp.value, 'Root.slots');
  const slots = rawSlots.map((item, idx) => {
    if (!isRecord(item)) return {};
    const id = String(readProp(item, 'id', 'slotId').value ?? `S${idx + 1}`).trim();
    const indexVal = parseStrictNumberField(readProp(item, 'index', 'order').value, `Slot ${id}.index`);
    if (indexVal === undefined) warnings.push(`Slot ${id}: auto-assigned index ${idx}`);
    const slotOut: Record<string, unknown> = {
      id,
      index: indexVal ?? idx,
      day: parseStrictNumberField(readProp(item, 'day').value, `Slot ${id}.day`, 1) ?? 1,
      start: typeof readProp(item, 'start').value === 'string' ? readProp(item, 'start').value : DEFAULT_SLOT_START,
      end: typeof readProp(item, 'end').value === 'string' ? readProp(item, 'end').value : DEFAULT_SLOT_END,
    };
    const label = readProp(item, 'label').value;
    if (typeof label === 'string' && label.trim()) Reflect.set(slotOut, 'label', sanitizeText(label, 80));
    return slotOut;
  });

  const allSlotIds = slots
    .map((s) => Reflect.get(s, 'id'))
    .filter((v): v is string => typeof v === 'string' && v.length > 0);
  const venues = readArray(venuesProp.value, 'Root.venues').map((v, i) => normalizeVenue(v, i, warnings));
  const events = readArray(eventsProp.value, 'Root.events').map((e, i) => normalizeEvent(e, i, warnings));
  const volunteers = readArray(volsProp.value, 'Root.volunteers').map((v, i) => {
    if (!isRecord(v)) return {};
    const id = String(readProp(v, 'id', 'volunteerId').value ?? `VOL${i + 1}`).trim();
    const availProp = readProp(v, 'availableSlotIds', 'shifts', 'slots');
    noteAlias(warnings, `Volunteer ${id}`, availProp.key, 'availableSlotIds');
    const availableSlotIds = asStringArray(availProp.value, `Volunteer ${id}.availableSlotIds`) ?? [...allSlotIds];
    if (availProp.value === undefined) warnings.push(`Volunteer ${id}: defaulted availableSlotIds to all slots`);
    const volOut: Record<string, unknown> = {
      id,
      name: sanitizeText(String(readProp(v, 'name').value ?? id), 100),
      availableSlotIds,
    };
    const maxSlots = parseStrictNumberField(readProp(v, 'maxSlots').value, `Volunteer ${id}.maxSlots`);
    if (maxSlots !== undefined) Reflect.set(volOut, 'maxSlots', maxSlots);
    const skills = asStringArray(readProp(v, 'skills').value, `Volunteer ${id}.skills`);
    if (skills !== undefined) Reflect.set(volOut, 'skills', skills);
    return volOut;
  });

  const rawCosts = isRecord(costsProp.value) ? costsProp.value : {};
  const volCostProp = readProp(rawCosts, 'volunteerCostPerSlot', 'staffCostPerSlot', 'staffRate');
  const rootVolCostProp = readProp(root, 'volunteerCostPerSlot', 'staffCostPerSlot', 'staffRate');
  const overheadProp = readProp(rawCosts, 'fixedOverhead', 'overhead');
  const rootOverheadProp = readProp(root, 'fixedOverhead', 'overhead');
  const operatingCosts = {
    volunteerCostPerSlot:
      parseStrictInrField(volCostProp.value ?? rootVolCostProp.value, 'operatingCosts.volunteerCostPerSlot', 0) ?? 0,
    fixedOverhead:
      parseStrictInrField(overheadProp.value ?? rootOverheadProp.value, 'operatingCosts.fixedOverhead', 0) ?? 0,
  };
  const updates = readArray(updatesProp.value, 'Root.updates').map((u, i) => normalizeUpdate(u, i, warnings));

  const candidate: Record<string, unknown> = {
    name: sanitizeText(typeof nameRaw === 'string' && nameRaw.trim() ? nameRaw : 'Imported Festival Scenario', 160),
    currency: 'INR',
    budget: parseStrictInrField(budgetProp.value, 'Root.budget'),
    slots,
    venues,
    events,
    volunteers,
    operatingCosts,
    updates,
  };
  const totalAttendees = parseStrictNumberField(attProp.value, 'Root.totalAttendees');
  if (totalAttendees !== undefined) Reflect.set(candidate, 'totalAttendees', Math.round(totalAttendees));

  const parsed = safeParseScenarioStrict(candidate);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new ScenarioInputError('SCHEMA_INVALID', `Invalid normalized scenario: ${details}`);
  }

  // Advisory warnings: unmatched speakerId and backdated clocks.
  const knownSpeakers = new Set<string>();
  for (const ev of parsed.data.events) if (ev.speakerId) knownSpeakers.add(ev.speakerId);
  for (const upd of parsed.data.updates) {
    if (upd.type === 'EVENT_ADD' && upd.event.speakerId) knownSpeakers.add(upd.event.speakerId);
    if (upd.type === 'SPEAKER_CANCEL' && upd.speakerId && !knownSpeakers.has(upd.speakerId)) {
      warnings.push(`Update ${upd.id}: speakerId "${upd.speakerId}" does not match any scheduled event speaker`);
    }
  }
  const slotIndexMap = new Map(parsed.data.slots.map((s) => [s.id, s.index]));
  let maxClockIndex = -1;
  let maxClockSlotId = '';
  for (const upd of parsed.data.updates) {
    if (upd.atSlotId === null) {
      if (maxClockIndex >= 0) {
        warnings.push(`Update ${upd.id}: backdated atSlotId "null" precedes clock "${maxClockSlotId}"; clamped to "${maxClockSlotId}"`);
      }
      continue;
    }
    const idx = slotIndexMap.get(upd.atSlotId) ?? -1;
    if (idx >= 0 && idx < maxClockIndex) {
      warnings.push(`Update ${upd.id}: backdated atSlotId "${upd.atSlotId}" precedes clock "${maxClockSlotId}"; clamped to "${maxClockSlotId}"`);
    } else if (idx >= maxClockIndex) {
      maxClockIndex = idx;
      maxClockSlotId = upd.atSlotId;
    }
  }

  return { scenario: parsed.data, warnings };
}
