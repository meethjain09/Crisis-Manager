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

function parseFormatA(
  rows: readonly string[][],
  defaults: Readonly<CsvImportDefaults>,
): { rawScenario: Record<string, unknown>; warnings: string[] } {
  const warnings: string[] = [];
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
      if (col3) budget = parseInrAmount(col3);
      if (col4) totalAttendees = parseInrAmount(col4);
      if (col5) volunteerCostPerSlot = parseInrAmount(col5) ?? defaults.volunteerCostPerSlot;
      if (col6) fixedOverhead = parseInrAmount(col6) ?? defaults.fixedOverhead;
    } else if (kind === 'SLOT') {
      slots.push({
        id: id || `S${slots.length + 1}`,
        index: slots.length,
        day: Math.max(1, parseInrAmount(col3) ?? 1),
        start: col4 || defaults.slotStart,
        end: col5 || defaults.slotEnd,
        ...(col6 ? { label: col6 } : {}),
      });
    } else if (kind === 'VENUE') {
      venues.push({
        id: id || `V${venues.length + 1}`,
        name: col3 || id || `Venue ${venues.length + 1}`,
        capacity: parseInrAmount(col4) ?? defaults.defaultVenueCapacity,
        costPerSlot: parseInrAmount(col5) ?? defaults.defaultVenueCostPerSlot,
        closedSlotIds: splitPipeList(col6),
      });
    } else if (kind === 'VOLUNTEER') {
      const avail = !col3 || col3 === '*' || col4 === '*' ? undefined : splitPipeList(col4);
      const skills = splitPipeList(col6);
      volunteers.push({
        id: id || `VOL${volunteers.length + 1}`,
        name: col3 || id || `Volunteer ${volunteers.length + 1}`,
        ...(avail !== undefined && avail.length > 0 ? { availableSlotIds: avail } : {}),
        ...(col5 ? { maxSlots: parseInrAmount(col5) } : {}),
        ...(skills.length > 0 ? { skills } : {}),
      });
    } else if (kind === 'EVENT') {
      events.push({
        id: id || `E${events.length + 1}`,
        name: col3 || id || `Event ${events.length + 1}`,
        category: col4 || 'other',
        priority: Number(col5) || 5,
        expectedAttendance: parseInrAmount(col6) ?? 0,
        durationSlots: parseInrAmount(row.at(6) ?? '') ?? 1,
        minVolunteers: parseInrAmount(row.at(7) ?? '') ?? 0,
        baseCost: parseInrAmount(row.at(8) ?? '') ?? 0,
        ...(row.at(9) ? { scheduledSlotId: row.at(9) } : {}),
        ...(row.at(10) ? { scheduledVenueId: row.at(10) } : {}),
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
        if (col5.endsWith('%')) Reflect.set(base, 'percent', Number(col5.slice(0, -1).trim()));
        else Reflect.set(base, 'amount', parseInrAmount(col5));
      } else if (uType === 'BUDGET_CHANGE') {
        const val = parseInrAmount(col5);
        if (col5.startsWith('+') || col5.startsWith('-')) Reflect.set(base, 'delta', val);
        else Reflect.set(base, 'newBudget', val);
      } else if (uType === 'SPEAKER_CANCEL') {
        const isEv = events.some((ev) => Reflect.get(ev, 'id') === col5);
        Reflect.set(base, isEv ? 'eventId' : 'speakerId', col5);
      } else if (uType === 'EVENT_CANCEL') Reflect.set(base, 'eventId', col5);
      else if (uType === 'ATTENDANCE_CHANGE') {
        const parts = col5.includes(':') ? col5.split(':') : col5.split('|');
        Reflect.set(base, 'eventId', (parts.at(0) ?? '').trim());
        Reflect.set(base, 'expectedAttendance', parseInrAmount(parts.at(1) ?? col6));
      }
      updates.push(base);
    } else {
      warnings.push(`CSV: ignored unknown record_type "${kind}"`);
    }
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
    'record_type,id,name,col4,col5,col6,col7,col8,col9,col10,col11',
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
