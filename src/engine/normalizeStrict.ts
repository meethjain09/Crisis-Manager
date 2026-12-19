import { sanitizeText, ScenarioInputError } from './sanitize.js';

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

export function isBlankInput(raw: unknown): boolean {
  return raw === undefined || (typeof raw === 'string' && raw.trim().length === 0);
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

export function parseStrictInrField(
  raw: unknown,
  label: string,
  defaultIfOmitted?: number,
  warnings?: string[],
): number | undefined {
  if (isBlankInput(raw)) {
    if (defaultIfOmitted !== undefined && warnings) {
      warnings.push(`${label}: omitted, defaulted to INR ${defaultIfOmitted}`);
    }
    return defaultIfOmitted;
  }
  const parsed = parseInrAmount(raw);
  if (parsed === undefined) {
    throw new ScenarioInputError(
      'SCHEMA_INVALID',
      `${label} has invalid INR amount "${sanitizeText(String(raw), 40)}"`,
    );
  }
  return parsed;
}

export function parseStrictNumberField(
  raw: unknown,
  label: string,
  defaultIfOmitted?: number,
  warnings?: string[],
): number | undefined {
  if (isBlankInput(raw)) {
    if (defaultIfOmitted !== undefined && warnings) {
      warnings.push(`${label}: omitted, defaulted to ${defaultIfOmitted}`);
    }
    return defaultIfOmitted;
  }
  const parsed = asNumber(raw);
  if (parsed === undefined) {
    throw new ScenarioInputError(
      'SCHEMA_INVALID',
      `${label} has invalid number "${sanitizeText(String(raw), 40)}"`,
    );
  }
  return parsed;
}

export function parseStrictPercentField(raw: unknown, label: string): number | undefined {
  if (isBlankInput(raw)) return undefined;
  const parsed = parsePercent(raw);
  if (parsed === undefined) {
    throw new ScenarioInputError(
      'SCHEMA_INVALID',
      `${label} has invalid percentage "${sanitizeText(String(raw), 40)}"`,
    );
  }
  return parsed;
}
