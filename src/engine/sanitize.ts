import { DEFAULT_MAX_TEXT_LENGTH, MAX_UPLOAD_BYTES } from './defaults.js';

export { DEFAULT_MAX_TEXT_LENGTH, MAX_UPLOAD_BYTES } from './defaults.js';

export type ScenarioInputErrorCode =
  | 'EMPTY_INPUT'
  | 'PAYLOAD_TOO_LARGE'
  | 'DISGUISED_MARKUP'
  | 'PARSE_ERROR'
  | 'SCHEMA_INVALID';

export class ScenarioInputError extends Error {
  public readonly code: ScenarioInputErrorCode;

  constructor(code: ScenarioInputErrorCode, message: string) {
    super(message);
    this.name = 'ScenarioInputError';
    this.code = code;
  }
}

const SANITIZE_INPUT_SLACK = 128;

const DISGUISED_MARKUP_PREFIXES = [
  '<!doctype',
  '<html',
  '<svg',
  '<script',
  '<?xml',
  '<body',
] as const;

const NAMED_ENTITIES: ReadonlyArray<readonly [string, string]> = [
  ['&lt;', '<'],
  ['&gt;', '>'],
  ['&quot;', '"'],
  ['&#39;', "'"],
  ['&apos;', "'"],
  ['&colon;', ':'],
  ['&tab;', ' '],
  ['&newline;', ' '],
];

const DANGEROUS_SCHEME_RE = /(?:javascript|vbscript)\s*:|data\s*:\s*(?:text\/html|image\/svg\+xml)\s*,?/gi;
const INLINE_HANDLER_RE = /\bon[a-z]{2,20}\s*=/gi;
const WHITESPACE_RUN_RE = /\s+/g;

function isPlainNegativeNumber(raw: string): boolean {
  if (raw.length < 2 || raw.charCodeAt(0) !== 45) return false;
  let seenDot = false;
  let digitsBefore = 0;
  let digitsAfter = 0;
  for (let i = 1; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      if (seenDot) digitsAfter++;
      else digitsBefore++;
    } else if (code === 46 && !seenDot) {
      seenDot = true;
    } else {
      return false;
    }
  }
  return digitsBefore > 0 && (!seenDot || digitsAfter > 0);
}

export function stripControlChars(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    const keep = code === 0x09 || code === 0x0a || code === 0x0d || (code >= 0x20 && code !== 0x7f);
    if (keep) {
      out += input.charAt(i);
    }
  }
  return out;
}

function decodeNumericEntities(input: string): string {
  let out = '';
  let i = 0;
  while (i < input.length) {
    const amp = input.indexOf('&#', i);
    if (amp === -1) {
      out += input.slice(i);
      break;
    }
    out += input.slice(i, amp);
    const semi = input.indexOf(';', amp + 2);
    if (semi === -1 || semi - amp > 10) {
      out += '&#';
      i = amp + 2;
      continue;
    }
    const body = input.slice(amp + 2, semi);
    const isHex = body.startsWith('x') || body.startsWith('X');
    const digits = isHex ? body.slice(1) : body;
    const valid = isHex ? /^[0-9a-fA-F]+$/.test(digits) : /^[0-9]+$/.test(digits);
    const codePoint = valid ? Number.parseInt(digits, isHex ? 16 : 10) : -1;
    if (codePoint >= 0x20 && codePoint <= 0x7e) {
      out += String.fromCharCode(codePoint);
    } else {
      out += input.slice(amp, semi + 1);
    }
    i = semi + 1;
  }
  return out;
}

function decodeCommonEntities(input: string): string {
  let text = decodeNumericEntities(input);
  const lower = () => text.toLowerCase();
  for (const [entity, replacement] of NAMED_ENTITIES) {
    let idx = lower().indexOf(entity);
    while (idx !== -1) {
      text = `${text.slice(0, idx)}${replacement}${text.slice(idx + entity.length)}`;
      idx = lower().indexOf(entity, idx + replacement.length);
    }
  }
  return text.split('&amp;').join('&');
}

function stripScriptBlocks(input: string): string {
  let text = input;
  let lower = text.toLowerCase();
  let start = lower.indexOf('<script');
  while (start !== -1) {
    const end = lower.indexOf('</script>', start);
    if (end === -1) {
      text = text.slice(0, start);
      break;
    }
    text = `${text.slice(0, start)} ${text.slice(end + 9)}`;
    lower = text.toLowerCase();
    start = lower.indexOf('<script', start);
  }
  return text;
}

function stripHtmlTags(input: string): string {
  let out = '';
  let i = 0;
  while (i < input.length) {
    const open = input.indexOf('<', i);
    if (open === -1) {
      out += input.slice(i);
      break;
    }
    out += input.slice(i, open);
    const close = input.indexOf('>', open + 1);
    if (close === -1) {
      const nextCode = input.charCodeAt(open + 1);
      const looksLikeTag =
        (nextCode >= 65 && nextCode <= 90) ||
        (nextCode >= 97 && nextCode <= 122) ||
        nextCode === 47 ||
        nextCode === 33;
      if (!looksLikeTag) {
        out += input.slice(open);
      }
      break;
    }
    out += ' ';
    i = close + 1;
  }
  return out;
}

export function sanitizeText(input: string, maxLength = DEFAULT_MAX_TEXT_LENGTH): string {
  const bounded = input.slice(0, Math.max(0, maxLength) + SANITIZE_INPUT_SLACK);
  const decoded = decodeCommonEntities(stripControlChars(bounded));
  const noScripts = stripScriptBlocks(decoded);
  const noTags = stripHtmlTags(noScripts);
  const noSchemes = noTags
    .replace(DANGEROUS_SCHEME_RE, '')
    .replace(INLINE_HANDLER_RE, '');
  return noSchemes.replace(WHITESPACE_RUN_RE, ' ').trim().slice(0, Math.max(0, maxLength));
}

export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  let raw = stripControlChars(String(value));
  const first = raw.charAt(0);
  const isFormulaLead =
    first === '=' || first === '+' || first === '-' || first === '@' || first === '\t' || first === '\r';
  if (isFormulaLead && !isPlainNegativeNumber(raw)) {
    raw = `'${raw}`;
  }
  if (raw.includes(',') || raw.includes('"') || raw.includes('\n') || raw.includes('\r')) {
    return `"${raw.split('"').join('""')}"`;
  }
  return raw;
}

export function assertSafeUploadPayload(rawText: string, maxBytes = MAX_UPLOAD_BYTES): void {
  const byteLength = new TextEncoder().encode(rawText).byteLength;
  if (byteLength > maxBytes) {
    throw new ScenarioInputError(
      'PAYLOAD_TOO_LARGE',
      `Payload size (${byteLength} bytes) exceeds maximum allowed ${maxBytes} bytes`,
    );
  }
  if (rawText.indexOf('\u0000') !== -1) {
    throw new ScenarioInputError('DISGUISED_MARKUP', 'Payload contains disallowed NUL bytes');
  }
  const withoutBom = rawText.startsWith('\uFEFF') ? rawText.slice(1) : rawText;
  const trimmed = withoutBom.trimStart();
  if (trimmed.length === 0) {
    throw new ScenarioInputError('EMPTY_INPUT', 'Uploaded scenario payload is empty');
  }
  const prefix = trimmed.slice(0, 32).toLowerCase();
  if (DISGUISED_MARKUP_PREFIXES.some((marker) => prefix.startsWith(marker))) {
    throw new ScenarioInputError('DISGUISED_MARKUP', 'Disguised HTML/SVG/XML upload rejected');
  }
}

export function generateSecureId(prefix: string): string {
  const cryptoApi = globalThis.crypto;
  let hex = '';
  if (typeof cryptoApi?.randomUUID === 'function') {
    hex = cryptoApi.randomUUID().split('-').join('').slice(0, 12);
  } else if (typeof cryptoApi?.getRandomValues === 'function') {
    const bytes = new Uint8Array(6);
    cryptoApi.getRandomValues(bytes);
    hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  } else {
    throw new Error('Web Crypto API is unavailable for secure ID generation');
  }
  return `${prefix}_${hex}`;
}
