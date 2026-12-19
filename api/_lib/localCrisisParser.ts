import { z } from 'zod';
import { MAX_BRIEFING_SUMMARY_LENGTH } from '../../src/engine/defaults.js';
import {
  CrisisContextSchema,
  parseDisruptionLocally,
  parseDisruptionWithDiagnostics,
  sanitizeUpdateStrings,
  type CrisisContext,
  type ParseDiagnosticsResult,
} from '../../src/engine/localCrisisParser.js';
import { sanitizeText } from '../../src/engine/sanitize.js';

export {
  CrisisContextSchema,
  parseDisruptionLocally,
  parseDisruptionWithDiagnostics,
  sanitizeUpdateStrings,
  type CrisisContext,
  type ParseDiagnosticsResult,
};

export const BriefingInputSchema = z.object({
  step: z.number().int().min(0),
  updateSummary: z.string().min(1).max(MAX_BRIEFING_SUMMARY_LENGTH),
  budgetBefore: z.number().int().min(0),
  budgetAfter: z.number().int().min(0),
  totalSpend: z.number().int().min(0),
  remainingFunds: z.number().int(),
  activeEvents: z.number().int().min(0),
  completedEvents: z.number().int().min(0).optional(),
  inProgressEvents: z.number().int().min(0).optional(),
  scheduledEvents: z.number().int().min(0).optional(),
  cancelledEvents: z.number().int().min(0),
  eventsMoved: z.number().int().min(0),
  eventsCancelledNow: z.number().int().min(0),
  eventsReinstated: z.number().int().min(0),
  valid: z.boolean(),
});

export type BriefingInput = z.infer<typeof BriefingInputSchema>;

export function buildLocalBriefing(input: BriefingInput): string {
  const spendText = `INR ${input.totalSpend.toLocaleString('en-IN')}`;
  const remText = `INR ${input.remainingFunds.toLocaleString('en-IN')}`;
  const budgetText = `INR ${input.budgetAfter.toLocaleString('en-IN')}`;
  const validity = input.valid ? 'all hard constraints pass' : 'constraint violations remain';
  const countText =
    input.completedEvents !== undefined && input.scheduledEvents !== undefined
      ? `${input.completedEvents} completed / ${(input.inProgressEvents ?? 0) > 0 ? `${input.inProgressEvents} running / ` : ''}${input.scheduledEvents} scheduled / ${input.cancelledEvents} cancelled event(s)`
      : `running ${input.activeEvents} active / ${input.cancelledEvents} cancelled event(s)`;
  const summary =
    `Step ${input.step} (${input.updateSummary}) keeps spend at ${spendText} against a ${budgetText} budget (${remText} remaining), ` +
    `${countText} (${input.eventsMoved} moved, ${input.eventsCancelledNow} newly cancelled, ${input.eventsReinstated} reinstated); ${validity}.`;
  return sanitizeText(summary, MAX_BRIEFING_SUMMARY_LENGTH);
}
