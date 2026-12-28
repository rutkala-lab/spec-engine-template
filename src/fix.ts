import type { Counters, Level, State } from './state.js';
import type { Ticket } from './ticket/format.js';

/**
 * Tries of each level (owner, 26 Dec 2026: script, then Antigravity, then Claude). Level 1 has two models with a free limit
 * of 500 requests a day each, the agent only 100 tasks: three tries of one, three of the other (27 Dec 2026).
 */
export const TRIES: Record<Level, number> = { 1: 6, 2: 2, 3: 1 };

/** Level 1 would have to send a file above the size limit and get it back, so a division starts at level 2. */
export const startLevel = (ticket: Ticket): Level => (ticket.divide.length ? 2 : 1);

/** A paid coder gets three answers. In the first two runs with one, a fourth to sixth answer passed once in 26 times. */
export const PAID_TRIES = 3;

/** Counts one failed try. After the last one of a level the next level starts, and nobody is notified before level 3. */
export function countFailure(c: Counters): { counters: Counters; state: State } {
  const tries = c.tries + 1;
  const counters = { ...c, tries, fixTries: c.fixTries + 1 };
  if (c.coder && c.level < 3) return tries < PAID_TRIES ? { counters, state: 'working' } : { counters: { ...counters, level: 3, tries: 0 }, state: 'for-architect' };
  if (tries < TRIES[c.level]) return { counters, state: 'working' };
  if (c.level === 1) return { counters: { ...counters, level: 2, tries: 0 }, state: 'working' };
  return { counters: { ...counters, level: 3, tries: c.level === 3 ? tries : 0 }, state: 'for-architect' };
}

export interface Failure { level: Level; failed: string; files: Map<string, string> }

/** What Claude gets at level 3: the last answer and the failed tests of every level that tried. */
export function handover(failures: Failure[]): string {
  const last = failures.at(-1);
  if (!last) return 'No coder has tried this issue.';
  const per = [...new Map(failures.map((f) => [f.level, f])).values()];
  const fence = (text: string) => {
    const ticks = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
    return `${ticks}\n${text.trimEnd()}\n${ticks}`;
  };
  return [
    ...per.map((f) => `### Level ${f.level}, tests that failed\n${fence(f.failed)}`),
    '### Last answer', ...[...last.files].map(([path, text]) => `${path}\n${fence(text)}`),
  ].join('\n\n');
}
