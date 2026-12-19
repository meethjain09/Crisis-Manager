export const MAX_UPLOAD_BYTES = 1_048_576;
export const DEFAULT_MAX_TEXT_LENGTH = 240;
export const MAX_PARSE_TEXT_LENGTH = 500;
export const MAX_BRIEFING_SUMMARY_LENGTH = 360;
export const MAX_CSV_ROWS = 2_000;
export const MAX_CSV_COLS = 32;
export const BUDGET_WARN_RATIO = 90;

export const DEFAULT_SLOT_START = '09:00';
export const DEFAULT_SLOT_END = '10:30';

export interface CsvImportDefaults {
  budget: number;
  totalAttendees: number;
  volunteerCostPerSlot: number;
  fixedOverhead: number;
  defaultVenueCapacity: number;
  defaultVenueCostPerSlot: number;
  slotStart: string;
  slotEnd: string;
}

export const DEFAULT_CSV_IMPORT_DEFAULTS: Readonly<CsvImportDefaults> = Object.freeze({
  budget: 500_000,
  totalAttendees: 5_000,
  volunteerCostPerSlot: 200,
  fixedOverhead: 35_000,
  defaultVenueCapacity: 250,
  defaultVenueCostPerSlot: 5_000,
  slotStart: DEFAULT_SLOT_START,
  slotEnd: DEFAULT_SLOT_END,
});
