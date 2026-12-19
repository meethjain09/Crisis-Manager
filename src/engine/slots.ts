import type { Slot, SlotId } from './types.js';

export function sortSlotsChronologically(slots: readonly Slot[]): Slot[] {
  return [...slots].sort((a, b) => a.index - b.index);
}

export function buildSlotIndex(slots: readonly Slot[]): Map<SlotId, Slot> {
  const map = new Map<SlotId, Slot>();
  for (const slot of slots) {
    map.set(slot.id, slot);
  }
  return map;
}

export function getOccupiedSlots(
  slots: readonly Slot[],
  startSlotId: SlotId,
  durationSlots: number,
): SlotId[] | null {
  if (!Number.isInteger(durationSlots) || durationSlots < 1) {
    return null;
  }

  let startSlot: Slot | undefined;
  const byIndex = new Map<number, Slot>();
  for (const slot of slots) {
    byIndex.set(slot.index, slot);
    if (slot.id === startSlotId) {
      startSlot = slot;
    }
  }

  if (!startSlot) {
    return null;
  }

  const occupied: SlotId[] = [];
  for (let offset = 0; offset < durationSlots; offset++) {
    const candidate = byIndex.get(startSlot.index + offset);
    if (!candidate || candidate.day !== startSlot.day) {
      return null;
    }
    occupied.push(candidate.id);
  }

  return occupied;
}

export function isSlotBeforeClock(
  slotMap: ReadonlyMap<SlotId, Slot>,
  slotId: SlotId,
  clockSlotId: SlotId | null,
): boolean {
  if (clockSlotId === null) {
    return false;
  }

  const slot = slotMap.get(slotId);
  if (!slot) {
    throw new Error(`Unknown slotId "${slotId}"`);
  }

  const clock = slotMap.get(clockSlotId);
  if (!clock) {
    throw new Error(`Unknown clockSlotId "${clockSlotId}"`);
  }

  return slot.index < clock.index;
}

export function classifyEventLockAtClock(
  slotMap: ReadonlyMap<SlotId, Slot>,
  occupiedSlotIds: readonly SlotId[],
  clockSlotId: SlotId | null,
): 'upcoming' | 'in_progress' | 'completed' {
  if (clockSlotId === null || occupiedSlotIds.length === 0) {
    return 'upcoming';
  }

  const firstId = occupiedSlotIds[0];
  const lastId = occupiedSlotIds[occupiedSlotIds.length - 1];
  if (firstId === undefined || lastId === undefined) {
    return 'upcoming';
  }

  const firstSlot = slotMap.get(firstId);
  if (!firstSlot) {
    throw new Error(`Unknown occupied slotId "${firstId}"`);
  }

  const lastSlot = slotMap.get(lastId);
  if (!lastSlot) {
    throw new Error(`Unknown occupied slotId "${lastId}"`);
  }

  const clockSlot = slotMap.get(clockSlotId);
  if (!clockSlot) {
    throw new Error(`Unknown clockSlotId "${clockSlotId}"`);
  }

  if (lastSlot.index < clockSlot.index) {
    return 'completed';
  }

  if (firstSlot.index < clockSlot.index && clockSlot.index <= lastSlot.index) {
    return 'in_progress';
  }

  return 'upcoming';
}
