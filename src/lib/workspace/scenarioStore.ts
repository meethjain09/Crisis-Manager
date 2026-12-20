import { savePlanDraft } from './planDraftStore';
import { z } from 'zod';
import { SCENARIO_PRESETS } from '../../data/presets';
import {
  generateSecureId,
  RULES_VERSION,
  parseScenarioStrict,
  sanitizeText,
  ScenarioSchema,
  type FestEvent,
  type Scenario,
  type Slot,
  type Venue,
} from '../../engine';

export interface SavedPlan {
  id: string;
  scenario: Scenario;
  updatedAt: string;
}

export interface CreatePlanInput {
  name: string;
  totalAttendees: number;
  budget: number;
  days: number;
  slotsPerDay: number;
  volunteerCostPerSlot: number;
  fixedOverhead: number;
  venueCount: number;
  volunteerCount: number;
  includeStarterEvents: boolean;
}

const PLANS_KEY_PREFIX = 'crisis-manager-plans-v1:';
const SLOT_MINUTES = 90;
const DAY_START_MINUTES = 9 * 60;
const VENUE_CAP_LADDER: readonly number[] = [120, 180, 260, 400, 600, 900, 1200];

export const SavedPlanSchema: z.ZodType<SavedPlan> = z.object({
  id: z.string().trim().min(1).max(64),
  scenario: ScenarioSchema,
  updatedAt: z.string().min(1).max(64),
});

const SavedPlanListSchema = z.array(SavedPlanSchema);
const RecoverablePlanEntrySchema = z.object({
  id: z.string().trim().min(1).max(64),
  scenario: z.object({
    name: z.string(),
    budget: z.number(),
    slots: z.array(z.unknown()),
    venues: z.array(z.unknown()),
    events: z.array(z.unknown()),
    volunteers: z.array(z.unknown()),
    operatingCosts: z.record(z.string(), z.unknown()),
    updates: z.array(z.unknown()),
  }).passthrough(),
  updatedAt: z.string().min(1).max(64).optional(),
});

function storageKeyFor(userId: string): string {
  return `${PLANS_KEY_PREFIX}${userId}`;
}

function formatClock(totalMinutes: number): string {
  const capped = Math.min(23 * 60 + 59, Math.max(0, totalMinutes));
  const hh = String(Math.floor(capped / 60)).padStart(2, '0');
  const mm = String(capped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function buildStarterPlans(): SavedPlan[] {
  const now = new Date().toISOString();
  const displayNames = new Map<string, string>([
    ['default', 'College Tech Fest 2026'],
    ['demo', 'Official Demo Case'],
    ['cascade', 'Cascade Recovery'],
  ]);
  return SCENARIO_PRESETS.map((preset) => ({
    id: `preset-${preset.id}`,
    scenario: structuredClone({
      ...preset.scenario,
      name: displayNames.get(preset.id) ?? preset.scenario.name,
    }),
    updatedAt: now,
  }));
}

function originalKey(userId: string, id: string): string {
  return `crisis-manager-original:${userId}:${id}`;
}

export function originalPlan(userId: string, id: string): string | null {
  try {
    const archived = window.localStorage.getItem(originalKey(userId, id));
    if (archived) return archived;
    const plans: unknown = JSON.parse(window.localStorage.getItem(storageKeyFor(userId)) ?? '[]');
    const prior = Array.isArray(plans) && plans.find(p => p?.id === id && p.rulesVersion !== RULES_VERSION);
    return prior ? JSON.stringify(prior) : null;
  } catch { return null; }
}

export function saveUserPlans(userId: string, plans: readonly SavedPlan[]): void {
  if (typeof window === 'undefined') return;
  try {
    const key = storageKeyFor(userId);
    const stored = window.localStorage.getItem(key);
    if (stored) {
      const previous: unknown = JSON.parse(stored);
      if (Array.isArray(previous)) {
        const kept = new Set(plans.map(p => p.id));
        for (const prior of previous) {
          if (!prior || typeof prior.id !== 'string') continue;
          const archive = originalKey(userId, prior.id);
          if (!kept.has(prior.id)) continue;
          if (prior.rulesVersion !== RULES_VERSION && !window.localStorage.getItem(archive)) {
            window.localStorage.setItem(archive, JSON.stringify(prior));
          }
        }
      }
    }
    window.localStorage.setItem(key, JSON.stringify(plans.map(p => ({ ...p, rulesVersion: RULES_VERSION }))));
  } catch {
    // Restricted storage prevents persistence; in-memory state remains active.
  }
}

export function readStoredUserPlansRaw(userId: string): SavedPlan[] | null {
  if (typeof window === 'undefined') return null;
  const raw = window.localStorage.getItem(storageKeyFor(userId));
  if (raw === null) return null;
  try {
    const parsedJson = JSON.parse(raw) as unknown;
    const whole = SavedPlanListSchema.safeParse(parsedJson);
    if (whole.success) return whole.data;
    if (!Array.isArray(parsedJson)) return [];
    const valid: SavedPlan[] = [];
    for (const item of parsedJson) {
      const checked = SavedPlanSchema.safeParse(item);
      if (checked.success) {
        valid.push(checked.data);
        continue;
      }
      const recoverable = RecoverablePlanEntrySchema.safeParse(item);
      if (recoverable.success) {
        savePlanDraft(userId, {
          planId: recoverable.data.id,
          scenario: recoverable.data.scenario as unknown as Scenario,
          issues: checked.error.issues.map((iss) => `${iss.path.join('.') || 'scenario'}: ${iss.message}`),
          updatedAt: recoverable.data.updatedAt ?? new Date().toISOString(),
        });
      }
    }
    return valid;
  } catch {
    return [];
  }
}

export function loadUserPlans(userId: string): SavedPlan[] {
  if (typeof window === 'undefined') return buildStarterPlans();
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(storageKeyFor(userId));
  } catch {
    return buildStarterPlans();
  }
  if (raw === null) {
    const seeded = buildStarterPlans();
    saveUserPlans(userId, seeded);
    return seeded;
  }
  const validPlans = readStoredUserPlansRaw(userId) ?? [];
  if (validPlans.length > 0) return validPlans;
  // Never overwrite the raw localStorage key when every stored item failed validation.
  return buildStarterPlans();
}

export function createPlanFromWizard(input: CreatePlanInput): SavedPlan {
  const name = sanitizeText(input.name, 160) || 'Custom Festival Plan';
  const totalAttendees = clamp(input.totalAttendees, 0, 1_000_000);
  const budget = clamp(input.budget, 0, 1_000_000_000);
  const days = clamp(input.days, 1, 7);
  const slotsPerDay = clamp(input.slotsPerDay, 1, 8);
  const volunteerCostPerSlot = clamp(input.volunteerCostPerSlot, 0, 100_000);
  const fixedOverhead = clamp(input.fixedOverhead, 0, budget);
  const venueCount = clamp(input.venueCount, 1, 20);
  const volunteerCount = clamp(input.volunteerCount, 1, 100);

  const slots: Slot[] = [];
  for (let d = 1; d <= days; d++) {
    for (let s = 1; s <= slotsPerDay; s++) {
      const startMin = DAY_START_MINUTES + (s - 1) * SLOT_MINUTES;
      slots.push({
        id: `D${d}S${s}`,
        index: slots.length,
        day: d,
        start: formatClock(startMin),
        end: formatClock(startMin + SLOT_MINUTES),
        label: `Day ${d} Slot ${s}`,
      });
    }
  }

  const availablePool = Math.max(0, budget - fixedOverhead);
  const venueCostBase = Math.min(4_000, Math.floor(availablePool / 20));
  const venues: Venue[] = Array.from({ length: venueCount }, (_, idx) => {
    const cap = VENUE_CAP_LADDER.at(idx % VENUE_CAP_LADDER.length) ?? 250;
    const costScale = Math.round((cap / 200) * venueCostBase);
    return {
      id: `V${String(idx + 1).padStart(2, '0')}`,
      name: `Venue ${idx + 1} (${cap} seats)`,
      capacity: cap,
      costPerSlot: Math.max(0, costScale),
      closedSlotIds: [],
    };
  });

  const allSlotIds = slots.map((s) => s.id);
  const volunteers = Array.from({ length: volunteerCount }, (_, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    return { id: `VOL${num}`, name: `Volunteer ${num}`, availableSlotIds: [...allSlotIds] };
  });

  const largestVenue = venues.reduce((best, v) => (v.capacity > best.capacity ? v : best), venues.at(0)!);
  const midVenue = venues.at(Math.min(1, venues.length - 1)) ?? largestVenue;
  const smallVenue = venues.at(0) ?? largestVenue;
  const eventBudgetShare = (count: number) =>
    Math.max(0, Math.floor((availablePool - count * (largestVenue.costPerSlot + volunteerCostPerSlot * 2)) / (count * 2)));

  const events: FestEvent[] = input.includeStarterEvents
    ? [
        {
          id: 'E01',
          name: 'Opening Keynote',
          category: 'keynote',
          priority: 10,
          expectedAttendance: Math.min(largestVenue.capacity, Math.max(10, Math.round(totalAttendees * 0.1))),
          durationSlots: 1,
          minVolunteers: Math.min(4, volunteerCount),
          baseCost: eventBudgetShare(3),
          scheduledSlotId: slots.at(0)?.id,
          scheduledVenueId: largestVenue.id,
        },
        {
          id: 'E02',
          name: 'Hands-on Workshop',
          category: 'workshop',
          priority: 8,
          expectedAttendance: Math.min(midVenue.capacity, Math.max(10, Math.round(midVenue.capacity * 0.8))),
          durationSlots: 1,
          minVolunteers: Math.min(3, volunteerCount),
          baseCost: eventBudgetShare(3),
          scheduledSlotId: slots.at(Math.min(1, slots.length - 1))?.id,
          scheduledVenueId: midVenue.id,
        },
        {
          id: 'E03',
          name: 'Main Showcase',
          category: 'cultural',
          priority: 7,
          expectedAttendance: Math.min(smallVenue.capacity, Math.max(10, Math.round(smallVenue.capacity * 0.75))),
          durationSlots: 1,
          minVolunteers: Math.min(2, volunteerCount),
          baseCost: eventBudgetShare(3),
          scheduledSlotId: slots.at(Math.min(2, slots.length - 1))?.id,
          scheduledVenueId: smallVenue.id,
        },
      ]
    : [
        {
          id: 'E01',
          name: 'First Event',
          category: 'other',
          priority: 5,
          expectedAttendance: Math.min(smallVenue.capacity, 50),
          durationSlots: 1,
          minVolunteers: Math.min(1, volunteerCount),
          baseCost: Math.min(5_000, eventBudgetShare(1)),
          scheduledSlotId: slots.at(0)?.id,
          scheduledVenueId: smallVenue.id,
        },
      ];

  const scenario = parseScenarioStrict({
    name,
    currency: 'INR',
    totalAttendees,
    budget,
    slots,
    venues,
    events,
    volunteers,
    operatingCosts: { volunteerCostPerSlot, fixedOverhead },
    updates: [],
  });
  return { id: generateSecureId('PLAN'), scenario, updatedAt: new Date().toISOString() };
}

export function duplicatePlan(
  plans: readonly SavedPlan[],
  planId: string,
): { plans: SavedPlan[]; created: SavedPlan } | null {
  const source = plans.find((p) => p.id === planId);
  if (!source) return null;
  const clonedScenario = structuredClone(source.scenario);
  clonedScenario.name = sanitizeText(`${source.scenario.name} (Copy)`, 160);
  const created: SavedPlan = {
    id: generateSecureId('PLAN'),
    scenario: clonedScenario,
    updatedAt: new Date().toISOString(),
  };
  return { plans: [...plans, created], created };
}

export function deletePlan(plans: readonly SavedPlan[], planId: string): SavedPlan[] {
  if (plans.length <= 1) return [...plans];
  return plans.filter((p) => p.id !== planId);
}
