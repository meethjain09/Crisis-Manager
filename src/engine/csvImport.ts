import { parseFlatEventsCsv } from './csvFlatFormat.js';
import {
  DEFAULT_CSV_IMPORT_DEFAULTS,
  DEFAULT_MAX_TEXT_LENGTH,
  MAX_CSV_COLS,
  MAX_CSV_ROWS,
  type CsvImportDefaults,
} from './defaults.js';
import { parseInrAmount } from './normalizeHelpers.js';
import { assertSafeUploadPayload, sanitizeText, ScenarioInputError } from './sanitize.js';

function stripFormulaEscape(cell: string): string {
  if (cell.length >= 2 && cell.charAt(0) === "'") {
    const second = cell.charAt(1);
    if (second === '=' || second === '+' || second === '-' || second === '@') {
      return cell.slice(1);
    }
  }
  return cell;
}

function cleanCell(raw: string): string {
  return sanitizeText(stripFormulaEscape(raw.trim()), DEFAULT_MAX_TEXT_LENGTH);
}

function splitPipeList(raw: string): string[] {
  if (!raw.trim()) return [];
  return raw
    .split('|')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function tokenizeCsvRows(rawCsv: string): string[][] {
  assertSafeUploadPayload(rawCsv);
  const src = rawCsv.startsWith('\uFEFF') ? rawCsv.slice(1) : rawCsv;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const flushRow = (): void => {
    row.push(cleanCell(cell));
    cell = '';
    const nonEmpty = row.some((c) => c.length > 0);
    const first = row.at(0) ?? '';
    if (nonEmpty && !first.startsWith('#')) {
      if (row.length > MAX_CSV_COLS) {
        throw new ScenarioInputError('PAYLOAD_TOO_LARGE', `CSV row exceeds maximum ${MAX_CSV_COLS} columns`);
      }
      rows.push(row);
      if (rows.length > MAX_CSV_ROWS) {
        throw new ScenarioInputError('PAYLOAD_TOO_LARGE', `CSV exceeds maximum ${MAX_CSV_ROWS} non-empty rows`);
      }
    }
    row = [];
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src.charAt(i);
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < src.length && src.charAt(i + 1) === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cleanCell(cell));
      cell = '';
    } else if (ch === '\r') {
      if (i + 1 < src.length && src.charAt(i + 1) === '\n') i++;
      flushRow();
    } else if (ch === '\n') {
      flushRow();
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) flushRow();
  return rows;
}

function csvInt(cell: string, field: string, fallback?: number): number | undefined {
  const trimmed = cell.trim();
  if (trimmed === '') return fallback;
  const parsed = parseInrAmount(trimmed);
  if (parsed === undefined) {
    throw new ScenarioInputError('SCHEMA_INVALID', `CSV invalid ${field}: "${trimmed}"`);
  }
  return parsed;
}

function csvNumber(cell: string, field: string, fallback?: number): number | undefined {
  const trimmed = cell.trim();
  if (trimmed === '') return fallback;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    throw new ScenarioInputError('SCHEMA_INVALID', `CSV invalid ${field}: "${trimmed}"`);
  }
  return parsed;
}

function parseFormatA(
  rows: readonly string[][],
  defaults: Readonly<CsvImportDefaults>,
): { rawScenario: Record<string, unknown>; warnings: string[] } {
  const warnings: string[] = [];
  const speakerIdColumn = (rows.at(0) ?? []).findIndex((label, index) =>
    index >= 11 && ['speakerid', 'speaker_id'].includes(label.toLowerCase()),
  );
  let name = 'Imported CSV Scenario';
  let budget: number | undefined;
  let totalAttendees: number | undefined;
  let volunteerCostPerSlot = defaults.volunteerCostPerSlot;
  let fixedOverhead = defaults.fixedOverhead;
  const slots: Record<string, unknown>[] = [];
  const venues: Record<string, unknown>[] = [];
  const volunteers: Record<string, unknown>[] = [];
  const events: Record<string, unknown>[] = [];
  const updates: Record<string, unknown>[] = [];

  for (const row of rows.slice(1)) {
    const kind = (row.at(0) ?? '').toUpperCase();
    const id = row.at(1) ?? '';
    const col3 = row.at(2) ?? '';
    const col4 = row.at(3) ?? '';
    const col5 = row.at(4) ?? '';
    const col6 = row.at(5) ?? '';
    if (kind === 'META') {
      if (id) name = id;
      if (col3) budget = csvInt(col3, 'META.budget');
      if (col4) totalAttendees = csvInt(col4, 'META.totalAttendees');
      if (col5) volunteerCostPerSlot = csvInt(col5, 'META.volunteerCostPerSlot', defaults.volunteerCostPerSlot) ?? defaults.volunteerCostPerSlot;
      if (col6) fixedOverhead = csvInt(col6, 'META.fixedOverhead', defaults.fixedOverhead) ?? defaults.fixedOverhead;
    } else if (kind === 'SLOT') {
      slots.push({
        id: id || `S${slots.length + 1}`,
        index: slots.length,
        day: Math.max(1, csvInt(col3, `SLOT(${id}).day`, 1) ?? 1),
        start: col4 || defaults.slotStart,
        end: col5 || defaults.slotEnd,
        ...(col6 ? { label: col6 } : {}),
      });
    } else if (kind === 'VENUE') {
      venues.push({
        id: id || `V${venues.length + 1}`,
        name: col3 || id || `Venue ${venues.length + 1}`,
        capacity: csvInt(col4, `VENUE(${id}).capacity`, defaults.defaultVenueCapacity) ?? defaults.defaultVenueCapacity,
        costPerSlot: csvInt(col5, `VENUE(${id}).costPerSlot`, defaults.defaultVenueCostPerSlot) ?? defaults.defaultVenueCostPerSlot,
        closedSlotIds: splitPipeList(col6),
      });
    } else if (kind === 'VOLUNTEER') {
      const shiftCell = col4.trim();
      const avail = shiftCell === '' || shiftCell === '*' ? undefined : splitPipeList(shiftCell);
      if (shiftCell === '') {
        warnings.push(`CSV Volunteer ${id || volunteers.length + 1}: blank shift column defaulted to all slots`);
      }
      const skills = splitPipeList(col6);
      volunteers.push({
        id: id || `VOL${volunteers.length + 1}`,
        name: col3 || id || `Volunteer ${volunteers.length + 1}`,
        ...(avail !== undefined ? { availableSlotIds: avail } : {}),
        ...(col5 ? { maxSlots: csvInt(col5, `VOLUNTEER(${id}).maxSlots`) } : {}),
        ...(skills.length > 0 ? { skills } : {}),
      });
    } else if (kind === 'EVENT') {
      const speakerId = speakerIdColumn === -1 ? undefined : row.at(speakerIdColumn);
      events.push({
        id: id || `E${events.length + 1}`,
        name: col3 || id || `Event ${events.length + 1}`,
        category: col4 || 'other',
        priority: csvNumber(col5, `EVENT(${id}).priority`, 5) ?? 5,
        expectedAttendance: csvInt(col6, `EVENT(${id}).expectedAttendance`, 0) ?? 0,
        durationSlots: csvInt(row.at(6) ?? '', `EVENT(${id}).durationSlots`, 1) ?? 1,
        minVolunteers: csvInt(row.at(7) ?? '', `EVENT(${id}).minVolunteers`, 0) ?? 0,
        baseCost: csvInt(row.at(8) ?? '', `EVENT(${id}).baseCost`, 0) ?? 0,
        ...(row.at(9) ? { scheduledSlotId: row.at(9) } : {}),
        ...(row.at(10) ? { scheduledVenueId: row.at(10) } : {}),
        ...(speakerId ? { speakerId } : {}),
      });
    } else if (kind === 'UPDATE') {
      const uType = col3.trim().toUpperCase();
      const base: Record<string, unknown> = {
        id: id || `U${updates.length + 1}`,
        type: uType,
        atSlotId: col4 ? col4 : null,
        ...(col6 ? { description: col6 } : {}),
      };
      if (uType === 'VENUE_CLOSE') Reflect.set(base, 'venueIds', splitPipeList(col5));
      else if (uType === 'VOLUNTEER_UNAVAILABLE') Reflect.set(base, 'volunteerIds', splitPipeList(col5));
      else if (uType === 'SPONSOR_WITHDRAW') {
        if (col5.endsWith('%')) Reflect.set(base, 'percent', csvNumber(col5.slice(0, -1), `UPDATE(${id}).percent`));
        else Reflect.set(base, 'amount', csvInt(col5, `UPDATE(${id}).amount`));
      } else if (uType === 'BUDGET_CHANGE') {
        const val = csvInt(col5, `UPDATE(${id}).budget`);
        if (col5.startsWith('+') || col5.startsWith('-')) Reflect.set(base, 'delta', val);
        else Reflect.set(base, 'newBudget', val);
      } else if (uType === 'SPEAKER_CANCEL') {
        base.speakerId = col5;
      } else if (uType === 'EVENT_CANCEL') Reflect.set(base, 'eventId', col5);
      else if (uType === 'ATTENDANCE_CHANGE') {
        const parts = col5.includes(':') ? col5.split(':') : col5.split('|');
        Reflect.set(base, 'eventId', (parts.at(0) ?? '').trim());
        Reflect.set(base, 'expectedAttendance', csvInt(parts.at(1) ?? col6, `UPDATE(${id}).expectedAttendance`));
      }
      updates.push(base);
    } else {
      warnings.push(`CSV: ignored unknown record_type "${kind}"`);
    }
  }

  // Resolve legacy event-ID targets after all records have been read.
  const eventIds = new Set(events.map((event) => event.id));
  for (const update of updates) {
    if (update.type !== 'SPEAKER_CANCEL' || !eventIds.has(update.speakerId)) continue;
    update.eventId = update.speakerId;
    delete update.speakerId;
  }

  const slotIds = slots.map((s) => String(Reflect.get(s, 'id') ?? '')).filter(Boolean);
  for (const vol of volunteers) {
    if (!Object.hasOwn(vol, 'availableSlotIds')) Reflect.set(vol, 'availableSlotIds', slotIds);
  }
  const rawScenario: Record<string, unknown> = {
    name,
    currency: 'INR',
    budget: budget ?? defaults.budget,
    slots,
    venues,
    events,
    volunteers,
    operatingCosts: { volunteerCostPerSlot, fixedOverhead },
    updates,
  };
  if (totalAttendees !== undefined) Reflect.set(rawScenario, 'totalAttendees', totalAttendees);
  return { rawScenario, warnings };
}

export function parseCsvToRawScenario(
  rawCsv: string,
  overrides?: Partial<CsvImportDefaults>,
): { rawScenario: Record<string, unknown>; warnings: string[] } {
  const defaults: Readonly<CsvImportDefaults> = { ...DEFAULT_CSV_IMPORT_DEFAULTS, ...overrides };
  const rows = tokenizeCsvRows(rawCsv);
  if (rows.length < 2) {
    throw new ScenarioInputError('SCHEMA_INVALID', 'CSV must contain a header row and at least one data row');
  }
  const firstCol = ((rows.at(0) ?? []).at(0) ?? '').toLowerCase();
  if (firstCol === 'record_type' || firstCol === 'section' || firstCol === 'type') {
    return parseFormatA(rows, defaults);
  }
  return parseFlatEventsCsv(rows, defaults);
}

export function generateSampleScenarioCsvTemplate(): string {
  return [
    'record_type,id,name,col4,col5,col6,col7,col8,col9,col10,col11,speakerId',
    'META,CSV Demo Festival,500000,1500,250,30000,,,,,',
    'SLOT,S1,1,09:00,11:00,Morning Block,,,,,',
    'SLOT,S2,1,11:00,13:00,Late Morning,,,,,',
    'SLOT,S3,1,14:00,16:00,Afternoon Block,,,,,',
    'SLOT,S4,1,16:00,18:00,Closing Block,,,,,',
    'VENUE,V_MAIN,Main Auditorium,600,20000,,,,,,',
    'VENUE,V_300,Seminar Hall 300,300,12000,,,,,,',
    'VENUE,V_220,Lecture Hall 220,220,9000,,,,,,',
    'VENUE,V_120,Room 120,120,4000,,,,,,',
    'VOLUNTEER,VOL01,Asha,*,4,AV,,,,,',
    'VOLUNTEER,VOL02,Rohan,*,4,,,,,,',
    'VOLUNTEER,VOL03,Meera,*,4,,,,,,',
    'VOLUNTEER,VOL04,Kabir,*,4,,,,,,',
    'VOLUNTEER,VOL05,Neha,*,4,,,,,,',
    'VOLUNTEER,VOL06,Arjun,*,4,,,,,,',
    'VOLUNTEER,VOL07,Diya,*,4,,,,,,',
    'VOLUNTEER,VOL08,Vikram,*,4,,,,,,',
    'EVENT,EV1,Opening Keynote,keynote,10,500,1,4,50000,S1,V_MAIN',
    'EVENT,WS200,Applied AI Workshop,workshop,9,200,1,4,58000,S3,V_300',
    'EVENT,EV3,Coding Finals,competition,8,450,1,4,55000,S3,V_MAIN',
    'EVENT,EV4,VIP Lounge Showcase,other,2,110,1,2,150000,S4,V_220',
    'UPDATE,U1,SPONSOR_WITHDRAW,S2,30%,Title sponsor cuts 30% funding,,,,,',
    'UPDATE,U2,VENUE_CLOSE,S2,V_300,Seminar Hall 300 closes (120 vs 220 open),,,,,',
  ].join('\n');
}
