# Calibrated Sample Scenarios

Generated deterministically by `npm run build-samples` and validated by `npm run check-data`.

## `default-scenario.json`
- **Scale:** 5,000 attendees, 12 slots (2 days × 6 slots), 10 venues, 30 events, 50 volunteers.
- **Budget:** ₹5,00,000 (`fixedOverhead: ₹35,000`, `volunteerCostPerSlot: ₹200`).
- **Ordered Updates:**
  1. `U1` (`D1S5`): `SPEAKER_CANCEL` — `SPK05` cancels afternoon Quantum Hardware talk (`E10`).
  2. `U2` (`D2S1`): `VENUE_CLOSE` — `V04` (Seminar Hall A) and `V07` (Innovation Studio) close for Day 2.
  3. `U3` (`D2S2`): `SPONSOR_WITHDRAW` — 30% cut (₹5,00,000 → ₹3,50,000).
- **Goal:** Keep Day 1 completed events locked, relocate Day 2 events cleanly (including the E25 move from V07 to V06), and trim low-priority spend to stay within ₹3,50,000.

## `demo-case.json`
- **Scale:** 1,500 attendees, 4 slots (Day 1), 4 venues (`V_MAIN` 600, `V_300` 300, `V_220` 220, `V_120` 120), 6 events, 12 volunteers.
- **Budget:** ₹5,00,000 (`fixedOverhead: ₹30,000`, `volunteerCostPerSlot: ₹250`).
- **Ordered Updates:**
  1. `U1` (`S2`): `SPONSOR_WITHDRAW` — 30% budget drop to ₹3,50,000.
  2. `U2` (`S2`): `VENUE_CLOSE` — `V_300` closes; `WS200` (200 attendees) must never be placed in `V_120` (120 seats) and is already in `V_220` (220 seats) from baseline. The budget cut removes `EV6`. The closure makes no further change.

## `cascade-recovery.json`
- **Scale:** 950 attendees, 4 slots (Day 1), 4 venues (`V_HALL` 400, `V_300` 300, `V_220` 220, `V_120` 120), 5 events, 10 volunteers.
- **Budget:** ₹3,00,000 (`fixedOverhead: ₹20,000`, `volunteerCostPerSlot: ₹250`).
- **Ordered Updates:**
  1. `U1` (`S2`) closes `V_300`. The baseline already places `C2` in `V_220` and `C3` in `V_120`. No new room swap is needed.
  2. `U2` (`S2`): `SPONSOR_WITHDRAW` — ₹80,000 cut forcing cancellation of priority-3 event `C5`.
  3. `U3` (`S3`): `BUDGET_CHANGE` — `delta: +85,000` emergency alumnus grant allowing reinstatement of `C5`.
