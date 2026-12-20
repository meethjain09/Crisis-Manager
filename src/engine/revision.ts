import type { Scenario, Update } from './types.js';

export const RULES_VERSION = '6.0';

// Stable local identity across JSON replay and key reordering. Array order matters.
export function initialRevision(scenario: Scenario): string {
  return fingerprint({ ...scenario, updates: [] });
}

export function nextRevision(previous: string, update: Update): string {
  return fingerprint([previous, update]);
}

export function scenarioRevision(scenario: Scenario): string {
  return scenario.updates.reduce(nextRevision, initialRevision(scenario));
}

function fingerprint(scenario: unknown): string {
  const input = JSON.stringify(scenario, (_, value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0));
  });
  let first = 2166136261, second = 5381;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    first = Math.imul(first ^ c, 16777619);
    second = Math.imul(second, 33) ^ c;
  }
  return [first, second].map(v => (v >>> 0).toString(16).padStart(8, '0')).join('');
}
