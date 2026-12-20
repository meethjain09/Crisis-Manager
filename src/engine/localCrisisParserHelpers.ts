const isDigit = (code: number): boolean => code >= 48 && code <= 57;
const isDigitDotComma = (code: number): boolean => isDigit(code) || code === 46 || code === 44;
const isAsciiLetter = (code: number): boolean => (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
const isWordChar = (code: number): boolean => isDigit(code) || isAsciiLetter(code) || code === 95;

export function isNegatedAt(lower: string, pos: number): boolean {
  if (pos < 0) return false;
  const start = Math.max(0, pos - 48);
  const precedingWords: string[] = [];
  let cursor = pos;
  while (precedingWords.length < 4) {
    while (cursor > start && lower.charCodeAt(cursor - 1) === 32) cursor--;
    const wordEnd = cursor;
    while (cursor > start) {
      const code = lower.charCodeAt(cursor - 1);
      if (!isAsciiLetter(code) && code !== 39) break;
      cursor--;
    }
    if (cursor === wordEnd) break;
    precedingWords.push(lower.slice(cursor, wordEnd));
    if (cursor <= start || lower.charCodeAt(cursor - 1) !== 32) break;
  }
  const negators = new Set(['not', 'never', "don't", "doesn't", "didn't", "won't", "wouldn't", 'cannot', "can't"]);
  return precedingWords.slice(0, 3).some((word) => negators.has(word));
}

export function findPercentTargetPos(lower: string): number {
  const starts = ['drops by', 'drop by', 'dropped by', 'falls by', 'fall by', 'fell by', 'reduced by', 'cut by'];
  let best = -1;
  for (const phrase of starts) {
    let phrasePos = lower.indexOf(phrase);
    while (phrasePos !== -1) {
      let cursor = phrasePos + phrase.length;
      while (cursor < lower.length && lower.charCodeAt(cursor) === 32) cursor++;
      const numberStart = cursor;
      while (cursor < lower.length && isDigitDotComma(lower.charCodeAt(cursor))) cursor++;
      if (cursor > numberStart) {
        while (cursor < lower.length && lower.charCodeAt(cursor) === 32) cursor++;
        if (lower.charCodeAt(cursor) === 37) {
          cursor++;
          while (cursor < lower.length && lower.charCodeAt(cursor) === 32) cursor++;
          if (lower.slice(cursor, cursor + 2) === 'to'
            && (cursor + 2 === lower.length || !isWordChar(lower.charCodeAt(cursor + 2)))) {
            best = best === -1 ? phrasePos : Math.min(best, phrasePos);
          }
        }
      }
      phrasePos = lower.indexOf(phrase, phrasePos + 1);
    }
  }
  return best;
}
