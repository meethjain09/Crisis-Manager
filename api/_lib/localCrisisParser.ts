import { z } from 'zod';
import { MAX_BRIEFING_SUMMARY_LENGTH, MAX_PARSE_TEXT_LENGTH } from '../../src/engine/defaults.js';
import { parseInrAmount } from '../../src/engine/normalizeHelpers.js';
import { generateSecureId, sanitizeText } from '../../src/engine/sanitize.js';
import { UpdateSchema } from '../../src/engine/schema.js';
import type { Update } from '../../src/engine/types.js';

export const CrisisContextSchema = z.object({
  slotIds: z.array(z.string().trim().min(1).max(64)).max(200),
  venueIds: z.array(z.string().trim().min(1).max(64)).max(200),
  venueNames: z.array(
    z.object({
      id: z.string().trim().min(1).max(64),
      name: z.string().trim().min(1).max(120),
    }),
  ).max(200),
  eventIds: z.array(z.string().trim().min(1).max(64)).max(500),
  speakerIds: z.array(z.string().trim().min(1).max(64)).max(500),
  volunteerIds: z.array(z.string().trim().min(1).max(64)).max(1000),
});

export type CrisisContext = z.infer<typeof CrisisContextSchema>;

export const BriefingInputSchema = z.object({
  step: z.number().int().min(0),
  updateSummary: z.string().min(1).max(MAX_BRIEFING_SUMMARY_LENGTH),
  budgetBefore: z.number().int().min(0),
  budgetAfter: z.number().int().min(0),
  totalSpend: z.number().int().min(0),
  remainingFunds: z.number().int(),
  activeEvents: z.number().int().min(0),
  cancelledEvents: z.number().int().min(0),
  eventsMoved: z.number().int().min(0),
  eventsCancelledNow: z.number().int().min(0),
  eventsReinstated: z.number().int().min(0),
  valid: z.boolean(),
});

export type BriefingInput = z.infer<typeof BriefingInputSchema>;

const CLOSE_KEYWORDS = ['close', 'closed', 'closes', 'closing', 'flood', 'leak', 'outage', 'unavailable', 'shut'];
const BUDGET_KEYWORDS = ['sponsor', 'budget', 'cut', 'drop', 'drops', 'withdraw', 'withdraws', 'withdrawal', 'grant'];
const SPEAKER_KEYWORDS = ['speaker', 'cancel', 'cancels', 'cancelled', 'canceled'];
const VOLUNTEER_KEYWORDS = ['volunteer', 'volunteers', 'staff'];

const AMOUNT_SUFFIXES: ReadonlyArray<string> = ['crore', 'cr', 'lakhs', 'lakh', 'lac', 'thousand', 'k'];

function isDigitOrDotOrComma(code: number): boolean {
  return (code >= 48 && code <= 57) || code === 46 || code === 44;
}

function isAsciiLetter(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function extractFirstPercent(text: string): number | undefined {
  let pctIdx = text.indexOf('%');
  while (pctIdx !== -1) {
    let end = pctIdx;
    while (end > 0 && text.charCodeAt(end - 1) === 32) end--;
    let start = end;
    while (start > 0 && isDigitOrDotOrComma(text.charCodeAt(start - 1))) start--;
    const token = text.slice(start, end).split(',').join('');
    if (token.length > 0) {
      const val = Number(token);
      if (Number.isFinite(val) && val > 0 && val <= 100) return val;
    }
    pctIdx = text.indexOf('%', pctIdx + 1);
  }
  return undefined;
}

function isWordChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95
  );
}

function matchesWord(haystack: string, token: string): boolean {
  if (token.length === 0) return false;
  const lowerHay = haystack.toLowerCase();
  const lowerTok = token.toLowerCase();
  let start = lowerHay.indexOf(lowerTok);
  while (start !== -1) {
    const beforeOk = start === 0 || !isWordChar(lowerHay.charCodeAt(start - 1));
    const end = start + lowerTok.length;
    const afterOk = end >= lowerHay.length || !isWordChar(lowerHay.charCodeAt(end));
    if (beforeOk && afterOk) return true;
    start = lowerHay.indexOf(lowerTok, start + 1);
  }
  return false;
}

function hasAnyKeyword(lowerText: string, keywords: readonly string[]): boolean {
  return keywords.some((kw) => matchesWord(lowerText, kw));
}

function extractFirstInrAmount(text: string, slotIds: readonly string[]): number | undefined {
  const lower = text.toLowerCase();
  const len = text.length;
  let i = 0;
  while (i < len) {
    const code = text.charCodeAt(i);
    if (code < 48 || code > 57) {
      i++;
      continue;
    }
    const numStart = i;
    while (i < len && isDigitOrDotOrComma(text.charCodeAt(i))) i++;
    const numRaw = text.slice(numStart, i);
    let after = i;
    while (after < len && text.charCodeAt(after) === 32) after++;
    if (after < len && text.charAt(after) === '%') continue;

    // Look slightly back for currency markers (₹, INR, Rs.).
    const backSlice = lower.slice(Math.max(0, numStart - 5), numStart).trimEnd();
    const hasCurrencyPrefix =
      backSlice.endsWith('₹') || backSlice.endsWith('inr') || backSlice.endsWith('rs.') || backSlice.endsWith('rs');
    const prevCode = numStart > 0 ? lower.charCodeAt(numStart - 1) : 32;
    if (isAsciiLetter(prevCode) && !hasCurrencyPrefix) continue;

    // Look ahead for known INR suffix word.
    let wordEnd = after;
    while (wordEnd < len && isAsciiLetter(lower.charCodeAt(wordEnd))) wordEnd++;
    const word = lower.slice(after, wordEnd);
    const suffix = AMOUNT_SUFFIXES.includes(word) ? word : '';

    if (slotIds.some((s) => matchesWord(s.toLowerCase(), numRaw))) continue;
    const numericVal = Number(numRaw.split(',').join(''));
    if (!Number.isFinite(numericVal)) continue;
    if (!hasCurrencyPrefix && suffix.length === 0 && numericVal < 100) continue;

    const parsed = parseInrAmount(`${numRaw}${suffix}`);
    if (parsed !== undefined && parsed > 0) return parsed;
  }
  return undefined;
}

export function sanitizeUpdateStrings(update: Update): Update {
  const cleanDesc = update.description !== undefined ? sanitizeText(update.description, 240) : undefined;
  if (update.type === 'SPONSOR_WITHDRAW') {
    const cleanSponsor = update.sponsorName !== undefined ? sanitizeText(update.sponsorName, 100) : undefined;
    return {
      ...update,
      ...(cleanDesc !== undefined ? { description: cleanDesc } : {}),
      ...(cleanSponsor !== undefined ? { sponsorName: cleanSponsor } : {}),
    };
  }
  return {
    ...update,
    ...(cleanDesc !== undefined ? { description: cleanDesc } : {}),
  };
}

export function parseDisruptionLocally(text: string, context: CrisisContext): Update[] {
  const clean = sanitizeText(text, MAX_PARSE_TEXT_LENGTH);
  const lower = clean.toLowerCase();
  const atSlotId = context.slotIds.find((slotId) => matchesWord(lower, slotId.toLowerCase())) ?? null;
  const rawUpdates: unknown[] = [];

  if (hasAnyKeyword(lower, CLOSE_KEYWORDS)) {
    const venueSet = new Set<string>();
    for (const vId of context.venueIds) {
      if (matchesWord(lower, vId.toLowerCase())) venueSet.add(vId);
    }
    for (const entry of context.venueNames) {
      const nameLower = entry.name.toLowerCase();
      if (nameLower.length >= 3 && lower.includes(nameLower)) {
        venueSet.add(entry.id);
      }
    }
    if (venueSet.size > 0) {
      rawUpdates.push({
        id: generateSecureId('U_AI'),
        type: 'VENUE_CLOSE',
        atSlotId,
        venueIds: Array.from(venueSet),
        description: clean,
      });
    }
  }

  if (hasAnyKeyword(lower, BUDGET_KEYWORDS)) {
    const pctVal = extractFirstPercent(clean);
    const amountVal = extractFirstInrAmount(clean, context.slotIds);
    const isSetBudget = lower.includes('set budget to') || lower.includes('budget to ');
    if (isSetBudget && amountVal !== undefined) {
      rawUpdates.push({
        id: generateSecureId('U_AI'),
        type: 'BUDGET_CHANGE',
        atSlotId,
        newBudget: amountVal,
        description: clean,
      });
    } else if (pctVal !== undefined) {
      rawUpdates.push({
        id: generateSecureId('U_AI'),
        type: 'SPONSOR_WITHDRAW',
        atSlotId,
        percent: pctVal,
        description: clean,
      });
    } else if (amountVal !== undefined) {
      rawUpdates.push({
        id: generateSecureId('U_AI'),
        type: 'SPONSOR_WITHDRAW',
        atSlotId,
        amount: amountVal,
        description: clean,
      });
    }
  }

  if (hasAnyKeyword(lower, SPEAKER_KEYWORDS)) {
    const matchedSpeaker = context.speakerIds.find((sId) => matchesWord(lower, sId.toLowerCase()));
    const matchedEvent = context.eventIds.find((eId) => matchesWord(lower, eId.toLowerCase()));
    if (matchedSpeaker || matchedEvent) {
      rawUpdates.push({
        id: generateSecureId('U_AI'),
        type: 'SPEAKER_CANCEL',
        atSlotId,
        ...(matchedSpeaker ? { speakerId: matchedSpeaker } : {}),
        ...(matchedEvent ? { eventId: matchedEvent } : {}),
        description: clean,
      });
    }
  }

  if (hasAnyKeyword(lower, VOLUNTEER_KEYWORDS)) {
    const matchedVols = context.volunteerIds.filter((vId) => matchesWord(lower, vId.toLowerCase()));
    if (matchedVols.length > 0) {
      rawUpdates.push({
        id: generateSecureId('U_AI'),
        type: 'VOLUNTEER_UNAVAILABLE',
        atSlotId,
        volunteerIds: matchedVols,
        description: clean,
      });
    }
  }

  const valid: Update[] = [];
  for (const item of rawUpdates) {
    const parsed = UpdateSchema.safeParse(item);
    if (parsed.success) {
      valid.push(sanitizeUpdateStrings(parsed.data));
    }
  }
  return valid;
}

export function buildLocalBriefing(input: BriefingInput): string {
  const spendText = `INR ${input.totalSpend.toLocaleString('en-IN')}`;
  const remText = `INR ${input.remainingFunds.toLocaleString('en-IN')}`;
  const budgetText = `INR ${input.budgetAfter.toLocaleString('en-IN')}`;
  const validity = input.valid ? 'all hard constraints pass' : 'constraint violations remain';
  const summary =
    `Step ${input.step} (${input.updateSummary}) keeps spend at ${spendText} against a ${budgetText} budget (${remText} remaining), ` +
    `running ${input.activeEvents} active / ${input.cancelledEvents} cancelled event(s) (${input.eventsMoved} moved, ${input.eventsCancelledNow} newly cancelled, ${input.eventsReinstated} reinstated); ${validity}.`;
  return sanitizeText(summary, MAX_BRIEFING_SUMMARY_LENGTH);
}
