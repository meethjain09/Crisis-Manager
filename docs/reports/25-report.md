# Phase 8 follow-up

The solve endpoint now defaults to 120 requests per client per minute. Its cap is configurable with `SOLVE_RATE_LIMIT_MAX`. The general cap remains 60. A local single-handler run returned correct responses for all 100 sequential requests, compared with 60 in the original audit. The rerun recorded 5.53 ms at p95 and 23.9 ms worst.

The solver now compares groups of single-slot events with fixed starts under one shared budget. It considers alternate event combinations and assigns the cheapest compatible rooms within each group. The pass has deterministic size and work limits. It applies when slots do not overlap and crew availability and skills allow the groups to be planned independently. Other cases continue through the existing planner.

| Check | Before | After |
|---|---:|---:|
| Events retained in R1-L-0-10 | 22 | 23 |
| Events retained in R2-Q-3-5 | 26 | 27 |
| Steps with an achievable additional event | 42 of 700 | 0 of 700 |
| Final cases below the reference's retained count | 23 of 140 | 0 of 140 |
| Steps with a lower feasible cost at the same count and at least the same priority | 322 of 700 | 0 of 700 |
| Local API responses within the 100-request batch | 60 | 100 |

The separate checker verified resources, completed history, costs and sequential replay across all 700 steps. All 140 API results matched the direct solver. A local Chrome run matched all 200 displayed steps and 40 downloaded result files. All 275 timed solves were deterministic and passed validation. The 240-event workload still takes about 474 ms median. The three sample schedules retain their previously documented totals.

Reproduce with the [Phase 8 commands](24-report.md#reproduce-locally). The saved panel is a regression set for fixed starts. The result does not establish an independent hackathon score or prove optimality for flexible schedules.
