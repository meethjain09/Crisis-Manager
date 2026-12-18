import { describe, expect, it } from 'vitest';
import {
  assertSafeUploadPayload,
  escapeCsvCell,
  generateSecureId,
  sanitizeText,
  ScenarioInputError,
  stripControlChars,
} from '../../src/engine/sanitize';

describe('sanitize helpers', () => {
  it('strips ASCII control chars while preserving tab/newline/CR', () => {
    const raw = `A\u0000B\u0007C\u000BD\u001FE\u007FF\tG\nH\rI`;
    expect(stripControlChars(raw)).toBe('ABCDEF\tG\nH\rI');
  });

  it('strips script blocks, encoded XSS tags, dangerous schemes, and inline handlers', () => {
    expect(sanitizeText('Hello <script>alert(1)</script> world')).toBe('Hello world');
    expect(sanitizeText('&lt;img src=x onerror=alert(1)&gt;Workshop')).toBe('Workshop');
    expect(sanitizeText('Click javascript:alert(1) now')).toBe('Click alert(1) now');
    expect(sanitizeText('data:text/html,<script>x</script>safe')).toBe('safe');
    expect(sanitizeText('Safe < 120 attendees')).toBe('Safe < 120 attendees');
  });

  it('neutralizes CSV formula injection and preserves finite negative numbers', () => {
    expect(escapeCsvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(escapeCsvCell('+cmd')).toBe("'+cmd");
    expect(escapeCsvCell('@evil')).toBe("'@evil");
    expect(escapeCsvCell('-1+1')).toBe("'-1+1");
    expect(escapeCsvCell('-118400')).toBe('-118400');
    expect(escapeCsvCell(-118400)).toBe('-118400');
    expect(escapeCsvCell('Line 1, "quoted"\nLine 2')).toBe('"Line 1, ""quoted""\nLine 2"');
    expect(escapeCsvCell(null)).toBe('');
  });

  it('rejects empty, oversized, NUL-byte, and disguised HTML/SVG uploads', () => {
    const expectCode = (input: string, code: string, maxBytes?: number) => {
      try {
        assertSafeUploadPayload(input, maxBytes);
        throw new Error(`Expected ScenarioInputError(${code})`);
      } catch (err) {
        expect(err).toBeInstanceOf(ScenarioInputError);
        expect((err as ScenarioInputError).code).toBe(code);
      }
    };

    expectCode('   \n  ', 'EMPTY_INPUT');
    expectCode('{"a":1}', 'PAYLOAD_TOO_LARGE', 4);
    expectCode('{"a":"\u0000"}', 'DISGUISED_MARKUP');
    expectCode('<svg onload=alert(1)>', 'DISGUISED_MARKUP');
    expectCode('<!DOCTYPE html><html></html>', 'DISGUISED_MARKUP');
    expect(() => assertSafeUploadPayload('{"ok":true}')).not.toThrow();
  });

  it('generates CSPRNG prefixed IDs without Math.random()', () => {
    const id1 = generateSecureId('UPD');
    const id2 = generateSecureId('UPD');
    expect(id1).toMatch(/^UPD_[0-9a-f]{12}$/);
    expect(id2).toMatch(/^UPD_[0-9a-f]{12}$/);
    expect(id1).not.toBe(id2);
  });
});
