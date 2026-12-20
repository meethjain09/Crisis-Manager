import type { Scenario } from '../../src/engine/types';

const files = import.meta.glob<string>('./inputs/*.json', { eager: true, query: '?raw', import: 'default' });

export function input(n: number): string {
  const prefix = './inputs/' + String(n).padStart(2, '0') + '-';
  const matches = Object.entries(files).filter(([path]) => path.startsWith(prefix));
  if (matches.length !== 1) throw new Error('Expected one audit input for ' + n);
  return matches[0]![1];
}

// Only canonical fixtures may be used as reference inputs. 07 and 08 are deliberately malformed.
export function fixture(n: number): Scenario {
  if (n === 7 || n === 8) throw new Error('Use input() for malformed JSON fields');
  return JSON.parse(input(n)) as Scenario;
}
