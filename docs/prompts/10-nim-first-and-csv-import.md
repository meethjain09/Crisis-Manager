# Prompt 10 — NVIDIA NIM-First AI Failover + Full CSV Scenario Upload & Paste

## Role & Rules
You are the **Writer** (code executor). Follow `PROJECT_MEMORY.md` and `docs/prompts/README.md` strictly.
- **Zero new packages.**
- **ESM Relative Imports Rule:** Every relative import inside `api/` or `src/engine/` MUST include `.js` extension (e.g. `import { parseCsvScenario } from './csvImport.js'`).
- **Security & Lint Rules (`eslint-plugin-security` + `no-console` on `src/**` & `api/**`):**
  - Zero dynamic bracket indexing `obj[key]` or `arr[i]` (use `Map`, `switch`, `.at(i)`, `.entries()`, `Reflect.get`, `Reflect.set`).
  - Zero unsafe/nested regexes (write CSV parsing with a pure linear character-by-character loop!).
  - Zero `Math.random()`, zero `console.*` in `src/` or `api/`, zero `any`, every `.ts` / `.tsx` file **strictly under 300 lines**.
  - Do **not** weaken or delete any existing tests in `tests/`.

## Read First
- `PROJECT_MEMORY.md`
- `docs/prompts/README.md`
- `api/_lib/aiProviders.ts`
- `tests/api/aiFallback.test.ts`
- `src/engine/normalize.ts`
- `src/engine/sanitize.ts`
- `api/solve.ts`
- `src/components/modals/ImportExportModal.tsx`

---

## Task 1 — Flip AI Provider Order to NVIDIA NIM First -> Gemini Second (`api/_lib/aiProviders.ts`)

Update `callAiJsonWithFailover` in `api/_lib/aiProviders.ts`:
1. **Attempt 1 — NVIDIA NIM (`params.env.nvidiaNimApiKey`):**
   - If `params.env.nvidiaNimApiKey` is set, call `tryNvidiaNim(...)` **FIRST**.
   - If `nimResult !== null`, write `{ provider: 'nvidia-nim', data: nimResult }` to `remoteResponseCache` and return `{ data: nimResult, provider: 'nvidia-nim', cached: false }`.
2. **Attempt 2 — Gemini (`params.env.geminiApiKey`):**
   - Only if NVIDIA NIM was unconfigured OR returned `null` (HTTP failure, timeout, invalid JSON, or Zod validation failure), and `params.env.geminiApiKey` is set, call `tryGemini(...)`.
   - If `geminiResult !== null`, write `{ provider: 'gemini', data: geminiResult }` to `remoteResponseCache` and return `{ data: geminiResult, provider: 'gemini', cached: false }`.
3. **Attempt 3 — Deterministic Offline Fallback:**
   - Return `{ data: params.fallback(), provider: 'local-fallback', cached: false }` (NEVER cache fallback/error outputs).

Also update `formatProviderLabel` or UI ordering if needed (no type changes needed since `AiProviderUsed` is already `'gemini' | 'nvidia-nim' | 'local-fallback'`).

---

## Task 2 — Safe Linear CSV Scenario Importer (`src/engine/csvImport.ts`, < 260 lines)

Create `src/engine/csvImport.ts` (pure TypeScript, zero Node-only imports, `.js` relative imports) so judges can upload or paste a fresh test case as CSV in either of two formats:

### 2.1 Linear RFC-4180 CSV Tokenizer (Zero Regex!)
- Enforce bounds first: call `assertSafeUploadPayload(rawCsv)`, max `600` non-empty rows and max `32` columns per row (throw `new ScenarioInputError('PAYLOAD_TOO_LARGE', ...)` if exceeded).
- Parse double-quoted cells (`""` -> `"`), commas, `\r\n` / `\n`, ignore `#` comment lines and blank lines.
- If a cell starts with `'` followed by `=`, `+`, `-`, or `@` (from formula-escaped CSV exports), strip the leading `'` before numeric parsing; sanitize text cells via `sanitizeText`.

### 2.2 Two Supported CSV Layouts (Auto-Detected by First Header Column!)

1. **Format A — Full Multi-Record CSV (Header starts with `record_type` or `section` or `type`):**
   Columns: `record_type,id,name,col4,col5,col6,col7,col8,col9,col10,col11`
   - `META`: `id = scenario name`, `name = budget` (e.g. `500000` or `5 lakh`), `col4 = totalAttendees` (`5000`), `col5 = volunteerCostPerSlot` (`200`), `col6 = fixedOverhead` (`35000`).
   - `SLOT`: `id` (`S1`), `name = day` (`1`), `col4 = start` (`09:00`), `col5 = end` (`11:00`), `col6 = label` (optional). Auto-assign contiguous `index` `0..N-1`.
   - `VENUE`: `id` (`V1`), `name` (`Main Hall`), `col4 = capacity` (`220`), `col5 = costPerSlot` (`8000`), `col6 = closedSlotIds` (`|`-separated, optional).
   - `VOLUNTEER`: `id` (`VOL01`), `name` (`Asha`), `col4 = availableSlotIds` (`|`-separated, or `*` / empty for all slots), `col5 = maxSlots` (optional), `col6 = skills` (`|`-separated, optional).
   - `EVENT`: `id` (`E1`), `name` (`AI Workshop`), `col4 = category` (`workshop`), `col5 = priority` (`9`), `col6 = expectedAttendance` (`200`), `col7 = durationSlots` (`1`), `col8 = minVolunteers` (`3`), `col9 = baseCost` (`12000`), `col10 = scheduledSlotId` (`S1`, optional), `col11 = scheduledVenueId` (`V1`, optional).
   - `UPDATE`: `id` (`U1`), `name = updateType` (`VENUE_CLOSE` | `SPONSOR_WITHDRAW` | `SPEAKER_CANCEL` | `BUDGET_CHANGE` | `VOLUNTEER_UNAVAILABLE` | `ATTENDANCE_CHANGE` | `EVENT_CANCEL`), `col4 = atSlotId` (`S2` or empty for `null`), `col5 = target` (`|`-separated `venueIds` / `volunteerIds` / `eventId` / `speakerId` / `percent` like `30%` / INR `amount`), `col6 = description` (optional).

2. **Format B — Flat Events Timetable CSV (Header contains `event` / `id` + `attendance` / `priority`):**
   Header aliases (case-insensitive): `id`/`event_id`, `name`/`event_name`, `category`, `priority`, `attendance`/`expected_attendance`, `duration`/`duration_slots`, `min_volunteers`/`min_staff`/`staff`, `base_cost`/`cost`, `slot`/`slot_id`, `venue`/`venue_id`/`room`, `venue_capacity`/`room_capacity`, `venue_cost`/`room_cost`, `speaker`/`speaker_id`, `budget` (optional column on row 1).
   - Automatically synthesizes deduplicated `slots` from referenced `slot` values (defaulting to 4 standard slots `S1..S4` if none given), deduplicated `venues` from referenced `venue` + `venue_capacity` (default `max(attendance, 250)`) + `venue_cost` (default `5000`), and sufficient `volunteers` (`max(15, peakMinStaff * 2)`) available across all slots, with default `budget: 500000` (or row-1 `budget`), returning clear `warnings` explaining synthesized defaults!

3. Export `parseCsvToRawScenario(rawCsv: string): { rawScenario: Record<string, unknown>; warnings: string[] }` and `generateSampleScenarioCsvTemplate(): string` (returns a clean, runnable Format-A CSV template demonstrating `META`, `SLOT`, `VENUE`, `VOLUNTEER`, `EVENT`, and `UPDATE` rows, including a 200-seat workshop & 30% budget drop!).

---

## Task 3 — Wire CSV Into `normalizeScenarioInput`, `/api/solve`, and Split `ImportExportModal`

1. **`src/engine/normalize.ts` & `src/engine/index.ts`:**
   - In `normalizeScenarioInput(rawInput: unknown)`: when `typeof rawInput === 'string'`, after `assertSafeUploadPayload(rawInput)`, trim BOM and whitespace:
     - If trimmed starts with `'{'` or `'['`, parse as JSON (existing path).
     - Otherwise treat as CSV: call `parseCsvToRawScenario(rawInput)` -> feed `rawScenario` through the existing normalization & `safeParseScenarioStrict` pipeline, merging `csvWarnings` + `aliasWarnings`!
   - Re-export `parseCsvToRawScenario` and `generateSampleScenarioCsvTemplate` from `src/engine/index.ts`.

2. **`api/solve.ts`:**
   - In `POST /api/solve`: check `const rawCsv = Object.hasOwn(body, 'csv') ? Reflect.get(body, 'csv') : undefined;`. If `typeof rawCsv === 'string'`, pass `rawCsv` directly to `normalizeScenarioInput(rawCsv)` -> `solveScenario(scenario)`! Document `{ csv: "<CSV string>" }` alongside `{ scenario: { ... } }` in `GET /api/solve`.

3. **Split `ImportExportModal.tsx` Under 200 Lines (`ImportExportModal.tsx` + `ImportTabPanel.tsx`):**
   - Extract `src/components/modals/ImportTabPanel.tsx` (< 200 lines) so `ImportExportModal.tsx` drops to `< 160` lines:
     - File input accepts `.json,.csv,.txt,application/json,text/csv,text/plain` (`Upload Scenario File (.json or .csv, max 1 MB)`).
     - Textarea label: `Or Paste Scenario JSON or CSV` + button `Load Pasted JSON / CSV`.
     - Add a `Download CSV Input Template` button right inside the Import tab (`crisis-manager-template.csv`) AND a `Load Sample CSV Into Editor` preview button so a judge can test CSV import in 1 click!

---

## Task 4 — Tests (`tests/api/aiFallback.test.ts` & `tests/engine/csvImport.test.ts`)

1. Update `tests/api/aiFallback.test.ts`:
   - **New Test — NVIDIA NIM Priority & Failover to Gemini:** Configure BOTH `nvidiaNimApiKey: 'nvapi-test-valid-key'` and `geminiApiKey: 'AIzaSyTestValidKey'`:
     - Sub-case A: `fetchImpl` responds `200` on `integrate.api.nvidia.com` -> assert `provider === 'nvidia-nim'` and `generativelanguage.googleapis.com` was **NOT** called (`calls === 1`).
     - Sub-case B: on a distinct prompt text, `fetchImpl` returns `503` on `integrate.api.nvidia.com` and `200` valid JSON on `generativelanguage.googleapis.com` -> assert `provider === 'gemini'` (`calls === 2`).
   - Keep all existing keyless, XSS/prompt-injection, and canary secret non-leak tests passing!

2. Create `tests/engine/csvImport.test.ts`:
   - **Test 1:** `generateSampleScenarioCsvTemplate()` parses cleanly via `normalizeScenarioInput` and solves via `solveScenario` with `final.validation.valid === true`!
   - **Test 2:** Flat events timetable CSV (`id,name,priority,attendance,min_staff,base_cost,slot,venue,venue_capacity`) normalizes cleanly with synthesized defaults/warnings and solves with `valid === true`.
   - **Test 3:** CSV containing `<script>alert(1)</script>` in event name strips XSS cleanly; disguised `<svg>` payload throws `DISGUISED_MARKUP`; > 600 rows throws `PAYLOAD_TOO_LARGE`.
   - **Test 4:** `POST /api/solve` with `{ csv: generateSampleScenarioCsvTemplate() }` returns HTTP `200` and valid `SolveResult`!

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
1. Write `docs/reports/10-report.md`.
2. Commit all changes with message:
   `feat(p10): prioritize nvidia nim before gemini and add full csv scenario upload/paste support`
3. Push: `git push origin main`
4. Stop and wait for Prompt 11.
