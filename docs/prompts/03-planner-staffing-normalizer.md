# Prompt 03 — Linear Sanitizer, Scarcity-First Staffing, Step-0 Starting Planner & Lenient Judge Normalizer

## Role & Rules
You are the **Writer** (code executor). Follow `PROJECT_MEMORY.md` and `docs/prompts/README.md` strictly.
- **Security Lint Active (`eslint-plugin-security` + `no-console` on `src/**`):**
  - Never use dynamic bracket indexing `obj[key]` or `arr[i]` — use `Map`, `switch`, `arr.at(i)`, `arr.entries()`, `Reflect.get(obj, key)`, and `Reflect.set(obj, key, value)`.
  - Never use control-character regexes, nested regex quantifiers, `new RegExp(dynamic)`, `eval`, `console.log` inside `src/`, or `Math.random()`.
- **Zero placeholders** (`// ... rest of code` forbidden), **zero `any`**, every `.ts` file **under 300 lines**.
- Do **not** weaken or delete any existing tests or ESLint rules.
- Do **not** implement sequential update processing (`repair.ts` / `updates.ts`) yet (that belongs to P04).

## Read First
- `PROJECT_MEMORY.md`
- `docs/prompts/README.md`
- `eslint.config.js`
- `src/engine/types.ts`
- `src/engine/schema.ts`
- `src/engine/slots.ts`
- `src/engine/cost.ts`
- `src/engine/worldState.ts`
- `src/engine/validator.ts`
- `src/engine/scorer.ts`

---

## Task 1 — Boundary Sanitizer, Safe CSV Escaper & CSPRNG ID (`src/engine/sanitize.ts`, < 180 lines)

1. **Typed Input Error (`ScenarioInputError`):**
   ```ts
   export type ScenarioInputErrorCode =
     | 'EMPTY_INPUT'
     | 'PAYLOAD_TOO_LARGE'
     | 'DISGUISED_MARKUP'
     | 'PARSE_ERROR'
     | 'SCHEMA_INVALID';

   export class ScenarioInputError extends Error {
     public readonly code: ScenarioInputErrorCode;
     constructor(code: ScenarioInputErrorCode, message: string) {
       super(message);
       this.name = 'ScenarioInputError';
       this.code = code;
     }
   }
   ```

2. **`stripControlChars(input: string): string`**
   - Use a linear `for (let i = 0; i < input.length; i++)` with `input.charCodeAt(i)` (NO control-char regexes!).
   - Omit codes `<= 0x08`, `0x0B`, `0x0C`, `0x0E..0x1F`, and `0x7F` (keep `\t` `0x09`, `\n` `0x0A`, `\r` `0x0D` so multi-line JSON/CSV text works before whitespace normalization).

3. **`sanitizeText(input: string, maxLength = 240): string`**
   - Slice raw input to `maxLength + 128` BEFORE processing to block padding DoS.
   - Run `stripControlChars`.
   - Decode common bypass HTML entities linearly or via safe fixed replacements (`&lt;` -> `<`, `&gt;` -> `>`, `&quot;` -> `"`, `&#39;` -> `'`, `&colon;` -> `:`, `&tab;` -> ` `, `&newline;` -> ` `, plus hex/decimal char refs `&#x3c;` / `&#60;` bounded to valid printable ASCII `0x20..0x7E`).
   - Linearly strip `<script` ... `</script>` blocks using case-insensitive `indexOf` scanning, then strip any remaining `<...>` HTML/SVG tags using linear `<` to `>` scanning (never nested regexes!).
   - Strip dangerous URI schemes and inline handlers case-insensitively (`javascript:`, `vbscript:`, `data:text/html`, `data:image/svg+xml`, and `on[a-z]{2,20}\s*=` event attributes).
   - Collapse runs of whitespace to a single `' '`, `.trim()`, and slice to `maxLength`.

4. **`escapeCsvCell(value: string | number | boolean | null | undefined): string`**
   - If `value === null || value === undefined`: return `''`.
   - If `typeof value === 'number'`: return `Number.isFinite(value) ? String(value) : ''` (allows negative integer deltas like `-118400` safely).
   - Convert to string `raw = stripControlChars(String(value))`.
   - **CSV Formula Injection Defense:** Check the first character `raw.charAt(0)`: if it is `'='`, `'+'`, `'-'`, `'@'`, `'\t'`, or `'\r'` (and `raw` is NOT a plain negative number matching `/^-\d+(\.\d+)?$/`), prefix `raw = "'" + raw`.
   - If `raw` contains `','`, `'"'`, `'\n'`, or `'\r'`, double internal `"` (`raw.split('"').join('""')`) and wrap in `"..."`. Return `raw`.

5. **`assertSafeUploadPayload(rawText: string, maxBytes = 1_048_576): void`**
   - Check `Buffer.byteLength(rawText, 'utf8')` (or `new TextEncoder().encode(rawText).byteLength` so it works identically in browser and Node without importing `node:buffer`!). Use `new TextEncoder().encode(rawText).byteLength`:
     - If `byteLength > maxBytes`: throw `new ScenarioInputError('PAYLOAD_TOO_LARGE', ...)`.
   - Check for NUL byte `rawText.indexOf('\u0000') !== -1`: if found, throw `DISGUISED_MARKUP`.
   - Strip UTF-8 BOM (`\uFEFF`) and leading whitespace; if empty, throw `EMPTY_INPUT`.
   - Take lowercase prefix (`trimmed.slice(0, 32).toLowerCase()`): if it starts with `'<!doctype'`, `'<html'`, `'<svg'`, `'<script'`, `'<?xml'`, or `'<body'`, throw `new ScenarioInputError('DISGUISED_MARKUP', 'Disguised HTML/SVG/XML upload rejected')`.

6. **`generateSecureId(prefix: string): string`**
   - Use `globalThis.crypto`: if `typeof globalThis.crypto?.randomUUID === 'function'`, take the first 12 hex chars of `globalThis.crypto.randomUUID().split('-').join('')`; else fill `new Uint8Array(6)` via `globalThis.crypto.getRandomValues` and hex-encode. Return `${prefix}_${hex}`. Never call `Math.random()`.

---

## Task 2 — Scarcity-First Deterministic Volunteer Allocator (`src/engine/staffing.ts`, < 180 lines)

Shared by both `planner.ts` (Step 0) and `repair.ts` (P04).

```ts
export interface VolunteerUsage {
  busyBySlot: Map<SlotId, Set<VolunteerId>>;
  assignedSlotCount: Map<VolunteerId, number>;
}
```

Export:
1. `createVolunteerUsage(existing?: readonly Pick<Assignment, 'status' | 'slotIds' | 'volunteerIds'>[]): VolunteerUsage`
   - Initializes `busyBySlot` and `assignedSlotCount` from all non-cancelled assignments in `existing ?? []`.
2. `commitVolunteers(usage: VolunteerUsage, slotIds: readonly SlotId[], volunteerIds: readonly VolunteerId[]): void`
3. `releaseVolunteers(usage: VolunteerUsage, slotIds: readonly SlotId[], volunteerIds: readonly VolunteerId[]): void`
4. `allocateVolunteersForEvent(world: WorldState, event: FestEvent, occupiedSlotIds: readonly SlotId[], usage: VolunteerUsage, preferredVolunteerIds?: readonly VolunteerId[]): VolunteerId[] | null`
   - Filter `eligible` volunteers from `world.volunteers.values()`:
     - For every `sId` in `occupiedSlotIds`: `vol.availableSlotIds.includes(sId)` AND `!usage.busyBySlot.get(sId)?.has(vol.id)`.
     - `vol.maxSlots === undefined || (usage.assignedSlotCount.get(vol.id) ?? 0) + occupiedSlotIds.length <= vol.maxSlots`.
   - Build `preferredSet = new Set(preferredVolunteerIds ?? [])`.
   - **Step A — Required Skills Coverage:**
     - `remainingSkills = new Set(event.requiredSkills ?? [])`, `picked: Volunteer[] = []`, `pickedIds = new Set<VolunteerId>()`.
     - While `remainingSkills.size > 0`:
       - Among unpicked `eligible` volunteers, choose the one covering the **maximum count** of `remainingSkills`.
       - Tie-breakers in exact order:
         1. `preferredSet.has(v.id)` (`true` before `false`)
         2. Scarcity: `v.availableSlotIds.length ASC`
         3. Current load: `(usage.assignedSlotCount.get(v.id) ?? 0) ASC`
         4. `v.id.localeCompare(other.id) ASC`
       - If best candidate covers `0` of `remainingSkills`, return `null`.
       - Add candidate to `picked` & `pickedIds`, delete their `skills ?? []` from `remainingSkills`.
   - **Step B — Minimum Headcount Fill:**
     - If `picked.length < event.minVolunteers`:
       - Filter remaining unpicked `eligible` volunteers; if fewer than `event.minVolunteers - picked.length`, return `null`.
       - Sort remaining by the exact 4 tie-breakers above (`preferredSet` -> `availableSlotIds.length ASC` -> `assignedSlotCount ASC` -> `id ASC`) and take `event.minVolunteers - picked.length`.
   - Return `picked.map((v) => v.id).sort((a, b) => a.localeCompare(b))`.

---

## Task 3 — Deterministic Step-0 Starting Planner (`src/engine/planner.ts`, < 290 lines)

Exports `buildInitialPlan(scenario: Scenario): { world: WorldState; snapshot: Snapshot }`:

Must produce a **100% feasible Step-0 `Snapshot`** (`snapshot.validation.valid === true` whenever `fixedOverhead <= budget`) — keeping valid baseline timetable placements untouched while automatically repairing unscheduled, conflicting, under-capacity, unstaffable, or over-budget baseline timetables!

### Exact 3-Pass Step-0 Algorithm:
1. `const world = createInitialWorldState(scenario);`
2. Track `venueBusy = new Map<string, EventId>()` (`${venueId}::${slotId}`), `speakerBusy = new Map<string, EventId>()` (`${speakerId}::${slotId}`), `volUsage = createVolunteerUsage()`, and `draftByEvent = new Map<EventId, { assignment: Assignment; reasonCode: ReasonCode; reason: string }>()`.
3. Helper `canPlaceAt(event: FestEvent, startSlotId: SlotId, venueId: VenueId)`:
   - Check `event.allowedSlotIds === undefined || event.allowedSlotIds.includes(startSlotId)`.
   - `slotIds = getOccupiedSlots(world.slots, startSlotId, event.durationSlots)`; if `null`, return `null`.
   - `venue = world.venues.get(venueId)`; if `!venue || venue.capacity < event.expectedAttendance`, return `null`.
   - Check no `sId` in `slotIds` is in `venue.closedSlotIds` or `venueBusy.has(`${venueId}::${sId}`)`.
   - If `event.speakerId !== undefined`: check `!world.cancelledSpeakers.has(event.speakerId)` and no `sId` in `slotIds` is in `world.speakerUnavailableSlots.get(event.speakerId)` or `speakerBusy.has(`${event.speakerId}::${sId}`)`.
   - `volunteerIds = allocateVolunteersForEvent(world, event, slotIds, volUsage)`; if `null`, return `null`.
   - `cost = computeActiveEventCost(event, venue, volunteerIds.length, world.operatingCosts)`.
   - Return `{ slotId: startSlotId, slotIds, venue, volunteerIds, cost }`.
4. **Pass 1 — Honor Feasible Baseline Timetable Placements:**
   - Filter events having BOTH `scheduledSlotId !== undefined` and `scheduledVenueId !== undefined`.
   - Order them by: `(e.initialStatus === 'completed' ? 0 : 1) ASC`, `e.priority DESC`, `e.expectedAttendance DESC`, `e.id.localeCompare ASC`.
   - For each event: call `canPlaceAt(event, event.scheduledSlotId!, event.scheduledVenueId!)`.
     - If non-null: commit `venueBusy`, `speakerBusy`, and `commitVolunteers`; set `isDone = world.explicitlyCompletedIds.has(event.id)`, `status = isDone ? 'completed' : 'scheduled'`, `disposition = isDone ? 'locked' : 'initial'`, `locked = isDone`; store in `draftByEvent` with `reasonCode: isDone ? 'EVENT_COMPLETED_LOCKED' : 'INITIAL_PLAN'` and specific reason naming slot, venue, capacity, staff count, and ₹ total cost.
5. **Pass 2 — Place Unscheduled or Baseline-Infeasible Events:**
   - Collect all events in `world.events.values()` not yet in `draftByEvent`, ordered by `e.priority DESC`, `e.expectedAttendance DESC`, `e.id.localeCompare ASC`.
   - For each event:
     - Enumerate all `(slot, venue)` across `world.slots` and `world.venues`; collect valid `canPlaceAt(event, slot.id, venue.id)` candidates.
     - Sort candidates by:
       1. `slot.id === event.scheduledSlotId ? 0 : 1` (keep baseline time slot if possible)
       2. `venue.capacity ASC` (tightest fitting room — preserves large halls for large events)
       3. `candidate.cost.total ASC` (most economical)
       4. `slot.index ASC`, then `venue.id.localeCompare ASC`.
     - Take `.at(0)`:
       - If found: commit resources; `hadBaseline = event.scheduledSlotId !== undefined || event.scheduledVenueId !== undefined`; store in `draftByEvent` with `reasonCode: hadBaseline ? 'TIMETABLE_INFEASIBLE' : 'INITIAL_PLAN'` and specific plain-English reason (if `hadBaseline`, name the infeasible baseline slot/room and the chosen feasible slot/room + ₹ cost).
       - If none found: store cancelled `Assignment` (`slotId: null, slotIds: [], venueId: null, volunteerIds: [], status: 'cancelled', disposition: 'initial', locked: false, cost: computeCancelledEventCost(event)`) with `reasonCode: hadBaseline ? 'TIMETABLE_INFEASIBLE' : 'NO_SLOT'` and specific reason explaining why no feasible placement existed.
6. **Pass 3 — Budget Enforcement (`computeTotalSpend > world.budget`):**
   - *Step 3a (Same-Slot Room Downsizing Before Any Cancellation):*
     - Loop while `currentTotalSpend > world.budget`:
       - Among all active **unlocked** entries in `draftByEvent`, search for an open same-slot venue `altVenue` (`altVenue.capacity >= event.expectedAttendance`, open and unbooked across `assignment.slotIds`, `altVenue.costPerSlot < currentVenue.costPerSlot`).
       - Pick the swap with maximum INR savings `(currentCost.total - newCost.total) DESC` (tie-break: `event.id.localeCompare ASC`).
       - If none found, break; otherwise release `currentVenue` in `venueBusy`, book `altVenue`, update `assignment.venueId`, `assignment.cost`, and update `reasonCode: 'ROOM_DOWNSIZED_FOR_BUDGET'` + specific reason (`Downsized room from V_OLD to V_NEW saving INR X`).
   - *Step 3b (Value-Per-Rupee Pruning):*
     - Loop while `currentTotalSpend > world.budget`:
       - Among active **unlocked** entries where `assignment.cost.total > computeCancelledEventCost(event).total`:
       - Compute net savings `savings = assignment.cost.total - computeCancelledEventCost(event).total`.
       - Pick the event with the **lowest** `event.priority / savings` (tie-break: `event.priority ASC`, `savings DESC`, `event.id.localeCompare DESC`).
       - If none found, break; otherwise release `venueBusy`, `speakerBusy`, and `releaseVolunteers`, convert assignment to `status: 'cancelled'` (`cost: computeCancelledEventCost(event)`), and set `reasonCode: 'OVER_BUDGET'` + specific reason naming priority, INR saved, and budget limit.
7. **Assemble Final Step-0 `Snapshot`:**
   - Map `world.eventOrder` to `assignments` and `changeLog` (`action`: `'locked'` if `locked`, `'cancelled'` if `cancelled`, else `'scheduled'`; `updateId: null`, `from: null`, `to: status === 'cancelled' ? null : { slotId, venueId, volunteerIds }`).
   - Compute `totalSpend`, `lockedSpend`, `remainingFunds`, `unassignedVolunteerIds`, `unassignedBySlot`, `impact`, `validation = validateSnapshot(world, snapshot, null)`, and `score = computeRubricScore(world, snapshot, null)`.

---

## Task 4 — Lenient Judge Input Normalizer (`src/engine/normalize.ts`, < 290 lines)

Exports:
- `parseInrAmount(raw: unknown): number | undefined`
  - Accepts finite numbers (`350000` -> `350000`) or strings: strips `₹`, `INR`, `Rs.`, commas `,`, underscores `_`, spaces; handles suffixes `lakh` / `lakhs` / `lac` / `l` (`* 100_000`), `crore` / `cr` (`* 10_000_000`), `k` / `thousand` (`* 1_000`), and returns `Math.round(n)` (or `undefined` if not parseable).
- `normalizeScenarioInput(rawInput: unknown): { scenario: Scenario; warnings: string[] }`
  - If `typeof rawInput === 'string'`:
    - Call `assertSafeUploadPayload(rawInput)`.
    - Parse JSON inside `try/catch` (rethrow `new ScenarioInputError('PARSE_ERROR', ...)` on syntax failure).
  - Require a non-null plain object (not array); else throw `new ScenarioInputError('SCHEMA_INVALID', 'Scenario root must be a JSON object')`.
  - Use a safe property reader `readProp(obj: Record<string, unknown>, ...keys: string[]): unknown` implemented via `Object.hasOwn(obj, key) ? Reflect.get(obj, key) : undefined` so `eslint-plugin-security` produces **0** `detect-object-injection` warnings!
  - Map common judge field aliases (pushing a clear note into `warnings` whenever a non-canonical alias or default is applied):
    - Root: `name` (default `'Imported Festival Scenario'`, sanitized via `sanitizeText`), `currency: 'INR'`, `totalAttendees` (`totalAttendees` | `attendees` | `festivalAttendees`), `budget` (`budget` | `availableBudget` | `remainingBudget` via `parseInrAmount`), `slots` (`slots` | `timetable` | `timeSlots`), `venues` (`venues` | `rooms` | `halls`), `events` (`events` | `schedule` | `sessions`), `volunteers` (`volunteers` | `staff` | `volunteerShifts`, default `[]`), `operatingCosts` (`operatingCosts` | `costs`, default `{ volunteerCostPerSlot: 0, fixedOverhead: 0 }`), `updates` (`updates` | `disruptions` | `changes`, default `[]`).
    - Slots: auto-populate contiguous `index: 0..N-1` if missing; default `day: 1`, `start: '09:00'`, `end: '10:00'`.
    - Venues: `capacity` (`capacity` | `seats` | `maxCapacity`), `costPerSlot` (`costPerSlot` | `cost` | `roomCost` via `parseInrAmount`, default `0`), `closedSlotIds` (`closedSlotIds` | `closedSlots`, default `[]`), `name` sanitized.
    - Events: `priority` (`priority` | `weight` | `importance`, default `5`; if `> 10 && <= 100`, scale `Math.max(1, Math.min(10, Math.round(p / 10)))` with warning), `expectedAttendance` (`expectedAttendance` | `attendance` | `attendees` | `size`), `durationSlots` (`durationSlots` | `duration`, default `1`), `minVolunteers` (`minVolunteers` | `minStaff` | `staff` | `volunteersRequired`, default `0`), `baseCost` (`baseCost` | `cost` | `operatingCost` via `parseInrAmount`, default `0`), `scheduledSlotId` (`scheduledSlotId` | `slotId` | `slot`), `scheduledVenueId` (`scheduledVenueId` | `venueId` | `roomId` | `room`), `category` normalized case-insensitively to valid `EventCategory` (fallback `'other'`), `name` sanitized.
    - Volunteers: `availableSlotIds` (`availableSlotIds` | `shifts` | `slots`, default all slot IDs with warning if omitted), `name` sanitized.
    - Updates: auto-generate `id: U${idx + 1}` if missing; `atSlotId` (`atSlotId` | `atSlot` | `effectiveAt` | `slot`, default `null`); normalize `type` case-insensitively (`'speaker_cancellation'` / `'speaker_cancel'` -> `'SPEAKER_CANCEL'`; `'venue_closure'` / `'venue_close'` / `'room_close'` -> `'VENUE_CLOSE'`; `'sponsor_withdrawal'` / `'sponsor_withdraw'` / `'budget_drop'` / `'budget_cut'` -> `'SPONSOR_WITHDRAW'`; `'volunteer_drop'` -> `'VOLUNTEER_UNAVAILABLE'`); promote singular `venueId` -> `venueIds: [venueId]` and singular `volunteerId` -> `volunteerIds: [volunteerId]`; parse `"30%"` string on `percent` or INR strings on `amount`/`newBudget`/`delta`; sanitize `description` and `sponsorName`.
  - Validate final candidate via `safeParseScenarioStrict(candidate)`; if invalid, throw `new ScenarioInputError('SCHEMA_INVALID', ...)` listing the Zod issue paths and messages.

Re-export `sanitize`, `staffing`, `planner`, and `normalize` from `src/engine/index.ts`.

---

## Task 5 — Update `scripts/check-data.ts` & Write Comprehensive Unit Tests

1. Update `scripts/check-data.ts` to call `buildInitialPlan(scenario)` from `src/engine/planner` instead of its temporary inline Step-0 helper (removing duplicated logic while verifying `buildInitialPlan` produces `VALID` snapshots scoring `>= 97/100` on all 3 samples!).
2. Create `tests/engine/sanitize.test.ts`:
   - Strips ASCII control characters via `charCodeAt`, strips `<script>alert(1)</script>`, encoded `<img src=x onerror=alert(1)>`, `javascript:alert(1)`, `data:text/html,...`.
   - `escapeCsvCell` prefixes `=SUM(A1)`, `+cmd`, `@evil`, `-1+1` with `'`, preserves negative finite numbers `-118400`, and quotes commas/newlines/quotes.
   - `assertSafeUploadPayload` rejects empty string (`EMPTY_INPUT`), `> 1 MB` (`PAYLOAD_TOO_LARGE`), NUL byte, and disguised `<svg>` / `<!DOCTYPE html>` (`DISGUISED_MARKUP`).
   - `generateSecureId('UPD')` matches `/^UPD_[0-9a-f]{12}$/`.
3. Create `tests/engine/planner.test.ts`:
   - Runs `buildInitialPlan` on all 3 samples (`default-scenario.json`, `demo-case.json`, `cascade-recovery.json`): asserts `snapshot.validation.valid === true`, all events scheduled (`0` cancelled), baseline `(slotId, venueId)` preserved 100%, and `score.total >= 97`.
   - Unscheduled timetable (all `scheduledSlotId`/`scheduledVenueId` omitted): produces a `100%` valid plan placing highest-priority events into tightest-fitting rooms.
   - Broken baseline timetable (double-booked room + 200-person workshop placed in 120-seat room): automatically repairs into feasible rooms (`TIMETABLE_INFEASIBLE`) with `validation.valid === true`.
   - Over-budget baseline timetable: tests **both** `ROOM_DOWNSIZED_FOR_BUDGET` (saves event without cancelling when cheaper room fits!) and `OVER_BUDGET` pruning (cuts priority-1 luxury event while keeping priority-10 keynote).
   - Required skills (`requiredSkills: ['AV', 'Stage']`): allocates volunteers covering both skills or cancels cleanly if impossible.
4. Create `tests/engine/normalize.test.ts`:
   - `parseInrAmount`: `"3.5 lakh"` -> `350000`, `"INR 5,00,000"` -> `500000`, `"₹45k"` -> `45000`.
   - Aliased scenario JSON (`rooms`, `timetable`, `minStaff`, `disruptions` with `"venue_closure"` + singular `venueId` + `"30%"` `budget_drop` + `<script>` in description) normalizes cleanly, strips XSS, emits helpful `warnings`, and passes `buildInitialPlan` with `valid: true`!
   - Disguised HTML/SVG string throws `ScenarioInputError` with `code === 'DISGUISED_MARKUP'`.

---

## Verify (All Must Exit `0` With `0` Warnings)

```bash
npm run typecheck
npm run lint
npm test
npm run check-data
npm run build
npm audit --omit=dev
```

## Commit & Push
1. Write `docs/reports/03-report.md` (include file line counts and `check-data` output).
2. Commit all changes with message:
   `feat(p03): add linear sanitizer, scarcity-first staffing, step-0 starting planner, and judge input normalizer`
3. Push: `git push origin main`
4. Stop and wait for Prompt 04.
