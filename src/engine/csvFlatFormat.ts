import { parseInrAmount } from './normalizeHelpers.js';

const DEFAULT_FLAT_BUDGET = 500_000;
const DEFAULT_FLAT_VENUE_COST = 5_000;
const DEFAULT_SLOT_DEFS: ReadonlyArray<readonly [string, string]> = [
  ['09:00', '11:00'],
  ['11:00', '13:00'],
  ['14:00', '16:00'],
  ['16:00', '18:00'],
];

export function parseFlatEventsCsv(
  rows: readonly string[][],
): { rawScenario: Record<string, unknown>; warnings: string[] } {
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
  const firstBudget =
    dataRows.length > 0 ? parseInrAmount(get(dataRows.at(0) ?? [], 'budget')) : undefined;
  const slotSet = new Set<string>();
  const venueMap = new Map<string, Record<string, unknown>>();
  const events: Record<string, unknown>[] = [];
  let peakMinStaff = 0;

  for (const row of dataRows) {
    const id = get(row, 'id', 'event_id') || `E${events.length + 1}`;
    const att = parseInrAmount(get(row, 'attendance', 'expected_attendance')) ?? 50;
    const minVol = parseInrAmount(get(row, 'min_volunteers', 'min_staff', 'staff')) ?? 1;
    peakMinStaff = Math.max(peakMinStaff, minVol);
    const slotId = get(row, 'slot', 'slot_id');
    const venueId = get(row, 'venue', 'venue_id', 'room');
    if (slotId) slotSet.add(slotId);
    if (venueId && !venueMap.has(venueId)) {
      venueMap.set(venueId, {
        id: venueId,
        name: venueId,
        capacity: Math.max(
          att,
          parseInrAmount(get(row, 'venue_capacity', 'room_capacity')) ?? Math.max(att, 250),
        ),
        costPerSlot: parseInrAmount(get(row, 'venue_cost', 'room_cost')) ?? DEFAULT_FLAT_VENUE_COST,
        closedSlotIds: [],
      });
    }
    const speaker = get(row, 'speaker', 'speaker_id');
    events.push({
      id,
      name: get(row, 'name', 'event_name') || id,
      category: get(row, 'category') || 'other',
      priority: Number(get(row, 'priority')) || 5,
      expectedAttendance: att,
      durationSlots: parseInrAmount(get(row, 'duration', 'duration_slots')) ?? 1,
      minVolunteers: minVol,
      baseCost: parseInrAmount(get(row, 'base_cost', 'cost')) ?? 0,
      ...(speaker ? { speakerId: speaker } : {}),
      ...(slotId ? { scheduledSlotId: slotId } : {}),
      ...(venueId ? { scheduledVenueId: venueId } : {}),
    });
  }

  const slots =
    slotSet.size > 0
      ? Array.from(slotSet).map((sId, idx) => ({
          id: sId,
          index: idx,
          day: 1,
          start: DEFAULT_SLOT_DEFS.at(idx % DEFAULT_SLOT_DEFS.length)?.at(0) ?? '09:00',
          end: DEFAULT_SLOT_DEFS.at(idx % DEFAULT_SLOT_DEFS.length)?.at(1) ?? '11:00',
        }))
      : DEFAULT_SLOT_DEFS.map(([start, end], idx) => ({
          id: `S${idx + 1}`,
          index: idx,
          day: 1,
          start,
          end,
        }));

  if (venueMap.size === 0) {
    venueMap.set('V_MAIN', {
      id: 'V_MAIN',
      name: 'Main Hall',
      capacity: 500,
      costPerSlot: DEFAULT_FLAT_VENUE_COST,
      closedSlotIds: [],
    });
    warnings.push('CSV: synthesized default venue V_MAIN (capacity 500)');
  }

  const slotIds = slots.map((s) => s.id);
  const volCount = Math.max(15, peakMinStaff * 2);
  const volunteers = Array.from({ length: volCount }, (_, idx) => ({
    id: `VOL${String(idx + 1).padStart(2, '0')}`,
    name: `Volunteer ${String(idx + 1).padStart(2, '0')}`,
    availableSlotIds: slotIds,
  }));
  warnings.push(
    `CSV: synthesized ${volCount} volunteers available across ${slots.length} slots; budget INR ${firstBudget ?? DEFAULT_FLAT_BUDGET}`,
  );

  return {
    rawScenario: {
      name: 'Flat CSV Timetable Import',
      currency: 'INR',
      budget: firstBudget ?? DEFAULT_FLAT_BUDGET,
      slots,
      venues: Array.from(venueMap.values()),
      events,
      volunteers,
      operatingCosts: { volunteerCostPerSlot: 250, fixedOverhead: 20000 },
      updates: [],
    },
    warnings,
  };
}
