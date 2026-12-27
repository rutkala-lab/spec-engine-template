import { TESTS } from '../check.js';
import type { Counters, State } from '../state.js';

/** A test the job did not run, or did not run to its end, is missing or has another word than these. */
export type Conclusion = 'success' | 'failure' | 'skipped' | 'cancelled' | string;

export interface ProductChecks {
  wanted: string[];
  found: Map<string, Conclusion | null>;
  /** workflows of the product that did not end yet on this commit: a later job of theirs may still fail */
  running?: string[];
}

/** Every check that failed, also one the settings do not name. The line's own jobs carry the name of the line; its tests are judged one by one. */
export const redChecks = (found: Map<string, Conclusion | null>) => [...found].filter(([name, how]) => (how === 'failure' || how === 'timed_out') && !name.startsWith('line / ')).map(([name]) => name);

export interface GateFacts {
  /** results of the line's own tests on this exact commit, by name of the test */
  tests: Map<string, Conclusion>;
  /** the product's own checks: the names its settings ask for, and what GitHub holds for this commit */
  checks: ProductChecks;
  /** commits of the main branch the tests did not see */
  behind: number;
  /** why the owner has to look; empty when a script may decide */
  reasons: string[];
  /** the owner's last word on this exact commit */
  owner?: 'approved' | 'declined';
  stopped: boolean;
}

export type Verdict =
  | { do: 'merge' }
  | { do: 'wait' | 'test again' | 'ask the owner' | 'back to the coder'; why: string };

/** No AI and no judgement: the same facts always give the same answer. Anything unknown means that nothing merges. */
export function gate(f: GateFacts): Verdict {
  if (f.stopped) return { do: 'wait', why: 'the line is stopped' };
  if (f.owner === 'declined') return { do: 'back to the coder', why: 'the owner declined' };
  const failed = [...TESTS.filter((t) => f.tests.get(t) === 'failure'), ...redChecks(f.checks.found)];
  if (failed.length) return { do: 'back to the coder', why: `failed: ${failed.join(', ')}` };
  const open = [...TESTS.filter((t) => f.tests.get(t) !== 'success'), ...f.checks.wanted.filter((c) => f.checks.found.get(c) !== 'success')];
  if (open.length) return { do: 'wait', why: `not passed on this version: ${open.join(', ')}` };
  if (f.checks.running?.length) return { do: 'wait', why: `still running: ${f.checks.running.join(', ')}` };
  // The owner is asked once. His word stays good when only the main branch is taken in afterwards.
  if (f.reasons.length && f.owner !== 'approved') return { do: 'ask the owner', why: f.reasons.join('; ') };
  if (f.behind) return { do: 'test again', why: `the main branch has ${f.behind} newer changes` };
  return { do: 'merge' };
}

/** One decline goes back to the coder with the owner's words, a second one to the architect (U-24). */
export function afterDecline(c: Counters): { counters: Counters; state: State } {
  const counters = { ...c, rejections: c.rejections + 1 };
  return { counters, state: counters.rejections >= 2 ? 'for-architect' : 'working' };
}

export interface Review { user: { login: string }; state: string; commit_id: string; body?: string | null }

/** The owner answers with a review of the pull request. One given to an earlier version of the change does not count. */
export function ownersWord(reviews: Review[], owner: string, same: string[]): { word?: 'approved' | 'declined'; text: string } {
  const last = reviews.filter((r) => r.user.login.toLowerCase() === owner.toLowerCase() && same.includes(r.commit_id) && ['APPROVED', 'CHANGES_REQUESTED'].includes(r.state)).at(-1);
  return { word: last && (last.state === 'APPROVED' ? 'approved' : 'declined'), text: last?.body ?? '' };
}
