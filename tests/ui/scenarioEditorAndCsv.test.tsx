// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import App from '../../src/App';

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.classList.remove('dark');
  document.documentElement.dataset.theme = 'light';
});

afterEach(() => {
  cleanup();
});

function renderDemoApp(): void {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Open local demo' }));
}

describe('Interactive Scenario Editor & CSV Import UI', () => {
  it('1. edits budget and total attendees live inside lazy Edit Setup tab', async () => {
    renderDemoApp();
    const editTab = screen.getByRole('tab', { name: 'Edit Setup' });
    expect(editTab.getAttribute('aria-controls')).toBe('panel-editor');

    fireEvent.click(editTab);
    const panel = screen.getByRole('tabpanel');
    expect(panel.id).toBe('panel-editor');

    const budgetInput = (await screen.findByLabelText('Available Budget (INR)')) as HTMLInputElement;
    const attendeesInput = (await screen.findByLabelText('Total Attendees')) as HTMLInputElement;

    fireEvent.change(budgetInput, { target: { value: '420000' } });
    fireEvent.change(attendeesInput, { target: { value: '3500' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));

    const text = document.body.textContent ?? '';
    expect(text).toContain('3,500 Attendees');
    expect(screen.getByRole('region', { name: 'Budget' }).textContent).toContain('₹4,20,000');
    expect(text).toContain('VALID ✓');
  });

  it('2. adds a new venue live and keeps schedule VALID', async () => {
    renderDemoApp();
    fireEvent.click(screen.getByRole('tab', { name: 'Edit Setup' }));

    const venuesTab = await screen.findByRole('tab', { name: /^Venues \(10\)$/i });
    fireEvent.click(venuesTab);
    fireEvent.click(screen.getByRole('button', { name: '+ Add Venue' }));

    const text = document.body.textContent ?? '';
    expect(text).toContain('11 Venues');
    expect(text).toContain('VALID ✓');
  });

  it('3. adds a new event live and keeps schedule VALID', async () => {
    renderDemoApp();
    fireEvent.click(screen.getByRole('tab', { name: 'Edit Setup' }));

    const eventsTab = await screen.findByRole('tab', { name: /^Events \(30\)$/i });
    fireEvent.click(eventsTab);
    fireEvent.click(screen.getByRole('button', { name: '+ Add Event' }));

    const text = document.body.textContent ?? '';
    expect(text).toContain('31 Events');
    expect(text).toContain('VALID ✓');
  });

  it('4. loads sample CSV into Import modal editor and imports it cleanly', async () => {
    renderDemoApp();
    fireEvent.click(screen.getByRole('button', { name: 'Import / Export' }));

    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Load Sample CSV Into Editor' }));
    fireEvent.click(screen.getByRole('button', { name: 'Load Pasted JSON / CSV' }));

    const text = document.body.textContent ?? '';
    expect(text).toContain('CSV Demo Festival');
    expect(text).toContain('VALID ✓');
  });

  it('5. expands a schedule row to reveal cost/staff details and jumps to Changes tab', () => {
    renderDemoApp();
    fireEvent.click(screen.getByRole('tab', { name: 'Schedule' }));
    const rowBtn = screen.getByRole('button', { name: /E01/i });
    expect(rowBtn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(rowBtn);
    expect(rowBtn.getAttribute('aria-expanded')).toBe('true');
    expect(document.body.textContent ?? '').toContain('Cost Breakdown');
    expect(document.body.textContent ?? '').toContain('Assigned Volunteers');

    fireEvent.click(screen.getByRole('button', { name: 'View full history' }));
    expect(screen.getByRole('tab', { name: /^Changes \(/i }).getAttribute('aria-selected')).toBe('true');
  });
});
