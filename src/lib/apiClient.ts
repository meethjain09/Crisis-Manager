import { z } from 'zod';
import { sanitizeText, UpdateSchema, type Scenario, type Snapshot, type Update } from '../engine';

export type AiProviderUsed = 'gemini' | 'nvidia-nim' | 'local-fallback';

const ProviderSchema = z.enum(['gemini', 'nvidia-nim', 'local-fallback']);

const ParseResponseSchema = z.object({
  ok: z.literal(true),
  provider: ProviderSchema,
  cached: z.boolean(),
  updates: z.array(UpdateSchema),
});

const BriefingResponseSchema = z.object({
  ok: z.literal(true),
  provider: ProviderSchema,
  cached: z.boolean(),
  summary: z.string().min(1),
});

export function formatProviderLabel(provider: AiProviderUsed): string {
  switch (provider) {
    case 'gemini':
      return 'Gemini';
    case 'nvidia-nim':
      return 'NVIDIA NIM';
    case 'local-fallback':
      return 'Offline Parser';
  }
}

export async function requestParsedDisruptions(
  text: string,
  scenario: Scenario,
): Promise<{
  ok: boolean;
  provider: AiProviderUsed;
  cached: boolean;
  updates: Update[];
  error?: string;
}> {
  const speakers = Array.from(
    new Set(
      scenario.events
        .map((e) => e.speakerId)
        .filter((s): s is string => typeof s === 'string' && s.length > 0),
    ),
  );
  const context = {
    slotIds: scenario.slots.map((s) => s.id),
    venueIds: scenario.venues.map((v) => v.id),
    venueNames: scenario.venues.map((v) => ({ id: v.id, name: v.name })),
    eventIds: scenario.events.map((e) => e.id),
    speakerIds: speakers,
    volunteerIds: scenario.volunteers.map((v) => v.id),
  };

  try {
    const res = await fetch('/api/ai/parse-disruption', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: sanitizeText(text, 400), context }),
    });
    if (!res.ok) {
      return { ok: false, provider: 'local-fallback', cached: false, updates: [], error: `Server returned HTTP ${res.status}` };
    }
    const raw = (await res.json()) as unknown;
    const parsed = ParseResponseSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, provider: 'local-fallback', cached: false, updates: [], error: 'Unexpected parser response shape' };
    }
    return {
      ok: true,
      provider: parsed.data.provider,
      cached: parsed.data.cached,
      updates: parsed.data.updates,
    };
  } catch (err) {
    return {
      ok: false,
      provider: 'local-fallback',
      cached: false,
      updates: [],
      error: err instanceof Error ? err.message : 'Unable to reach /api/ai/parse-disruption',
    };
  }
}

export async function requestCrisisBriefing(
  snapshot: Snapshot,
): Promise<{ provider: AiProviderUsed; cached: boolean; summary: string }> {
  const payload = {
    step: snapshot.step,
    updateSummary: sanitizeText(snapshot.updateSummary, 360) || 'Step 0',
    budgetBefore: snapshot.impact.budgetBefore,
    budgetAfter: snapshot.budget,
    totalSpend: snapshot.totalSpend,
    remainingFunds: snapshot.remainingFunds,
    eventsMoved: snapshot.impact.eventsMoved,
    eventsCancelledNow: snapshot.impact.eventsCancelledNow,
    eventsReinstated: snapshot.impact.eventsReinstated,
    scoreTotal: snapshot.score.total,
    valid: snapshot.validation.valid,
  };

  const localFallback = (): string => {
    const validity = payload.valid ? 'all hard constraints pass' : 'violations remain';
    return `Step ${payload.step} (${payload.updateSummary}) spends INR ${payload.totalSpend.toLocaleString('en-IN')} of INR ${payload.budgetAfter.toLocaleString('en-IN')} (INR ${payload.remainingFunds.toLocaleString('en-IN')} left); ${payload.eventsMoved} moved, ${payload.eventsCancelledNow} cancelled, ${validity} at ${payload.scoreTotal}/100.`;
  };

  try {
    const res = await fetch('/api/ai/briefing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      return { provider: 'local-fallback', cached: false, summary: localFallback() };
    }
    const raw = (await res.json()) as unknown;
    const parsed = BriefingResponseSchema.safeParse(raw);
    if (!parsed.success) {
      return { provider: 'local-fallback', cached: false, summary: localFallback() };
    }
    return {
      provider: parsed.data.provider,
      cached: parsed.data.cached,
      summary: sanitizeText(parsed.data.summary, 360),
    };
  } catch {
    return { provider: 'local-fallback', cached: false, summary: localFallback() };
  }
}
