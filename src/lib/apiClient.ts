import { z } from 'zod';
import {
  MAX_BRIEFING_SUMMARY_LENGTH,
  MAX_PARSE_TEXT_LENGTH,
  parseDisruptionWithDiagnostics,
  sanitizeText,
  DisruptionSchema,
  type Scenario,
  type Snapshot,
  type Update,
} from '../engine';

export type AiProviderUsed = 'gemini' | 'nvidia-nim' | 'local-fallback';

const ProviderSchema = z.enum(['gemini', 'nvidia-nim', 'local-fallback']);

const ParseResponseSchema = z.object({
  ok: z.literal(true),
  provider: ProviderSchema,
  cached: z.boolean(),
  updates: z.array(DisruptionSchema),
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
      return 'Gemini (Cloud AI)';
    case 'nvidia-nim':
      return 'NVIDIA NIM (Cloud AI)';
    case 'local-fallback':
      return 'Local Rule Parser (Offline)';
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
  ambiguities?: string[];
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
  const cleanText = sanitizeText(text, MAX_PARSE_TEXT_LENGTH);
  const diag = parseDisruptionWithDiagnostics(cleanText, context);

  const localResult = () =>
    diag.ambiguities.length > 0
      ? {
          ok: false,
          provider: 'local-fallback' as const,
          cached: false,
          updates: [] as Update[],
          ambiguities: diag.ambiguities,
          error: diag.ambiguities.join(' '),
        }
      : {
          ok: true,
          provider: 'local-fallback' as const,
          cached: false,
          updates: diag.updates,
          ambiguities: [] as string[],
        };

  try {
    const res = await fetch('/api/ai/parse-disruption', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: cleanText, context }),
    });
    if (!res.ok) return localResult();
    const raw = (await res.json()) as unknown;
    const parsed = ParseResponseSchema.safeParse(raw);
    if (!parsed.success) return localResult();
    if (parsed.data.provider === 'local-fallback' && diag.ambiguities.length > 0) {
      return localResult();
    }
    return {
      ok: true,
      provider: parsed.data.provider,
      cached: parsed.data.cached,
      updates: parsed.data.updates,
      ambiguities: [],
    };
  } catch {
    return localResult();
  }
}

export async function requestCrisisBriefing(
  snapshot: Snapshot,
): Promise<{ provider: AiProviderUsed; cached: boolean; summary: string }> {
  const completedEvents = snapshot.assignments.filter((a) => a.status === 'completed').length;
  const inProgressEvents = snapshot.assignments.filter((a) => a.status === 'in_progress').length;
  const scheduledEvents = snapshot.assignments.filter((a) => a.status === 'scheduled').length;
  const cancelledEvents = snapshot.assignments.filter((a) => a.status === 'cancelled').length;
  const activeEvents = snapshot.assignments.length - cancelledEvents;
  const payload = {
    step: snapshot.step,
    updateSummary: sanitizeText(snapshot.updateSummary, MAX_BRIEFING_SUMMARY_LENGTH) || 'Step 0',
    budgetBefore: snapshot.impact.budgetBefore,
    budgetAfter: snapshot.budget,
    totalSpend: snapshot.totalSpend,
    remainingFunds: snapshot.remainingFunds,
    activeEvents,
    completedEvents,
    inProgressEvents,
    scheduledEvents,
    cancelledEvents,
    eventsMoved: snapshot.impact.eventsMoved,
    eventsCancelledNow: snapshot.impact.eventsCancelledNow,
    eventsReinstated: snapshot.impact.eventsReinstated,
    valid: snapshot.validation.valid,
  };

  const localFallback = (): string => {
    const validity = payload.valid ? 'all hard constraints pass' : 'violations remain';
    const runningText = payload.inProgressEvents > 0 ? `${payload.inProgressEvents} running / ` : '';
    return sanitizeText(
      `Step ${payload.step} (${payload.updateSummary}) spends INR ${payload.totalSpend.toLocaleString('en-IN')} of INR ${payload.budgetAfter.toLocaleString('en-IN')} (INR ${payload.remainingFunds.toLocaleString('en-IN')} left), ${payload.completedEvents} completed / ${runningText}${payload.scheduledEvents} scheduled / ${payload.cancelledEvents} cancelled, ${payload.eventsMoved} moved, ${payload.eventsCancelledNow} newly cancelled; ${validity}.`,
      MAX_BRIEFING_SUMMARY_LENGTH,
    );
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
      summary: sanitizeText(parsed.data.summary, MAX_BRIEFING_SUMMARY_LENGTH),
    };
  } catch {
    return { provider: 'local-fallback', cached: false, summary: localFallback() };
  }
}
