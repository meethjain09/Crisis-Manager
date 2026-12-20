import { z } from 'zod';
import type { Scenario } from '../../engine';

export interface PlanDraft {
  planId: string;
  scenario: Scenario;
  issues: string[];
  updatedAt: string;
}

const DRAFTS_KEY_PREFIX = 'crisis-manager-drafts-v1:';

const BasicScenarioShapeSchema = z.object({
  name: z.string(),
  budget: z.number(),
  slots: z.array(z.unknown()),
  venues: z.array(z.unknown()),
  events: z.array(z.unknown()),
  volunteers: z.array(z.unknown()),
  operatingCosts: z.record(z.string(), z.unknown()),
  updates: z.array(z.unknown()),
}).passthrough();

const PlanDraftSchema = z.object({
  planId: z.string().trim().min(1).max(64),
  scenario: BasicScenarioShapeSchema,
  issues: z.array(z.string()),
  updatedAt: z.string().min(1).max(64),
});

const DraftListSchema = z.array(z.unknown());

function draftsKeyFor(userId: string): string {
  return `${DRAFTS_KEY_PREFIX}${userId}`;
}

function writeDraftMap(userId: string, drafts: ReadonlyMap<string, PlanDraft>): void {
  if (typeof window === 'undefined') return;
  try {
    if (drafts.size === 0) {
      window.localStorage.removeItem(draftsKeyFor(userId));
    } else {
      window.localStorage.setItem(draftsKeyFor(userId), JSON.stringify(Array.from(drafts.values())));
    }
  } catch {
    // Restricted storage prevents draft persistence; in-memory state stays active.
  }
}

export function loadPlanDrafts(userId: string): Map<string, PlanDraft> {
  const map = new Map<string, PlanDraft>();
  if (typeof window === 'undefined') return map;
  try {
    const raw = window.localStorage.getItem(draftsKeyFor(userId));
    if (!raw) return map;
    const outer = DraftListSchema.safeParse(JSON.parse(raw) as unknown);
    if (!outer.success) return map;
    for (const item of outer.data) {
      const parsed = PlanDraftSchema.safeParse(item);
      if (parsed.success) {
        map.set(parsed.data.planId, {
          planId: parsed.data.planId,
          scenario: parsed.data.scenario as unknown as Scenario,
          issues: parsed.data.issues,
          updatedAt: parsed.data.updatedAt,
        });
      }
    }
  } catch {
    // Ignore unreadable drafts blob without touching saved plans.
  }
  return map;
}

export function savePlanDraft(userId: string, draft: PlanDraft): void {
  const map = loadPlanDrafts(userId);
  map.set(draft.planId, draft);
  writeDraftMap(userId, map);
}

export function clearPlanDraft(userId: string, planId: string): void {
  const map = loadPlanDrafts(userId);
  if (!map.delete(planId)) return;
  writeDraftMap(userId, map);
}
