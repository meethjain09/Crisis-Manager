# Prompt 17 (Track 1 of 4) — Import Fidelity, Sequential Reference Validation & Physical Time-Overlap Enforcement

> **Role:** Pure Code Writer. Follow every specification below literally.
> **Mandatory Rules:**
> 1. Read `PROJECT_MEMORY.md` first. Never scan `node_modules/` or `dist/`.
> 2. **Write the regression test file (`tests/engine/importAndTimeFidelity.test.ts`) FIRST**, confirm the new tests fail against the current bugs, then implement the fixes until all existing + new tests pass.
> 3. **ESM `.js` rule:** Every relative import inside `src/engine/**` and `api/**` MUST end with `.js`.
> 4. **Code quality & security lint:** Keep every `.ts`/`.tsx` file strictly `< 300` lines (split helpers cleanly if needed), zero `any`, zero `Math.random()`, zero `console.*`, zero dynamic `obj[key]` indexing (`eslint-plugin-security` `--max-warnings 0`), and do NOT weaken or delete any existing test.

---

## Defects Being Resolved in Track 1

1. **`csv-120` (Capacity inflation in flat CSV):** `src/engine/csvFlatFormat.ts` took `Math.max(att, venue_capacity)`, turning a declared 120-seat room into a 200-seat room for a 200-person workshop and certifying an infeasible schedule as `VALID`.
2. **Conflicting duplicate records in flat CSV:** Repeated rows for the same `venue_id` (or `slot_id`) with conflicting explicit `venue_capacity` / `venue_cost` / times were silently ignored instead of rejected.
3. **`csv-fifth-slot` (Repeated Day-1 slot times):** `src/engine/csvFlatFormat.ts` wrapped slot index modulo 4 on `day: 1`, giving a 5th slot (`S5`) the exact same `Day 1 09:00–11:00` time as `S1`.
4. **`csv-shift` (Volunteer shift ignored when name is blank):** `src/engine/csvImport.ts` checked `!col3` (volunteer `name`) when parsing `col4` (`availableSlotIds`), granting all slots to `VOLUNTEER,P,,S2,1`.
5. **`json-invalid-cost` & CSV unparseable numbers:** `normalizeHelpers.ts`, `csvImport.ts`, and `csvFlatFormat.ts` turned non-empty unparseable costs/numbers like `"TBD"` into `0` (`?? 0`) without blocking solving.
6. **`unknown-room` & sequential entity references:** `ScenarioSchema` checked slot IDs, but allowed `VENUE_CLOSE(['A1'])` (or `ATTENDANCE_CHANGE`, `EVENT_CANCEL`, `VOLUNTEER_UNAVAILABLE`, `COST_CHANGE`, `completedEventIds`, `scheduledVenueId`) to reference non-existent venues, events, or volunteers.
7. **`time-reversed` & impossible HH:MM:** `SlotSchema` accepted `25:99` and `09:00`–`08:30` (`start >= end`).
8. **`time-overlap` vs `time-adjacent`:** Resource conflict checks in solver and validator only compared `slotId` strings, certifying two overlapping same-day slots (`S1: 09:00–10:30` and `S2: 10:00–11:00`) using the same room, volunteer, and speaker as `VALID`.

---

## Step 1 — Write Failing Regression Tests First (`tests/engine/importAndTimeFidelity.test.ts`, < 260 lines)

Create `tests/engine/importAndTimeFidelity.test.ts` testing:
1. **`csv-120` vs `json-120` parity:** Importing `event_id,event_name,slot_id,venue_id,venue_capacity,attendance,min_staff,base_cost\nWS200,Workshop,S1,R120,120,200,1,1000\n` via `normalizeScenarioInput` preserves `scenario.venues[0]?.capacity === 120`, and `solveScenario(scenario).final` cancels `WS200` (`0` active events, `validation.valid === true`). Also test when `venue_capacity` is omitted with `defaultVenueCapacity: 120` and `attendance: 200`: capacity stays `120` (not `200`!).
2. **Conflicting flat CSV venue definitions:** Two rows referencing `R120` with `venue_capacity` `120` and `250` throws `ScenarioInputError` (`code === 'SCHEMA_INVALID'`).
3. **`csv-fifth-slot`:** Flat CSV with 5 events in `S1..S5` produces 5 distinct `(day, start)` pairs (slots 1–4 on Day 1, slot 5 rolling over to Day 2 `09:00–11:00`) and emits disclosure warnings for synthesized slots and estimated volunteer roster.
4. **`csv-shift`:** Format-A CSV with `VOLUNTEER,P,,S2,1` and `EVENT,X,Workshop,workshop,8,200,1,1,1000,S1,A` preserves `scenario.volunteers[0]?.availableSlotIds` as `['S2']` (does NOT contain `'S1'`).
5. **`json-invalid-cost` & CSV invalid numbers:** `normalizeScenarioInput` throws `ScenarioInputError('SCHEMA_INVALID', ...)` when `baseCost: 'TBD'` in JSON, `base_cost` is `TBD` in flat CSV, or `EVENT` `baseCost` is `TBD` in Format-A CSV. When `baseCost` is omitted (`undefined`) in JSON, it defaults to `0` AND records a disclosure warning in `warnings`.
6. **`unknown-room` & sequential `VENUE_ADD` / `EVENT_ADD`:**
   - `VENUE_CLOSE` referencing `'A1'` when only `'A'` exists fails `normalizeScenarioInput` (`ScenarioInputError` mentioning `'A1'`).
   - `VENUE_CLOSE` referencing `'V_ADDED'` *after* `VENUE_ADD` adding `'V_ADDED'` succeeds; `VENUE_CLOSE(['V_ADDED'])` *before* `VENUE_ADD` fails!
7. **`time-reversed` & impossible clock times:** `Slot` with `start: '09:00', end: '08:30'`, `start: '10:00', end: '10:00'`, or `start: '25:00', end: '26:00'` is rejected by `parseScenarioStrict` and `normalizeScenarioInput`.
8. **`time-overlap` vs `time-adjacent`:**
   - Given `S1 (day 1, 09:00–10:30)` and `S2 (day 1, 10:00–11:00)` with one room `A`, one volunteer `P`, and two events `X (allowedSlotIds: ['S1'], speakerId: 'Q')` and `Y (allowedSlotIds: ['S2'], speakerId: 'Q')`, `solveScenario` activates at most `1` event (`validation.valid === true`).
   - Forcing both `X` (in `S1`) and `Y` (in `S2`) active in `validateSnapshot` produces `VENUE_DOUBLE_BOOKED`, `VOLUNTEER_DOUBLE_BOOKED`, and `SPEAKER_DOUBLE_BOOKED` violations!
   - When `S1` ends at `'10:00'` and `S2` starts at `'10:00'` (`time-adjacent`), `solveScenario` activates both `X` and `Y` (`2` active, `validation.valid === true`).

---

## Step 2 — Time Parsing & Slot Overlap Helpers (`src/engine/slots.ts`, < 170 lines)

Add and export from `src/engine/slots.ts` (and re-export from `src/engine/index.ts`):
1. `export function parseTimeMinutes(hhmm: string, allowEndOfDay24 = false): number | null`:
   - Must match `/^\d{2}:\d{2}$/`.
   - Parse `hh = Number(hhmm.slice(0, 2))` and `mm = Number(hhmm.slice(3, 5))`.
   - If `allowEndOfDay24 && hh === 24 && mm === 0`, return `1440`.
   - If `!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59`, return `null`.
   - Return `hh * 60 + mm`.
2. `export function doSlotsOverlap(a: Slot, b: Slot): boolean`:
   - If `a.id === b.id`, return `true`.
   - If `a.day !== b.day`, return `false`.
   - Parse `aStart = parseTimeMinutes(a.start, false)`, `aEnd = parseTimeMinutes(a.end, true)`, `bStart = parseTimeMinutes(b.start, false)`, `bEnd = parseTimeMinutes(b.end, true)`.
   - If any is `null`, return `false`.
   - Return `aStart < bEnd && bStart < aEnd` (strictly open-closed intersection `[start, end)` so adjacent `10:00` and `10:00` returns `false`!).
3. `export function buildSlotOverlapMap(slots: readonly Slot[]): Map<SlotId, SlotId[]>`:
   - For every `slot` in `slots`, map `slot.id` to all `other.id` in `slots` where `doSlotsOverlap(slot, other)` is `true` (always contains `slot.id` itself).

---

## Step 3 — Schema Time Validation & Sequential Entity Reference Checks (`src/engine/schema.ts` & `src/engine/schemaRefinements.ts`)

1. **`src/engine/schema.ts`:**
   - Replace `timeSchema` / `SlotSchema` validation so:
     - `start` validates `parseTimeMinutes(val, false) !== null` (`Invalid HH:MM start time (expected 00:00..23:59)`).
     - `end` validates `parseTimeMinutes(val, true) !== null` (`Invalid HH:MM end time (expected 00:01..24:00)`).
     - Add `.refine((slot) => { const s = parseTimeMinutes(slot.start, false); const e = parseTimeMinutes(slot.end, true); return s !== null && e !== null && s < e; }, { message: 'Slot start time must be strictly before end time', path: ['end'] })` on `SlotSchema`.
2. **`src/engine/schemaRefinements.ts`:**
   - In the sorted `slots` loop: when `prevSlot && slot.day === prevSlot.day`, verify `parseTimeMinutes(slot.start, false)! >= parseTimeMinutes(prevSlot.start, false)!` (if not, `ctx.addIssue` on `['slots']`: `Same-day slots must have non-decreasing start times`).
   - Validate baseline `event.scheduledVenueId`: if defined and not in baseline `venueIdSet`, `ctx.addIssue` (`Unknown scheduledVenueId "${ev.scheduledVenueId}"`).
   - Walk `scenario.updates` sequentially (`uIdx = 0..updates.length - 1`) maintaining `knownVenueIds = new Set(scenario.venues.map((v) => v.id))`, `knownEventIds = new Set(scenario.events.map((e) => e.id))`, and `knownVolunteerIds = new Set(scenario.volunteers.map((v) => v.id))`:
     - Check `upd.completedEventIds`: every `eId` must be in `knownEventIds`.
     - `VENUE_CLOSE`: every `vId` in `upd.venueIds` must be in `knownVenueIds` (`Unknown venueId "${vId}" in update "${upd.id}"`).
     - `VOLUNTEER_UNAVAILABLE`: every `volId` in `upd.volunteerIds` must be in `knownVolunteerIds` (`Unknown volunteerId "${volId}" in update "${upd.id}"`).
     - `ATTENDANCE_CHANGE` & `EVENT_CANCEL`: `upd.eventId` must be in `knownEventIds`.
     - `COST_CHANGE`: if `upd.eventId !== undefined`, must be in `knownEventIds`; if `upd.venueId !== undefined`, must be in `knownVenueIds`.
     - `SPEAKER_CANCEL`: if `upd.eventId !== undefined`, must be in `knownEventIds`. *(Do NOT reject unknown `speakerId` here because speakers do not have a separate entity collection and fuzz tests emit random speaker tags.)*
     - `VENUE_ADD`: if `knownVenueIds.has(upd.venue.id)`, add issue (`Duplicate venueId "${upd.venue.id}" in VENUE_ADD`); otherwise `knownVenueIds.add(upd.venue.id)`.
     - `EVENT_ADD`: if `knownEventIds.has(upd.event.id)`, add issue (`Duplicate eventId "${upd.event.id}" in EVENT_ADD`); if `upd.event.scheduledVenueId !== undefined && !knownVenueIds.has(upd.event.scheduledVenueId)`, add issue (`Unknown scheduledVenueId "${upd.event.scheduledVenueId}" in EVENT_ADD`); then `knownEventIds.add(upd.event.id)`.

---

## Step 4 — Strict Numeric/Price Normalization & Import Fidelity (`normalizeHelpers.ts`, `normalize.ts`, `csvFlatFormat.ts`, `csvImport.ts`)

1. **Distinguish missing vs invalid numeric/price inputs (`normalizeHelpers.ts` & `normalize.ts`):**
   - Create helper functions in `normalizeHelpers.ts`:
     - `isBlankInput(raw: unknown): boolean` -> `raw === undefined || (typeof raw === 'string' && raw.trim().length === 0)` (note: `null` is NOT blank for required numbers unless treated explicitly).
     - `parseStrictInrField(raw: unknown, label: string, defaultIfOmitted?: number, warnings?: string[]): number | undefined`:
       - If `raw === undefined` (or empty string `''`):
         - If `defaultIfOmitted !== undefined && warnings`: push `${label}: omitted, defaulted to INR ${defaultIfOmitted}`.
         - Return `defaultIfOmitted`.
       - Parse via `parseInrAmount(raw)`. If `undefined`, throw `new ScenarioInputError('SCHEMA_INVALID', `${label} has invalid INR amount "${sanitizeText(String(raw), 40)}"`)`.
       - Return parsed integer.
     - `parseStrictNumberField(raw: unknown, label: string, defaultIfOmitted?: number, warnings?: string[]): number | undefined`:
       - Same pattern using `asNumber(raw)`: if provided and unparseable, throw `new ScenarioInputError('SCHEMA_INVALID', `${label} has invalid number "${sanitizeText(String(raw), 40)}"`)`.
   - Use these helpers across `normalize.ts` and `normalizeHelpers.ts` for:
     - Root `budget` (required, no default) and optional `totalAttendees`
     - `Slot` `index`, `day`
     - `Venue` `capacity` (required), `costPerSlot` (optional -> default `0` with warning if omitted)
     - `FestEvent` `priority` (optional -> default `5` with warning), `expectedAttendance` (required), `durationSlots` (optional -> default `1`), `minVolunteers` (optional -> default `0`), `baseCost` (optional -> default `0` with warning if omitted; throws `ScenarioInputError` if `'TBD'`!), `sunkCost` (optional)
     - `Volunteer` `maxSlots` (optional)
     - `OperatingCosts` `volunteerCostPerSlot` & `fixedOverhead` (default `0` if omitted; throw if invalid string)
     - `Update` numeric fields (`amount`, `percent` via strict `parsePercent`, `newBudget`, `delta`, `percentDelta`, `expectedAttendance`, `baseCost`, `costPerSlot`, `volunteerCostPerSlot`, `fixedOverhead`).
   - Also in `normalizeScenarioInput` (`normalize.ts`), after building `events` and `updates`:
     - Collect known speaker IDs across baseline `events` and `EVENT_ADD` updates; if a `SPEAKER_CANCEL` update specifies a `speakerId` not in that set, push warning `Update ${uId}: speakerId "${spkId}" does not match any scheduled event speaker`.
     - Walk `updates` in order tracking `maxClockIndex` and `maxClockSlotId` using `slots`: if an update has `atSlotId` whose slot index is `< maxClockIndex` (or `atSlotId === null` when `maxClockIndex >= 0`), push warning `Update ${uId}: backdated atSlotId "${atSlotId ?? 'null'}" precedes clock "${maxClockSlotId}"; clamped to "${maxClockSlotId}"`.

2. **Fix `src/engine/csvFlatFormat.ts`:**
   - **NEVER enlarge room capacity:**
     - Read raw `capRaw = get(row, 'venue_capacity', 'room_capacity')` and `costRaw = get(row, 'venue_cost', 'room_cost')`.
     - If `capRaw !== ''`, parse strictly (`parseInrAmount(capRaw)`); if `undefined || <= 0`, throw `ScenarioInputError('SCHEMA_INVALID', `Invalid venue_capacity "${capRaw}" for venue "${venueId}"`)`.
     - If `costRaw !== ''`, parse strictly; if `undefined || < 0`, throw `ScenarioInputError('SCHEMA_INVALID', `Invalid venue_cost "${costRaw}" for venue "${venueId}"`)`.
     - If `venueMap.has(venueId)`:
       - Check existing entry: if `capRaw !== ''` and existing had an explicit capacity `!== parsedCap` (or even differs from stored capacity when explicit), throw `ScenarioInputError('SCHEMA_INVALID', `Conflicting venue_capacity for venue "${venueId}" across CSV rows`)`. Same check for explicit `costRaw`!
       - If existing venue was created earlier from a row with NO explicit `venue_capacity` and a later row provides an explicit `venue_capacity`, update it (or if two explicit rows conflict, throw!).
     - When `venue_capacity` is omitted on all rows for `venueId`, set `capacity = defaults.defaultVenueCapacity` (**NEVER** `Math.max(att, ...)`!) and add a warning disclosing that `venueId` defaulted to capacity `defaults.defaultVenueCapacity` and cost `defaults.defaultVenueCostPerSlot`.
   - **Strict event numeric fields in flat CSV:** For `attendance`, `min_volunteers`/`min_staff`, `duration`/`duration_slots`, `base_cost`/`cost`, `priority`, and `budget`: if the cell is non-empty and fails parsing, throw `ScenarioInputError('SCHEMA_INVALID', ...)`.
   - **Slot times & 5th+ slot rollover:**
     - Support optional `day`, `slot_start`/`start`, `slot_end`/`end` columns in flat CSV (rejecting conflicting definitions for the same `slot_id`).
     - For slots without explicit `start`/`end`, compute `const day = Math.floor(idx / DEFAULT_SLOT_DEFS.length) + 1;` and `const defPair = DEFAULT_SLOT_DEFS.at(idx % DEFAULT_SLOT_DEFS.length);` so slot 5 becomes `day: 2, start: '09:00', end: '11:00'` (never repeating Day 1 `09:00–11:00`!) and push a warning disclosing synthesized slot day/time assignments.
   - **Label synthesized volunteers transparently:** Name them `Estimated Volunteer ${num} (Synthesized)` and emit a detailed warning disclosing synthesized volunteer count, shifts, operating costs, and budget.

3. **Fix `src/engine/csvImport.ts` (`parseFormatA`):**
   - **Line 139 `VOLUNTEER` shift fix:** Read availability ONLY from `col4` (`const shiftCell = col4.trim(); const avail = shiftCell === '' || shiftCell === '*' ? undefined : splitPipeList(shiftCell);` — NEVER check `!col3`!). If `shiftCell === ''`, push warning `CSV Volunteer ${id || idx}: blank shift column defaulted to all slots`.
   - **Strict numeric parsing in `parseFormatA`:** Add a small helper `csvInt(cell: string, field: string, fallback?: number): number | undefined` — if `cell.trim() === ''`, return `fallback`; otherwise parse via `parseInrAmount(cell)` (or `Number(cell)` for `priority`), and if `undefined` / `!Number.isFinite`, throw `new ScenarioInputError('SCHEMA_INVALID', `CSV invalid ${field}: "${cell}"`)`! Apply to `META`, `SLOT` (`day`), `VENUE` (`capacity`, `costPerSlot`), `VOLUNTEER` (`maxSlots`), `EVENT` (`priority`, `expectedAttendance`, `durationSlots`, `minVolunteers`, `baseCost`), and `UPDATE` numeric payloads.

---

## Step 5 — Physical Time-Overlap Enforcement Across Solver & Validator

1. **`src/engine/worldState.ts`:**
   - Add `slotOverlaps: Map<SlotId, SlotId[]>;` to `WorldState`.
   - Populate `slotOverlaps: buildSlotOverlapMap(slots)` in `createInitialWorldState` and `applyUpdateToWorldState`.
2. **`src/engine/plannerBudget.ts`:**
   - Update `isResourceFree`:
     ```ts
     export function isResourceFree(
       map: ReadonlyMap<string, EventId>,
       resourceId: string,
       slotIds: readonly SlotId[],
       slotOverlaps?: ReadonlyMap<SlotId, readonly SlotId[]>,
       ignoreEventId?: EventId,
     ): boolean {
       for (const sId of slotIds) {
         const checkSlots = slotOverlaps?.get(sId) ?? [sId];
         for (const checkId of checkSlots) {
           const owner = map.get(bookingKey(resourceId, checkId));
           if (owner !== undefined && owner !== ignoreEventId) return false;
         }
       }
       return true;
     }
     ```
   - Pass `world.slotOverlaps` (or `ctx.world.slotOverlaps`) to every `isResourceFree(...)` call in `planner.ts`, `plannerBudget.ts`, `repairState.ts`, `repair.ts`, `repairBudget.ts`, and `updates.ts`!
3. **`src/engine/staffing.ts` & `src/engine/updates.ts`:**
   - In `allocateVolunteersForEvent` (`staffing.ts`): check overlapping busy slots using `world.slotOverlaps`:
     ```ts
     const freeAll = occupiedSlotIds.every((sId) => {
       if (!vol.availableSlotIds.includes(sId)) return false;
       const overlapping = world.slotOverlaps.get(sId) ?? [sId];
       return overlapping.every((oId) => !usage.busyBySlot.get(oId)?.has(vol.id));
     });
     ```
   - In `checkPreviousStillValid` (`updates.ts`): check `busyHit` across `ctx.world.slotOverlaps.get(sId) ?? [sId]`.
4. **`src/engine/validator.ts`:**
   - When checking `venueSlotOwner`, `speakerSlotOwner`, and `volunteerSlotOwner` for each `sId` of `assignment.slotIds`:
     - First check all `overId` in `world.slotOverlaps.get(sId) ?? [sId]`: if an existing owner `existing` is found in `venueSlotOwner.get(bookingKey(venueId, overId))` and `existing !== assignment.eventId`, emit `VENUE_DOUBLE_BOOKED` (once per conflicting `(event, resource)` pair or per slot, avoiding duplicate self-reports). Do the exact same overlap check for `speakerSlotOwner` (`SPEAKER_DOUBLE_BOOKED`) and `volunteerSlotOwner` (`VOLUNTEER_DOUBLE_BOOKED`).
     - Then record ownership at `bookingKey(resource, sId) -> assignment.eventId` and increment `volunteerTotalSlots` once per assigned `sId` as before.

---

## Verification Gates (All Must Exit 0)

1. `npm.cmd run typecheck`
2. `npm.cmd run lint` (`--max-warnings 0`, `eslint-plugin-security` clean, zero `console.*`)
3. `npm.cmd test` (all existing 20 test files + new `tests/engine/importAndTimeFidelity.test.ts` pass)
4. `npm.cmd run check-data` (all 3 samples remain `VALID` with identical baseline spends)
5. `npm.cmd run build` (`sourcemap: false`, zero chunk warnings)
6. `npm.cmd audit --omit=dev` (0 vulnerabilities)
7. Check line counts: every created/modified `.ts` file must be `< 300` lines.

## Report & Commit

1. Write `docs/reports/17-report.md` summarizing the failing-first tests, root-cause fixes, file line counts, and gate outputs.
2. Commit with message `fix(engine): enforce strict import fidelity, sequential reference checks, and physical time overlaps` and push to `origin main`.
3. Stop after pushing.
