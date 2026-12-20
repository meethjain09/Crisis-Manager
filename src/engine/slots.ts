import type { Slot, SlotId } from './types.js';

export function parseTimeMinutes(hhmm: string, allowEndOfDay24 = false): number | null {
  if (hhmm.length !== 5 || hhmm.charCodeAt(2) !== 58) return null;
  const c0 = hhmm.charCodeAt(0) - 48;
  const c1 = hhmm.charCodeAt(1) - 48;
  const c3 = hhmm.charCodeAt(3) - 48;
  const c4 = hhmm.charCodeAt(4) - 48;
  if (c0 < 0 || c0 > 9 || c1 < 0 || c1 > 9 || c3 < 0 || c3 > 9 || c4 < 0 || c4 > 9) return null;
  const hh = c0 * 10 + c1;
  const mm = c3 * 10 + c4;
  if (allowEndOfDay24 && hh === 24 && mm === 0) return 1440;
  if (hh > 23 || mm > 59) return null;
  return hh * 60 + mm;
}

const slotBoundsCache = new WeakMap<Slot, { start: number; end: number }>();

function slotBounds(slot: Slot): { start: number; end: number } {
  const cached = slotBoundsCache.get(slot);
  if (cached !== undefined) return cached;
  const computed = {
    start: parseTimeMinutes(slot.start, false) ?? 0,
    end: parseTimeMinutes(slot.end, true) ?? 0,
  };
  slotBoundsCache.set(slot, computed);
  return computed;
}

export function sortSlotsChronologically(slots: readonly Slot[]): Slot[] {
  return [...slots].sort((a, b) => a.index - b.index);
}

export function timetableBreaks(slotMap: ReadonlyMap<SlotId, Slot>, ids: readonly SlotId[]): string {
  let note = '';
  let prior: Slot | undefined;
  for (const id of ids) {
    const next = slotMap.get(id);
    if (prior && next && prior.end < next.start) note += `. Timetable break ${prior.end}–${next.start}`;
    prior = next;
  }
  return note;
}

export function buildSlotIndex(slots: readonly Slot[]): Map<SlotId, Slot> {
  const map = new Map<SlotId, Slot>();
  for (const slot of slots) {
    map.set(slot.id, slot);
  }
  return map;
}

export function isClockAtOrAfter(candidate: Slot, prevClock: Slot): boolean {
  if (candidate.day !== prevClock.day) return candidate.day > prevClock.day;
  const cStart = slotBounds(candidate).start;
  const pStart = slotBounds(prevClock).start;
  if (cStart !== pStart) return cStart > pStart;
  return candidate.index >= prevClock.index;
}

export function isSlotFinishedAtClock(slot: Slot, clock: Slot): boolean {
  return slot.day < clock.day || (slot.day === clock.day && slotBounds(slot).end <= slotBounds(clock).start);
}

export function isSlotRemainingAtClock(slot: Slot, clock: Slot | undefined): boolean {
  return clock === undefined ? true : !isSlotFinishedAtClock(slot, clock);
}

const occupiedCache = new WeakMap<readonly Slot[], Map<string, SlotId[] | null>>();

export function getOccupiedSlots(
  slots: readonly Slot[],
  startSlotId: SlotId,
  durationSlots: number,
): SlotId[] | null {
  if (!Number.isInteger(durationSlots) || durationSlots < 1) {
    return null;
  }
  let cache = occupiedCache.get(slots);
  if (!cache) {
    cache = new Map<string, SlotId[] | null>();
    occupiedCache.set(slots, cache);
  }
  const cacheKey = `${startSlotId}::${durationSlots}`;
  const cached = cache.get(cacheKey);
  if (cached !== undefined || cache.has(cacheKey)) {
    return cached ?? null;
  }
  let startSlot: Slot | undefined;
  const byIndex = new Map<number, Slot>();
  for (const slot of slots) {
    byIndex.set(slot.index, slot);
    if (slot.id === startSlotId) startSlot = slot;
  }
  if (!startSlot) {
    cache.set(cacheKey, null);
    return null;
  }

  const occupied: Slot[] = [startSlot];
  for (let step = 1; step < durationSlots; step++) {
    const prev = occupied.at(-1);
    if (!prev) { cache.set(cacheKey, null); return null; }
    const prevEnd = slotBounds(prev).end;
    const directNext = byIndex.get(prev.index + 1);
    if (directNext && directNext.day === startSlot.day && slotBounds(directNext).start >= prevEnd) {
      occupied.push(directNext);
      continue;
    }
    let best: Slot | undefined;
    let bestGap = Infinity;
    for (const candidate of slots) {
      if (candidate.day !== startSlot.day) continue;
      const gap = slotBounds(candidate).start - prevEnd;
      if (gap < 0) continue;
      if (!best || gap < bestGap || (gap === bestGap && candidate.index < best.index)) {
        best = candidate;
        bestGap = gap;
      }
    }
    if (!best) { cache.set(cacheKey, null); return null; }
    occupied.push(best);
  }
  const result = occupied.map((s) => s.id);
  cache.set(cacheKey, result);
  return result;
}

export function isSlotBeforeClock(
  slotMap: ReadonlyMap<SlotId, Slot>,
  slotId: SlotId,
  clockSlotId: SlotId | null,
): boolean {
  if (clockSlotId === null) return false;
  const slot = slotMap.get(slotId);
  if (!slot) throw new Error(`Unknown slotId "${slotId}"`);
  const clock = slotMap.get(clockSlotId);
  if (!clock) throw new Error(`Unknown clockSlotId "${clockSlotId}"`);
  return slot.day < clock.day || (slot.day === clock.day && slotBounds(slot).start < slotBounds(clock).start);
}

export function classifyEventLockAtClock(
  slotMap: ReadonlyMap<SlotId, Slot>,
  occupiedSlotIds: readonly SlotId[],
  clockSlotId: SlotId | null,
): 'upcoming' | 'in_progress' | 'completed' {
  if (clockSlotId === null || occupiedSlotIds.length === 0) return 'upcoming';
  const clockSlot = slotMap.get(clockSlotId);
  if (!clockSlot) throw new Error(`Unknown clockSlotId "${clockSlotId}"`);

  let minDay = Infinity;
  let minStart = Infinity;
  let maxDay = -Infinity;
  let maxEnd = -Infinity;
  for (const sId of occupiedSlotIds) {
    const slot = slotMap.get(sId);
    if (!slot) throw new Error(`Unknown occupied slotId "${sId}"`);
    const bounds = slotBounds(slot);
    if (slot.day < minDay || (slot.day === minDay && bounds.start < minStart)) {
      minDay = slot.day;
      minStart = bounds.start;
    }
    if (slot.day > maxDay || (slot.day === maxDay && bounds.end > maxEnd)) {
      maxDay = slot.day;
      maxEnd = bounds.end;
    }
  }

  const cDay = clockSlot.day;
  const cStart = slotBounds(clockSlot).start;
  if (maxDay < cDay || (maxDay === cDay && maxEnd <= cStart)) return 'completed';
  if (minDay < cDay || (minDay === cDay && minStart < cStart)) return 'in_progress';
  return 'upcoming';
}

export function doSlotsOverlap(a: Slot, b: Slot): boolean {
  if (a.id === b.id) return true;
  if (a.day !== b.day) return false;
  const aStart = parseTimeMinutes(a.start, false);
  const aEnd = parseTimeMinutes(a.end, true);
  const bStart = parseTimeMinutes(b.start, false);
  const bEnd = parseTimeMinutes(b.end, true);
  if (aStart === null || aEnd === null || bStart === null || bEnd === null) return false;
  return aStart < bEnd && bStart < aEnd;
}

export function buildSlotOverlapMap(slots: readonly Slot[]): Map<SlotId, SlotId[]> {
  const map = new Map<SlotId, SlotId[]>();
  for (const slot of slots) {
    const overlapping: SlotId[] = [];
    for (const other of slots) {
      if (doSlotsOverlap(slot, other)) overlapping.push(other.id);
    }
    map.set(slot.id, overlapping);
  }
  return map;
}

export function expandPhysicalOutageSlots(
  slots: readonly Slot[],
  slotOverlaps: ReadonlyMap<SlotId, readonly SlotId[]>,
  clockSlot: Slot | undefined,
  explicitSlotIds: readonly SlotId[] | undefined,
): SlotId[] {
  if (explicitSlotIds === undefined) {
    return slots.filter((s) => isSlotRemainingAtClock(s, clockSlot)).map((s) => s.id);
  }
  if (!explicitSlotIds.length) return [];
  const remaining = clockSlot ? slots.filter(s => isSlotRemainingAtClock(s, clockSlot)) : slots;
  const requested = new Set(explicitSlotIds);
  const expanded = new Set<SlotId>();
  for (const slot of remaining) {
    if (!requested.has(slot.id)) continue;
    for (const id of slotOverlaps.get(slot.id) ?? [slot.id]) expanded.add(id);
  }
  return remaining.filter(s => expanded.has(s.id)).map(s => s.id);
}
