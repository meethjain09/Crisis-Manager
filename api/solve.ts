import type { IncomingMessage, ServerResponse } from 'node:http';
import { normalizeScenarioInput } from '../src/engine/normalize.js';
import { solveScenario } from '../src/engine/updates.js';
import { parseServerEnv, type ServerEnv } from './_lib/env.js';
import { sendJson } from './_lib/errors.js';
import { SlidingWindowRateLimiter } from './_lib/rateLimit.js';
import { readJsonObjectBody, runApiPipeline } from './_lib/security.js';

export interface SolveHandlerDeps {
  env?: ServerEnv;
  limiter?: SlidingWindowRateLimiter;
}

const EXAMPLE_PAYLOAD = {
  scenario: {
    name: 'Mini Festival Example',
    currency: 'INR',
    budget: 100000,
    slots: [{ id: 'S1', index: 0, day: 1, start: '09:00', end: '11:00' }],
    venues: [{ id: 'V1', name: 'Main Hall', capacity: 220, costPerSlot: 8000, closedSlotIds: [] }],
    events: [
      {
        id: 'E1',
        name: 'AI Workshop',
        category: 'workshop',
        priority: 9,
        expectedAttendance: 200,
        durationSlots: 1,
        minVolunteers: 2,
        baseCost: 15000,
        scheduledSlotId: 'S1',
        scheduledVenueId: 'V1',
      },
    ],
    volunteers: [
      { id: 'VOL1', name: 'Asha', availableSlotIds: ['S1'] },
      { id: 'VOL2', name: 'Rohan', availableSlotIds: ['S1'] },
    ],
    operatingCosts: { volunteerCostPerSlot: 250, fixedOverhead: 5000 },
    updates: [],
  },
};

export function createSolveHandler(deps: SolveHandlerDeps = {}) {
  let defaultLimiter: SlidingWindowRateLimiter | undefined;

  return async function solveHandler(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const resolvedEnv = deps.env;
    const limiter =
      deps.limiter ??
      (() => {
        if (!defaultLimiter) {
          const env = resolvedEnv ?? parseServerEnv();
          defaultLimiter = new SlidingWindowRateLimiter(
            env.solveRateLimitMax ?? env.rateLimitMax,
            env.rateLimitWindowMs,
            env.rateLimitMaxEntries,
          );
        }
        return defaultLimiter;
      })();

    await runApiPipeline(
      req,
      res,
      { allowedMethods: ['GET', 'POST'], env: resolvedEnv, limiter },
      async ({ requestId }) => {
const SUPPORTED_UPDATE_TYPES = {
  SPEAKER_CANCEL: '{ id, atSlotId, type: "SPEAKER_CANCEL", speakerId?: string, eventId?: string, slotIds?: string[] }',
  VENUE_CLOSE: '{ id, atSlotId, type: "VENUE_CLOSE", venueIds: string[], slotIds?: string[] }',
  SPONSOR_WITHDRAW: '{ id, atSlotId, type: "SPONSOR_WITHDRAW", amount?: number, percent?: number, sponsorName?: string }',
  BUDGET_CHANGE: '{ id, atSlotId, type: "BUDGET_CHANGE", newBudget?: number, delta?: number, percentDelta?: number }',
  VOLUNTEER_UNAVAILABLE: '{ id, atSlotId, type: "VOLUNTEER_UNAVAILABLE", volunteerIds: string[], slotIds?: string[] }',
  ATTENDANCE_CHANGE: '{ id, atSlotId, type: "ATTENDANCE_CHANGE", eventId: string, expectedAttendance: number }',
  COST_CHANGE: '{ id, atSlotId, type: "COST_CHANGE", eventId?: string, baseCost?: number, venueId?: string, costPerSlot?: number, volunteerCostPerSlot?: number, fixedOverhead?: number }',
  VENUE_ADD: '{ id, atSlotId, type: "VENUE_ADD", venue: Venue }',
  EVENT_ADD: '{ id, atSlotId, type: "EVENT_ADD", event: FestEvent }',
  EVENT_CANCEL: '{ id, atSlotId, type: "EVENT_CANCEL", eventId: string }',
  RESTART_APPROVE: '{ id, atSlotId, type: "RESTART_APPROVE", proposal: RestartProposal }',
};

const CSV_FORMATS = {
  formatA_multiRecord: [
    'record_type,id,col3,col4,col5,col6,col7,col8,col9,col10,col11,speakerId',
    'META,<name>,<budget>,<totalAttendees>,<volunteerCostPerSlot>,<fixedOverhead>',
    'SLOT,<id>,<day>,<start>,<end>,<label>',
    'VENUE,<id>,<name>,<capacity>,<costPerSlot>,<closedSlotIds_pipe_separated>',
    'VOLUNTEER,<id>,<name>,<availableSlotIds_pipe_separated>,<maxSlots>,<skills_pipe_separated>',
    'EVENT,<id>,<name>,<category>,<priority>,<expectedAttendance>,<durationSlots>,<minVolunteers>,<baseCost>,<scheduledSlotId>,<scheduledVenueId>,<speakerId>',
    'UPDATE,<id>,<type>,<atSlotId>,<target_or_amount_or_percent>,<description>',
  ],
  formatB_flatTimetable: [
    'event_id,event_name,slot_id,venue_id,venue_capacity,expected_attendance,min_volunteers,base_cost[,priority,duration_slots,venue_cost_per_slot,speaker_id,day,start_time,end_time]',
  ],
};

        const method = (req.method ?? 'GET').toUpperCase();
        if (method === 'GET') {
          sendJson(res, 200, {
            ok: true,
            endpoint: '/api/solve',
            methods: ['GET', 'POST'],
            accepts:
              'Canonical Scenario JSON, aliased JSON (wrapped in { scenario } or root object), or CSV ({ csv: "<CSV string>" })',
            examplePayload: EXAMPLE_PAYLOAD,
            supportedUpdateTypes: SUPPORTED_UPDATE_TYPES,
            csvFormats: CSV_FORMATS,
            csvExamplePayload: { csv: CSV_FORMATS.formatA_multiRecord.join('\n') },
            requestId,
          });
          return;
        }

        const body = await readJsonObjectBody(req);
        const rawCsv = Object.hasOwn(body, 'csv') ? Reflect.get(body, 'csv') : undefined;
        const wrappedScenario = Object.hasOwn(body, 'scenario')
          ? Reflect.get(body, 'scenario')
          : undefined;
        const rawPayload =
          typeof rawCsv === 'string'
            ? rawCsv
            : wrappedScenario !== undefined
              ? wrappedScenario
              : body;
        const { scenario, warnings } = normalizeScenarioInput(rawPayload);
        const result = solveScenario(scenario);
        const steps = result.snapshots.filter((snapshot) => !snapshot.validation.valid).map((snapshot) => ({
          step: snapshot.step,
          updateId: snapshot.updateId,
          summary: snapshot.updateSummary,
          outcome: snapshot.search?.outcome ?? 'unresolved',
          violations: snapshot.validation.violations,
        }));

        sendJson(res, 200, {
          ok: true,
          requestId,
          warnings,
          feasibility: { valid: result.snapshots.every((snapshot) => snapshot.validation.valid), steps },
          result,
        });
      },
    );
  };
}

export default createSolveHandler();
