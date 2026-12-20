import { z } from 'zod';
import { MAX_PARSE_TEXT_LENGTH } from './defaults.js';
import { parseInrAmount } from './normalizeHelpers.js';
import { generateSecureId, sanitizeText } from './sanitize.js';
import { UpdateSchema } from './schema.js';
import { findPercentTargetPos, isNegatedAt } from './localCrisisParserHelpers.js';
import type { Update } from './types.js';

export const CrisisContextSchema = z.object({
  slotIds: z.array(z.string().trim().min(1).max(64)).max(200),
  venueIds: z.array(z.string().trim().min(1).max(64)).max(200),
  venueNames: z.array(z.object({ id: z.string().trim().min(1).max(64), name: z.string().trim().min(1).max(120) })).max(200),
  eventIds: z.array(z.string().trim().min(1).max(64)).max(500),
  speakerIds: z.array(z.string().trim().min(1).max(64)).max(500),
  volunteerIds: z.array(z.string().trim().min(1).max(64)).max(1000),
});

export type CrisisContext = z.infer<typeof CrisisContextSchema>;

export interface ParseDiagnosticsResult {
  updates: Update[];
  ambiguities: string[];
}

const CLOSE_KEYWORDS = ['close', 'closed', 'closes', 'closing', 'flood', 'leak', 'outage', 'shut'];
const SPEAKER_KEYWORDS = ['speaker', 'cancel', 'cancels', 'cancelled', 'canceled'];
const VOLUNTEER_KEYWORDS = ['volunteer', 'volunteers', 'staff'];
const GRANT_KEYWORDS = ['grant', 'grants', 'bonus', 'topup', 'contribute', 'contributes', 'added', 'adds', 'add', 'increase', 'increases', 'increased', 'extra'];
const CUT_KEYWORDS = ['withdraw', 'withdraws', 'withdrawal', 'withdrew', 'cut', 'cuts', 'drop', 'drops', 'dropped', 'lose', 'loses', 'lost', 'reduce', 'reduces', 'reduced', 'deduct'];
const SET_TARGET_PHRASES = [
  'set budget to', 'budget set to', 'budget to ', 'drops to', 'drop to', 'dropped to',
  'drops from', 'drop from', 'dropped from', 'falls from', 'fell from', 'reduced from', 'cut from',
  'falls to', 'fall to', 'fell to', 'reduced to', 'reduce to', 'cut to', 'cuts to',
  'increases to', 'increase to', 'rises to', 'rise to', 'revised budget is',
  'revised budget to', 'new budget', 'budget becomes', 'budget is now',
];
const AMOUNT_SUFFIXES: ReadonlyArray<string> = ['crore', 'cr', 'lakhs', 'lakh', 'lac', 'thousand', 'k', 'l'];
const DOT_ABBREVS = new Set(['rs', 'mr', 'dr', 'prof', 'st']);

const isDigit = (c: number): boolean => c >= 48 && c <= 57;
const isDigitDotComma = (c: number): boolean => isDigit(c) || c === 46 || c === 44;
const isAsciiLetter = (c: number): boolean => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isWordChar = (c: number): boolean => isDigit(c) || isAsciiLetter(c) || c === 95;

function findWordPos(lowerHay: string, token: string): number {
  if (token.length === 0) return -1;
  const lowerTok = token.toLowerCase();
  let start = lowerHay.indexOf(lowerTok);
  while (start !== -1) {
    const beforeOk = start === 0 || !isWordChar(lowerHay.charCodeAt(start - 1));
    const end = start + lowerTok.length;
    const afterOk = end >= lowerHay.length || !isWordChar(lowerHay.charCodeAt(end));
    if (beforeOk && afterOk) return start;
    start = lowerHay.indexOf(lowerTok, start + 1);
  }
  return -1;
}

function firstKeywordPos(lower: string, keywords: readonly string[]): number {
  let best = -1;
  for (const kw of keywords) {
    const p = findWordPos(lower, kw);
    if (p !== -1 && (best === -1 || p < best)) best = p;
  }
  return best;
}

function firstPhrasePos(lower: string, phrases: readonly string[]): number {
  let best = -1;
  for (const ph of phrases) {
    const p = lower.indexOf(ph);
    if (p !== -1 && (best === -1 || p < best)) best = p;
  }
  return best;
}

function splitOnThen(chunk: string): string[] {
  const out: string[] = [];
  const lower = chunk.toLowerCase();
  let start = 0;
  let idx = lower.indexOf(' then ', start);
  while (idx !== -1) {
    const part = chunk.slice(start, idx).trim();
    if (part.length > 0) out.push(part);
    start = idx + 6;
    idx = lower.indexOf(' then ', start);
  }
  const tail = chunk.slice(start).trim();
  if (tail.length > 0) out.push(tail);
  return out;
}

function splitIntoClauses(clean: string): string[] {
  const rawChunks: string[] = [];
  let start = 0;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean.charAt(i);
    let isBreak = ch === ';' || ch === '\n';
    if (!isBreak && ch === '.') {
      const prevDigit = i > 0 && isDigit(clean.charCodeAt(i - 1));
      const nextDigit = i + 1 < clean.length && isDigit(clean.charCodeAt(i + 1));
      if (!(prevDigit && nextDigit)) {
        let wStart = i;
        while (wStart > 0 && isAsciiLetter(clean.charCodeAt(wStart - 1))) wStart--;
        const wordBefore = clean.slice(wStart, i).toLowerCase();
        if (!DOT_ABBREVS.has(wordBefore)) isBreak = true;
      }
    }
    if (isBreak) {
      const piece = clean.slice(start, i).trim();
      if (piece.length > 0) rawChunks.push(piece);
      start = i + 1;
    }
  }
  const tail = clean.slice(start).trim();
  if (tail.length > 0) rawChunks.push(tail);
  return rawChunks.flatMap(splitOnThen);
}

function extractFirstPercent(text: string): number | undefined {
  let pctIdx = text.indexOf('%');
  while (pctIdx !== -1) {
    let end = pctIdx;
    while (end > 0 && text.charCodeAt(end - 1) === 32) end--;
    let start = end;
    while (start > 0 && isDigitDotComma(text.charCodeAt(start - 1))) start--;
    const token = text.slice(start, end).split(',').join('');
    if (token.length > 0) {
      const val = Number(token);
      if (Number.isFinite(val) && val > 0 && val <= 100) return val;
    }
    pctIdx = text.indexOf('%', pctIdx + 1);
  }
  return undefined;
}

function extractFirstInrAmount(text: string, slotIds: readonly string[], last = false): number | undefined {
  const lower = text.toLowerCase();
  const len = text.length;
  let found: number | undefined;
  let i = 0;
  while (i < len) {
    if (!isDigit(text.charCodeAt(i))) { i++; continue; }
    const numStart = i;
    while (i < len && isDigitDotComma(text.charCodeAt(i))) i++;
    const numRaw = text.slice(numStart, i);
    let after = i;
    while (after < len && text.charCodeAt(after) === 32) after++;
    if (after < len && text.charAt(after) === '%') continue;
    const backSlice = lower.slice(Math.max(0, numStart - 5), numStart).trimEnd();
    const hasCurrencyPrefix = backSlice.endsWith('₹') || backSlice.endsWith('inr') || backSlice.endsWith('rs.') || backSlice.endsWith('rs');
    const prevCode = numStart > 0 ? lower.charCodeAt(numStart - 1) : 32;
    if (isAsciiLetter(prevCode) && !hasCurrencyPrefix) continue;
    let wordEnd = after;
    while (wordEnd < len && isAsciiLetter(lower.charCodeAt(wordEnd))) wordEnd++;
    const word = lower.slice(after, wordEnd);
    const suffix = AMOUNT_SUFFIXES.includes(word) ? word : '';
    if (slotIds.some((s) => findWordPos(s.toLowerCase(), numRaw) !== -1)) continue;
    const numericVal = Number(numRaw.split(',').join(''));
    if (!Number.isFinite(numericVal) || (!hasCurrencyPrefix && suffix.length === 0 && numericVal < 100)) continue;
    const parsed = parseInrAmount(`${numRaw}${suffix}`);
    if (parsed !== undefined && parsed > 0) {
      if (!last) return parsed;
      found = parsed;
    }
  }
  return found;
}

export function sanitizeUpdateStrings(update: Update): Update {
  const cleanDesc = update.description !== undefined ? sanitizeText(update.description, 240) : undefined;
  if (update.type === 'SPONSOR_WITHDRAW') {
    const cleanSponsor = update.sponsorName !== undefined ? sanitizeText(update.sponsorName, 100) : undefined;
    return { ...update, ...(cleanDesc !== undefined ? { description: cleanDesc } : {}), ...(cleanSponsor !== undefined ? { sponsorName: cleanSponsor } : {}) };
  }
  return { ...update, ...(cleanDesc !== undefined ? { description: cleanDesc } : {}) };
}

function parseClause(clause: string, context: CrisisContext): { actions: Array<{ pos: number; raw: unknown }>; ambiguities: string[] } {
  const lower = clause.toLowerCase();
  const actions: Array<{ pos: number; raw: unknown }> = [];
  const ambiguities: string[] = [];

  let atSlotId: string | null = null;
  let bestSlotPos = Infinity;
  for (const sId of context.slotIds) {
    const p = findWordPos(lower, sId);
    if (p !== -1 && p < bestSlotPos) { bestSlotPos = p; atSlotId = sId; }
  }

  const venueWord = findWordPos(lower, 'venue') !== -1 || findWordPos(lower, 'room') !== -1 || findWordPos(lower, 'hall') !== -1;
  const rawClosePos = firstKeywordPos(lower, CLOSE_KEYWORDS);
  const closePos = isNegatedAt(lower, rawClosePos) ? -1 : rawClosePos;
  const unavailPos = findWordPos(lower, 'unavailable');
  const effClosePos = closePos !== -1 ? closePos : (venueWord ? unavailPos : -1);
  if (effClosePos !== -1) {
    const matches = new Map<string, number>();
    for (const vId of context.venueIds) {
      const p = findWordPos(lower, vId);
      if (p !== -1) matches.set(vId, p);
    }
    for (const entry of context.venueNames) {
      const nameLower = entry.name.toLowerCase();
      if (nameLower.length >= 3) {
        const p = lower.indexOf(nameLower);
        if (p !== -1 && !matches.has(entry.id)) matches.set(entry.id, p);
      }
    }
    if (matches.size > 0) {
      const slotMentions = context.slotIds.flatMap((id) => {
        const pos = findWordPos(lower, id);
        return pos === -1 ? [] : [{ id, pos }];
      });
      const grouped = new Map<string | null, string[]>();
      for (const [id, venuePos] of Array.from(matches.entries()).sort((a, b) => a[1] - b[1])) {
        const slot = slotMentions.reduce<{ id: string; distance: number } | undefined>((best, item) => {
          const distance = Math.abs(item.pos - venuePos);
          return best === undefined || distance < best.distance ? { id: item.id, distance } : best;
        }, undefined);
        const effectiveSlot = slot?.id ?? atSlotId;
        const ids = grouped.get(effectiveSlot) ?? [];
        ids.push(id);
        grouped.set(effectiveSlot, ids);
      }
      for (const [slotId, venueIds] of grouped) {
        const firstVenuePos = Math.min(...venueIds.map((id) => matches.get(id) ?? 0));
        actions.push({
          pos: Math.min(effClosePos, firstVenuePos),
          raw: { id: generateSecureId('U_AI'), type: 'VENUE_CLOSE', atSlotId: slotId, venueIds, description: clause },
        });
      }
    } else if (venueWord) {
      ambiguities.push(`Could not match a known venue ID/name in "${clause}"`);
    }
  }

  const rawSpeakerPos = firstKeywordPos(lower, SPEAKER_KEYWORDS);
  const speakerPos = isNegatedAt(lower, rawSpeakerPos) ? -1 : rawSpeakerPos;
  if (speakerPos !== -1) {
    const matchedSpeaker = context.speakerIds.find((sId) => findWordPos(lower, sId) !== -1);
    const matchedEvent = context.eventIds.find((eId) => findWordPos(lower, eId) !== -1);
    if (matchedSpeaker || matchedEvent) {
      actions.push({ pos: speakerPos, raw: { id: generateSecureId('U_AI'), type: 'SPEAKER_CANCEL', atSlotId, ...(matchedSpeaker ? { speakerId: matchedSpeaker } : {}), ...(matchedEvent ? { eventId: matchedEvent } : {}), description: clause } });
    } else if (findWordPos(lower, 'speaker') !== -1) {
      ambiguities.push(`Could not match a known speaker or event ID in "${clause}"`);
    }
  }

  const volPos = firstKeywordPos(lower, VOLUNTEER_KEYWORDS);
  const notUnavailable = /\bnot\s+unavailable\b/.test(lower);
  const explicitlyUnavailable = !notUnavailable && /\b(?:unavailable|not available|no longer available|cannot attend|can't attend)\b/.test(lower);
  const explicitlyAvailable = notUnavailable || (/\bavailable\b/.test(lower) && !explicitlyUnavailable);
  if (volPos !== -1 && explicitlyUnavailable) {
    const matchedVols = context.volunteerIds.filter((vId) => findWordPos(lower, vId) !== -1);
    if (matchedVols.length > 0) {
      actions.push({ pos: volPos, raw: { id: generateSecureId('U_AI'), type: 'VOLUNTEER_UNAVAILABLE', atSlotId, volunteerIds: matchedVols, description: clause } });
    } else {
      ambiguities.push(`Could not match a known volunteer ID in "${clause}"`);
    }
  } else if (volPos !== -1 && !explicitlyAvailable) {
    ambiguities.push(`Clarify whether a volunteer is unavailable in "${clause}"`);
  }

  const explicitPercentTarget = findPercentTargetPos(lower);
  const phraseTarget = firstPhrasePos(lower, SET_TARGET_PHRASES);
  const rawTargetPos = phraseTarget === -1 ? explicitPercentTarget
    : explicitPercentTarget === -1 ? phraseTarget : Math.min(phraseTarget, explicitPercentTarget);
  const targetPos = isNegatedAt(lower, rawTargetPos) ? -1 : rawTargetPos;
  const isSetTargetBudget = targetPos !== -1;
  const rawGrantPos = isSetTargetBudget ? -1 : firstKeywordPos(lower, GRANT_KEYWORDS);
  const rawCutPos = isSetTargetBudget ? -1 : firstKeywordPos(lower, CUT_KEYWORDS);
  const grantPos = isNegatedAt(lower, rawGrantPos) ? -1 : rawGrantPos;
  const cutPos = isNegatedAt(lower, rawCutPos) ? -1 : rawCutPos;
  const hasGrantIntent = grantPos !== -1;
  const hasCutIntent = cutPos !== -1;
  const sponsorPos = findWordPos(lower, 'sponsor');
  const budgetPos = findWordPos(lower, 'budget');
  if (isSetTargetBudget || hasGrantIntent || hasCutIntent || sponsorPos !== -1 || budgetPos !== -1) {
    const pctVal = extractFirstPercent(clause);
    const amountVal = extractFirstInrAmount(clause, context.slotIds, isSetTargetBudget);
    const finPos = targetPos !== -1 ? targetPos : grantPos !== -1 ? grantPos : cutPos !== -1 ? cutPos : sponsorPos !== -1 ? sponsorPos : budgetPos;
    if (hasGrantIntent && hasCutIntent) {
      ambiguities.push(`Conflicting grant and withdrawal terms in "${clause}"`);
    } else if (isSetTargetBudget) {
      if (amountVal !== undefined) actions.push({ pos: finPos, raw: { id: generateSecureId('U_AI'), type: 'BUDGET_CHANGE', atSlotId, newBudget: amountVal, description: clause } });
      else ambiguities.push(`Specify an exact INR target amount for "${clause}"`);
    } else if (hasGrantIntent) {
      if (amountVal !== undefined) actions.push({ pos: finPos, raw: { id: generateSecureId('U_AI'), type: 'BUDGET_CHANGE', atSlotId, delta: amountVal, description: clause } });
      else if (pctVal !== undefined) actions.push({ pos: finPos, raw: { id: generateSecureId('U_AI'), type: 'BUDGET_CHANGE', atSlotId, percentDelta: pctVal, description: clause } });
      else ambiguities.push(`Specify a grant INR amount or percentage in "${clause}"`);
    } else if (hasCutIntent || (sponsorPos !== -1 && rawCutPos === -1 && (pctVal !== undefined || amountVal !== undefined))) {
      if (pctVal !== undefined) actions.push({ pos: finPos, raw: { id: generateSecureId('U_AI'), type: 'SPONSOR_WITHDRAW', atSlotId, percent: pctVal, description: clause } });
      else if (amountVal !== undefined) actions.push({ pos: finPos, raw: { id: generateSecureId('U_AI'), type: 'SPONSOR_WITHDRAW', atSlotId, amount: amountVal, description: clause } });
      else ambiguities.push(`Specify a withdrawal INR amount or percentage in "${clause}"`);
    } else if (budgetPos !== -1 && (amountVal !== undefined || pctVal !== undefined)) {
      ambiguities.push(`Clarify whether "${clause}" sets a new budget, adds a grant, or cuts funding`);
    }
  }

  actions.sort((a, b) => a.pos - b.pos);
  return { actions, ambiguities };
}

export function parseDisruptionWithDiagnostics(text: string, context: CrisisContext): ParseDiagnosticsResult {
  const clean = sanitizeText(text, MAX_PARSE_TEXT_LENGTH);
  if (clean.length === 0) return { updates: [], ambiguities: [] };
  const clauses = splitIntoClauses(clean);
  const updates: Update[] = [];
  const ambiguities: string[] = [];
  for (const clause of clauses) {
    const parsedClause = parseClause(clause, context);
    ambiguities.push(...parsedClause.ambiguities);
    for (const item of parsedClause.actions) {
      const checked = UpdateSchema.safeParse(item.raw);
      if (checked.success) updates.push(sanitizeUpdateStrings(checked.data));
    }
  }
  return { updates, ambiguities };
}

export function parseDisruptionLocally(text: string, context: CrisisContext): Update[] {
  return parseDisruptionWithDiagnostics(text, context).updates;
}
