# Crisis Manager architecture

The deployed React app runs the scheduling engine in the browser. Judges can open the local demo, import a case, replay disruptions and export results without signing in. The optional REST API runs the same engine. The [README](README.md#inputs-outputs--live-rest-api) describes both input formats and the output fields.

## From input to replay

```mermaid
flowchart LR
  Browser["Browser import"] --> Normalize["Normalize and validate JSON or CSV"]
  API["Optional POST /api/solve"] --> Normalize
  Normalize --> Planner["Build baseline and apply updates in order"]
  Planner --> Validator["Validate each snapshot"]
  Validator --> Result["SolveResult with baseline and one snapshot per update"]
  Result --> UI["Dashboard, schedule and change log"]
  Result --> Files["JSON and CSV downloads"]
```

1. [Normalization](src/engine/normalize.ts) applies upload bounds, sanitizes input, maps supported aliases and validates the resulting scenario. The [CSV importer](src/engine/csvImport.ts) reads multi-record cases and flat timetables. Flat timetables can require synthesized defaults, which the importer reports.
2. The [initial planner](src/engine/planner.ts) produces a feasible baseline where possible. [Sequential replay](src/engine/updates.ts) applies one update at a time, advances the clock and uses [repair](src/engine/repair.ts) to revise the affected schedule. Completed events stay fixed. A running event can be interrupted if it becomes infeasible, and restarting requires organizer approval.
3. [Step accounting](src/engine/stepAccounting.ts) records event charges and budget changes. The fixed fee applies once at first start and each started slot incurs its full operating cost. The [validator](src/engine/validator.ts) checks hard constraints and compares placements, charges and change-log entries. If commitments exceed the new budget, the snapshot reports the deficit.
4. The [workspace](src/lib/workspace/useWorkspaceSolve.ts) uses the same replay result for the selected step and its views. [Export checks](src/lib/workspace/resultTransfer.ts) verify the scenario and rules revision before releasing validated results.

## Optimization and limits

The engine uses deterministic, bounded search for full festival cases. The [fixed-start recovery pass](src/engine/fixedSlotRecovery.ts) considers alternative event subsets when non-overlapping slots and staffing constraints allow independent groups. It compares feasible alternatives by retained event count, then priority, then spend. Flexible schedules can still have feasible improvements outside the search explored. [Audit results and reproduction commands](docs/reports/25-report.md)

## Service boundaries

- The [solve endpoint](api/solve.ts) shares normalization and replay with the browser. Its request limit is configurable separately from the general API limit. [Environment settings](.env.example)
- Demo plans are stored in the browser. Signed-in plans can sync through the [server-side plans endpoint](api/plans/sync.ts) when cloud storage is configured.
- Optional [AI endpoints](api/ai/) assist with disruption parsing and briefings. Provider credentials stay server-side. Room, staffing and budget decisions are computed by the deterministic engine.

Run `npm test`, `npm run test:audit`, and `npm run check-data` to check the implementation and reproduce the sample outputs.
