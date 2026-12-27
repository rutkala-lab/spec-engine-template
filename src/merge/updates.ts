import { matches } from './classify.js';
import { redChecks } from './gate.js';

/** A pull request of Dependabot. The product's own check decides, no AI and no person (owner, 27 Dec 2026). */
export interface Update {
  author: string;
  files: string[];
  behind: number;
  conflict: boolean;
  labels: string[];
  /** the product's checks on this version; a check that never started is not there */
  found: Map<string, string | null>;
  /** workflows of the product that did not end yet on this version */
  running?: string[];
}

export type Step = { do: 'start the check' | 'bring up to date' | 'merge' } | { do: 'leave'; why: string };

const LISTS = ['**/package.json', '**/package-lock.json', '**/requirements*.txt', '**/requirements*.in', '**/pyproject.toml', '**/uv.lock', '**/poetry.lock'];

export function nextStep(u: Update, checks: string[]): Step {
  if (u.author !== 'dependabot[bot]') return { do: 'leave', why: 'not made by Dependabot' };
  const other = u.files.filter((f) => !LISTS.some((l) => matches(f, l)));
  if (other.length) return { do: 'leave', why: `the owner decides on ${other[0]}` };
  if (!checks.length) return { do: 'leave', why: 'the product names no check' };
  if (u.conflict) return { do: 'leave', why: 'Dependabot rebuilds it, because it conflicts' };
  if (redChecks(u.found).length) return { do: 'leave', why: 'its check failed' };
  if (u.behind) return { do: 'bring up to date' };
  if (u.running?.length) return { do: 'leave', why: 'its check runs' };
  if (checks.every((c) => u.found.get(c) === 'success')) return { do: 'merge' };
  return checks.some((c) => !u.found.has(c)) ? { do: 'start the check' } : { do: 'leave', why: 'its check runs' };
}
