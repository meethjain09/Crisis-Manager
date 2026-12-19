import { parseCsvToRawScenario } from './csvImport.js';
import { DEFAULT_SLOT_END, DEFAULT_SLOT_START, type CsvImportDefaults } from './defaults.js';
import {
  asNumber,
  asStringArray,
  isRecord,
  normalizeEvent,
  normalizeUpdate,
  normalizeVenue,
  noteAlias,
  parseInrAmount,
  readProp,
} from './normalizeHelpers.js';
import { assertSafeUploadPayload, sanitizeText, ScenarioInputError } from './sanitize.js';
import { safeParseScenarioStrict } from './schema.js';
import type { Scenario } from './types.js';

export { parseInrAmount } from './normalizeHelpers.js';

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
        root = JSON.parse(rawInput) as unknown;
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
  const budgetProp = readProp(root, 'budget', 'availableBudget', 'remainingBudget');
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

  const rawSlots = Array.isArray(slotsProp.value) ? slotsProp.value : [];
  const slots = rawSlots.map((item, idx) => {
    if (!isRecord(item)) return {};
    const id = String(readProp(item, 'id', 'slotId').value ?? `S${idx + 1}`).trim();
    const indexVal = asNumber(readProp(item, 'index', 'order').value);
    if (indexVal === undefined) warnings.push(`Slot ${id}: auto-assigned index ${idx}`);
    const slotOut: Record<string, unknown> = {
      id,
      index: indexVal ?? idx,
      day: asNumber(readProp(item, 'day').value) ?? 1,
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
  const venues = (Array.isArray(venuesProp.value) ? venuesProp.value : []).map((v, i) => normalizeVenue(v, i, warnings));
  const events = (Array.isArray(eventsProp.value) ? eventsProp.value : []).map((e, i) => normalizeEvent(e, i, warnings));
  const volunteers = (Array.isArray(volsProp.value) ? volsProp.value : []).map((v, i) => {
    if (!isRecord(v)) return {};
    const id = String(readProp(v, 'id', 'volunteerId').value ?? `VOL${i + 1}`).trim();
    const availProp = readProp(v, 'availableSlotIds', 'shifts', 'slots');
    noteAlias(warnings, `Volunteer ${id}`, availProp.key, 'availableSlotIds');
    const availableSlotIds = asStringArray(availProp.value) ?? [...allSlotIds];
    if (availProp.value === undefined) warnings.push(`Volunteer ${id}: defaulted availableSlotIds to all slots`);
    const volOut: Record<string, unknown> = {
      id,
      name: sanitizeText(String(readProp(v, 'name').value ?? id), 100),
      availableSlotIds,
    };
    const maxSlots = asNumber(readProp(v, 'maxSlots').value);
    if (maxSlots !== undefined) Reflect.set(volOut, 'maxSlots', maxSlots);
    const skills = asStringArray(readProp(v, 'skills').value);
    if (skills !== undefined) Reflect.set(volOut, 'skills', skills);
    return volOut;
  });

  const rawCosts = isRecord(costsProp.value) ? costsProp.value : {};
  const operatingCosts = {
    volunteerCostPerSlot: parseInrAmount(readProp(rawCosts, 'volunteerCostPerSlot', 'staffCostPerSlot').value) ?? 0,
    fixedOverhead: parseInrAmount(readProp(rawCosts, 'fixedOverhead', 'overhead').value) ?? 0,
  };
  const updates = (Array.isArray(updatesProp.value) ? updatesProp.value : []).map((u, i) => normalizeUpdate(u, i, warnings));

  const candidate: Record<string, unknown> = {
    name: sanitizeText(typeof nameRaw === 'string' && nameRaw.trim() ? nameRaw : 'Imported Festival Scenario', 160),
    currency: 'INR',
    budget: parseInrAmount(budgetProp.value),
    slots,
    venues,
    events,
    volunteers,
    operatingCosts,
    updates,
  };
  const totalAttendees = asNumber(attProp.value);
  if (totalAttendees !== undefined) Reflect.set(candidate, 'totalAttendees', Math.round(totalAttendees));

  const parsed = safeParseScenarioStrict(candidate);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new ScenarioInputError('SCHEMA_INVALID', `Invalid normalized scenario: ${details}`);
  }
  return { scenario: parsed.data, warnings };
}
