import { describe, expect, it } from 'vitest';
import {
  buildSlotIndex,
  classifyEventLockAtClock,
  getOccupiedSlots,
  isSlotBeforeClock,
  sortSlotsChronologically,
} from '../../src/engine/slots';
import type { Slot } from '../../src/engine/types';

const SLOTS: Slot[] = [
  { id: 'D1S1', index: 0, day: 1, start: '09:00', end: '11:00' },
  { id: 'D1S2', index: 1, day: 1, start: '11:00', end: '13:00' },
  { id: 'D1S3', index: 2, day: 1, start: '14:00', end: '16:00' },
  { id: 'D2S1', index: 3, day: 2, start: '09:00', end: '11:00' },
  { id: 'D2S2', index: 4, day: 2, start: '11:00', end: '13:00' },
];

describe('slots helpers', () => {
  it('sorts slots chronologically without mutating input', () => {
    const unsorted = [SLOTS[3]!, SLOTS[1]!, SLOTS[0]!];
    const sorted = sortSlotsChronologically(unsorted);
    expect(sorted.map((s) => s.id)).toEqual(['D1S1', 'D1S2', 'D2S1']);
    expect(unsorted.map((s) => s.id)).toEqual(['D2S1', 'D1S2', 'D1S1']);
  });

  describe('getOccupiedSlots', () => {
    it('returns single slot for duration 1', () => {
      expect(getOccupiedSlots(SLOTS, 'D1S2', 1)).toEqual(['D1S2']);
    });

    it('returns consecutive same-day slots for duration 2', () => {
      expect(getOccupiedSlots(SLOTS, 'D1S2', 2)).toEqual(['D1S2', 'D1S3']);
    });

    it('returns null when event crosses day boundary', () => {
      expect(getOccupiedSlots(SLOTS, 'D1S3', 2)).toBeNull();
    });

    it('returns null when event runs past the final slot', () => {
      expect(getOccupiedSlots(SLOTS, 'D2S2', 2)).toBeNull();
    });

    it('returns null for invalid durations or unknown start slot', () => {
      expect(getOccupiedSlots(SLOTS, 'D1S1', 0)).toBeNull();
      expect(getOccupiedSlots(SLOTS, 'D1S1', -1)).toBeNull();
      expect(getOccupiedSlots(SLOTS, 'D1S1', 1.5)).toBeNull();
      expect(getOccupiedSlots(SLOTS, 'UNKNOWN', 1)).toBeNull();
    });
  });

  describe('isSlotBeforeClock & classifyEventLockAtClock', () => {
    const slotMap = buildSlotIndex(SLOTS);

    it('treats all slots and events as upcoming when clock is null', () => {
      expect(isSlotBeforeClock(slotMap, 'D1S1', null)).toBe(false);
      expect(classifyEventLockAtClock(slotMap, ['D1S1'], null)).toBe('upcoming');
      expect(classifyEventLockAtClock(slotMap, ['D1S2', 'D1S3'], null)).toBe('upcoming');
    });

    it('compares slot chronology strictly against clock', () => {
      expect(isSlotBeforeClock(slotMap, 'D1S1', 'D1S3')).toBe(true);
      expect(isSlotBeforeClock(slotMap, 'D1S2', 'D1S3')).toBe(true);
      expect(isSlotBeforeClock(slotMap, 'D1S3', 'D1S3')).toBe(false);
      expect(isSlotBeforeClock(slotMap, 'D2S1', 'D1S3')).toBe(false);
    });

    it('classifies completed, in_progress, and upcoming events relative to clock', () => {
      expect(classifyEventLockAtClock(slotMap, ['D1S1'], 'D1S3')).toBe('completed');
      expect(classifyEventLockAtClock(slotMap, ['D1S1', 'D1S2'], 'D1S3')).toBe('completed');
      expect(classifyEventLockAtClock(slotMap, ['D1S2', 'D1S3'], 'D1S3')).toBe('in_progress');
      expect(classifyEventLockAtClock(slotMap, ['D1S3'], 'D1S3')).toBe('upcoming');
      expect(classifyEventLockAtClock(slotMap, ['D2S1', 'D2S2'], 'D1S3')).toBe('upcoming');
      expect(classifyEventLockAtClock(slotMap, [], 'D1S3')).toBe('upcoming');
    });

    it('throws for unknown slot IDs when clock is set', () => {
      expect(() => isSlotBeforeClock(slotMap, 'BAD', 'D1S1')).toThrow();
      expect(() => isSlotBeforeClock(slotMap, 'D1S1', 'BAD')).toThrow();
      expect(() => classifyEventLockAtClock(slotMap, ['BAD'], 'D1S1')).toThrow();
      expect(() => classifyEventLockAtClock(slotMap, ['D1S1'], 'BAD')).toThrow();
    });
  });
});
