// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { VolunteersView } from '../../src/components/volunteers/VolunteersView';
import { AuditSidebar } from '../../src/components/changelog/AuditSidebar';
import { SCENARIO_PRESETS } from '../../src/data/presets';
import { createInitialWorldState, solveScenario } from '../../src/engine';
import type { ChangeLogEntry, Snapshot } from '../../src/engine';

afterEach(() => cleanup());

describe('Phase 6 interrupted staffing and audit details', () => {
  it('counts shifts worked by an interrupted attempt toward volunteer utilization', () => {
    const scenario = SCENARIO_PRESETS.find((preset) => preset.id === 'demo')!.scenario;
    const world = createInitialWorldState(scenario);
    const snapshot = structuredClone(solveScenario(scenario).final) as Snapshot;
    const assignment = snapshot.assignments.find((item) => item.status !== 'cancelled')!;
    const volunteerId = assignment.volunteerIds[0]!;
    assignment.slotIds = ['D1S2'];
    assignment.volunteerIds = [volunteerId];
    snapshot.assignments = [assignment];
    assignment.attempts = [{ number: 1, venueId: assignment.venueId!, volunteerIds: [volunteerId], fixedFee: 0, worked: [{ slotId: 'D1S1', venueRate: 0, staffRate: 0, end: '11:00' }] }, { number: 2, venueId: assignment.venueId!, volunteerIds: [volunteerId], fixedFee: 0, worked: [{ slotId: 'D1S2', venueRate: 0, staffRate: 0, end: '13:00' }] }];
    render(<VolunteersView world={world} snapshot={snapshot} />);
    const row = screen.getByText(volunteerId).closest('tr');
    expect(row?.textContent).toContain('2 /');
  });

  it('does not describe an elapsed slot as free for future work', () => {
    const scenario = SCENARIO_PRESETS.find((preset) => preset.id === 'demo')!.scenario;
    const world = createInitialWorldState(scenario);
    const snapshot = structuredClone(solveScenario(scenario).final) as Snapshot;
    world.clockSlotId = world.slots[1]!.id;
    render(<VolunteersView world={world} snapshot={snapshot} />);
    const pastSlot = screen.getByText(`${world.slots[0]!.id} · past`).closest('div')?.parentElement;
    expect(pastSlot?.textContent).toContain('Past slot');
    expect(pastSlot?.textContent).not.toContain('free for future slot');
  });

  it('shows the active step cause, overhead delta, full initial placement and staff', () => {
    const scenario = SCENARIO_PRESETS.find((preset) => preset.id === 'demo')!.scenario;
    const snapshot = structuredClone(solveScenario(scenario).final) as Snapshot;
    const assignment = snapshot.assignments.find((item) => item.status !== 'cancelled')!;
    const entry: ChangeLogEntry = {
      updateId: 'U2', eventId: assignment.eventId, action: 'moved_slot', from: null,
      to: { slotIds: ['SLOT-A', 'SLOT-B'], slotId: 'SLOT-A', venueId: 'ROOM-7', volunteerIds: ['VOL-77'] },
      reasonCode: 'INITIAL_PLAN', reason: 'Placement updated', cause: 'Venue became unavailable',
    };
    snapshot.changeLog = [entry];
    snapshot.impact.overheadDelta = 1250;
    snapshot.step = 2;
    snapshot.updateId = 'U2';
    snapshot.updateSummary = 'Step 2 update';
    snapshot.assignments[0] = { ...assignment, eventId: entry.eventId };
    render(<AuditSidebar snapshots={[snapshot]} activeSnapshot={snapshot} selectedEventId={null} onSelectEvent={() => undefined} />);
    expect(document.body.textContent).toContain('Cause: Venue became unavailable');
    expect(document.body.textContent).toContain('Overhead change: +₹1,250');
    expect(document.body.textContent).toContain('SLOT-A, SLOT-B / ROOM-7 · Staff VOL-77');
  });
});
