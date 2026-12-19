import { DEFAULT_CSV_IMPORT_DEFAULTS, type CsvImportDefaults } from './defaults.js';
import { parseInrAmount } from './normalizeHelpers.js';
import { ScenarioInputError } from './sanitize.js';

const DEFAULT_SLOT_DEFS: ReadonlyArray<readonly [string, string]> = [
  ['09:00', '11:00'],
  ['11:00', '13:00'],
  ['14:00', '16:00'],
  ['16:00', '18:00'],
];

interface VenueTrack {
  id: string;
  name: string;
  capacity: number;
  capacityExplicit: boolean;
  costPerSlot: number;
  costExplicit: boolean;
  closedSlotIds: string[];
}

interface SlotTrack {
  id: string;
  day?: number;
  start?: string;
  end?: string;
}

function parseCsvIntStrict(raw: string, label: string, min = 0): number | undefined {
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  const parsed = parseInrAmount(trimmed);
  if (parsed === undefined || parsed < min) {
    throw new ScenarioInputError('SCHEMA_INVALID', `Invalid ${label} "${trimmed}"`);
  }
  return parsed;
}

function parseCsvPriorityStrict(raw: string, label: string): number {
  const trimmed = raw.trim();
  if (trimmed === '') return 5;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 1) {
    throw new ScenarioInputError('SCHEMA_INVALID', `Invalid ${label} "${trimmed}"`);
  }
  return parsed;
}

export function parseFlatEventsCsv(
  rows: readonly string[][],
  overrides?: Partial<CsvImportDefaults>,
): { rawScenario: Record<string, unknown>; warnings: string[] } {
  const defaults: Readonly<CsvImportDefaults> = { ...DEFAULT_CSV_IMPORT_DEFAULTS, ...overrides };
  const warnings: string[] = [
    'CSV: detected flat events timetable; synthesized missing festival metadata',
  ];
  const header = rows.at(0) ?? [];
  const colIndex = new Map<string, number>();
  header.forEach((h, idx) => colIndex.set(h.toLowerCase().split(' ').join('_'), idx));

  const get = (row: readonly string[], ...keys: string[]): string => {
    for (const k of keys) {
      const idx = colIndex.get(k);
      if (idx !== undefined) {
        const val = row.at(idx) ?? '';
        if (val.length > 0) return val;
      }
    }
    return '';
  };

  const dataRows = rows.slice(1);
  const firstBudgetRaw = dataRows.length > 0 ? get(dataRows.at(0) ?? [], 'budget') : '';
  const firstBudget = parseCsvIntStrict(firstBudgetRaw, 'budget', 0);
  const slotMap = new Map<string, SlotTrack>();
  const venueMap = new Map<string, VenueTrack>();
  const events: Record<string, unknown>[] = [];
  let peakMinStaff = 0;

  for (const row of dataRows) {
    const id = get(row, 'id', 'event_id') || `E${events.length + 1}`;
    const att = parseCsvIntStrict(get(row, 'attendance', 'expected_attendance'), `attendance (${id})`, 0) ?? 50;
    const minVol = parseCsvIntStrict(get(row, 'min_volunteers', 'min_staff', 'staff'), `min_staff (${id})`, 0) ?? 1;
    const dur = parseCsvIntStrict(get(row, 'duration', 'duration_slots'), `duration_slots (${id})`, 1) ?? 1;
    const baseCost = parseCsvIntStrict(get(row, 'base_cost', 'cost'), `base_cost (${id})`, 0) ?? 0;
    const priority = parseCsvPriorityStrict(get(row, 'priority'), `priority (${id})`);
    peakMinStaff = Math.max(peakMinStaff, minVol);

    const slotId = get(row, 'slot', 'slot_id');
    if (slotId) {
      const dayExplicit = parseCsvIntStrict(get(row, 'day'), `day (${slotId})`, 1);
      const startExplicit = get(row, 'slot_start', 'start') || undefined;
      const endExplicit = get(row, 'slot_end', 'end') || undefined;
      const existingSlot = slotMap.get(slotId);
      if (!existingSlot) {
        slotMap.set(slotId, { id: slotId, day: dayExplicit, start: startExplicit, end: endExplicit });
      } else {
        if (dayExplicit !== undefined && existingSlot.day !== undefined && existingSlot.day !== dayExplicit) {
          throw new ScenarioInputError('SCHEMA_INVALID', `Conflicting day for slot "${slotId}" across CSV rows`);
        }
        if (startExplicit !== undefined && existingSlot.start !== undefined && existingSlot.start !== startExplicit) {
          throw new ScenarioInputError('SCHEMA_INVALID', `Conflicting start time for slot "${slotId}" across CSV rows`);
        }
        if (endExplicit !== undefined && existingSlot.end !== undefined && existingSlot.end !== endExplicit) {
          throw new ScenarioInputError('SCHEMA_INVALID', `Conflicting end time for slot "${slotId}" across CSV rows`);
        }
        if (dayExplicit !== undefined && existingSlot.day === undefined) existingSlot.day = dayExplicit;
        if (startExplicit !== undefined && existingSlot.start === undefined) existingSlot.start = startExplicit;
        if (endExplicit !== undefined && existingSlot.end === undefined) existingSlot.end = endExplicit;
      }
    }

    const venueId = get(row, 'venue', 'venue_id', 'room');
    if (venueId) {
      const capRaw = get(row, 'venue_capacity', 'room_capacity');
      const costRaw = get(row, 'venue_cost', 'room_cost');
      const parsedCap = parseCsvIntStrict(capRaw, `venue_capacity for venue "${venueId}"`, 1);
      const parsedCost = parseCsvIntStrict(costRaw, `venue_cost for venue "${venueId}"`, 0);
      const existingVenue = venueMap.get(venueId);
      if (!existingVenue) {
        venueMap.set(venueId, {
          id: venueId,
          name: venueId,
          capacity: parsedCap ?? defaults.defaultVenueCapacity,
          capacityExplicit: parsedCap !== undefined,
          costPerSlot: parsedCost ?? defaults.defaultVenueCostPerSlot,
          costExplicit: parsedCost !== undefined,
          closedSlotIds: [],
        });
      } else {
        if (parsedCap !== undefined) {
          if (existingVenue.capacityExplicit && existingVenue.capacity !== parsedCap) {
            throw new ScenarioInputError('SCHEMA_INVALID', `Conflicting venue_capacity for venue "${venueId}" across CSV rows`);
          }
          existingVenue.capacity = parsedCap;
          existingVenue.capacityExplicit = true;
        }
        if (parsedCost !== undefined) {
          if (existingVenue.costExplicit && existingVenue.costPerSlot !== parsedCost) {
            throw new ScenarioInputError('SCHEMA_INVALID', `Conflicting venue_cost for venue "${venueId}" across CSV rows`);
          }
          existingVenue.costPerSlot = parsedCost;
          existingVenue.costExplicit = true;
        }
      }
    }

    const speaker = get(row, 'speaker', 'speaker_id');
    events.push({
      id,
      name: get(row, 'name', 'event_name') || id,
      category: get(row, 'category') || 'other',
      priority,
      expectedAttendance: att,
      durationSlots: dur,
      minVolunteers: minVol,
      baseCost,
      ...(speaker ? { speakerId: speaker } : {}),
      ...(slotId ? { scheduledSlotId: slotId } : {}),
      ...(venueId ? { scheduledVenueId: venueId } : {}),
    });
  }

  let synthesizedSlots = false;
  const slots =
    slotMap.size > 0
      ? Array.from(slotMap.values()).map((st, idx) => {
          const defPair = DEFAULT_SLOT_DEFS.at(idx % DEFAULT_SLOT_DEFS.length);
          const day = st.day ?? Math.floor(idx / DEFAULT_SLOT_DEFS.length) + 1;
          const start = st.start ?? defPair?.at(0) ?? defaults.slotStart;
          const end = st.end ?? defPair?.at(1) ?? defaults.slotEnd;
          if (st.day === undefined || st.start === undefined || st.end === undefined) synthesizedSlots = true;
          return { id: st.id, index: idx, day, start, end };
        })
      : ((synthesizedSlots = true),
        DEFAULT_SLOT_DEFS.map(([start, end], idx) => ({ id: `S${idx + 1}`, index: idx, day: 1, start, end })));

  if (synthesizedSlots) {
    warnings.push(`CSV: synthesized day/time assignments for ${slots.length} slot(s) (4 slots per day rollover)`);
  }

  for (const v of venueMap.values()) {
    if (!v.capacityExplicit) {
      warnings.push(`CSV: venue "${v.id}" omitted capacity/cost; defaulted to ${defaults.defaultVenueCapacity} seats, INR ${defaults.defaultVenueCostPerSlot}`);
    }
  }
  if (venueMap.size === 0) {
    const cap = Math.max(defaults.defaultVenueCapacity, 500);
    venueMap.set('V_MAIN', {
      id: 'V_MAIN', name: 'Main Hall', capacity: cap, capacityExplicit: false,
      costPerSlot: defaults.defaultVenueCostPerSlot, costExplicit: false, closedSlotIds: [],
    });
    warnings.push(`CSV: synthesized default venue V_MAIN (capacity ${cap}, cost INR ${defaults.defaultVenueCostPerSlot})`);
  }

  const slotIds = slots.map((s) => s.id);
  const volCount = Math.max(15, peakMinStaff * 2);
  const volunteers = Array.from({ length: volCount }, (_, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    return { id: `VOL${num}`, name: `Estimated Volunteer ${num} (Synthesized)`, availableSlotIds: slotIds };
  });
  warnings.push(
    `CSV: synthesized ${volCount} estimated volunteers across ${slots.length} slot(s); volunteerCost INR ${defaults.volunteerCostPerSlot}/slot, fixedOverhead INR ${defaults.fixedOverhead}, budget INR ${firstBudget ?? defaults.budget}`,
  );

  return {
    rawScenario: {
      name: 'Flat CSV Timetable Import',
      currency: 'INR',
      totalAttendees: defaults.totalAttendees,
      budget: firstBudget ?? defaults.budget,
      slots,
      venues: Array.from(venueMap.values()).map(({ id, name, capacity, costPerSlot, closedSlotIds }) => ({
        id, name, capacity, costPerSlot, closedSlotIds,
      })),
      events,
      volunteers,
      operatingCosts: { volunteerCostPerSlot: defaults.volunteerCostPerSlot, fixedOverhead: defaults.fixedOverhead },
      updates: [],
    },
    warnings,
  };
}
