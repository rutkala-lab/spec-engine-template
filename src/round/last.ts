import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { git } from '../product.js';
import type { Start } from '../stations.js';
import { push } from './branch.js';
import { sizeOf, type Size } from './score.js';

/**
 * How well the coder solves issues, over the last hundred that ended. One round is a small and changing group, so its share
 * says little (29 Dec 2026). Beside the share stand the numbers that rise when it is made better by a trick: issues called
 * impossible, checks that notice little, answers that only came after the architect changed the question.
 */
export interface Ended {
  issue: string;
  /** `broke`: something of the line failed, which says nothing about the coder */
  how: 'passed' | 'refused' | 'failed' | 'broke';
  /** the answer that ended it, counted over all rounds */
  tries: number;
  size: Size;
  /** the architect changed the issue or its check after a try */
  corrected: boolean;
  /** faults made on purpose in the new code: noticed by the check, and made */
  noticed?: [number, number];
}
const LIST = 'refs/line/score';
export const WINDOW = 100;
/** The solved share is counted within so many tries. */
const SOON = 3;

/** The issues of a round that the coder was asked about and that ended in it. */
export function endedIn(starts: Start[], written: number[]): Ended[] {
  return starts.flatMap((s) => {
    if (!s.counters.requests || s.solved || s.divided) return [];
    const why = s.why[0] ?? '';
    const how = written.includes(s.issue) ? 'passed' : s.result !== 'for-architect' ? undefined : why.startsWith('it broke: ') ? 'broke' : why.startsWith('the coder says it cannot be done') ? 'refused' : 'failed';
    if (!how) return [];
    const { fixTries, corrections, reworded } = s.counters;
    return [{ issue: s.title.split(':')[0]!, how, tries: fixTries + (how === 'failed' ? 0 : 1), size: sizeOf(s.check ?? 0), corrected: corrections > 0 || reworded === true, ...(s.noticed ? { noticed: s.noticed } : {}) }];
  });
}

/** Adds what ended to the list in the product's repository, outside its branches. An issue stands there once, with its last end. */
export function addEnded(repo: string, more: Ended[]): Ended[] {
  const before = git(repo, 'ls-remote', 'origin', LIST) ? (git(repo, 'fetch', '-q', 'origin', LIST), JSON.parse(git(repo, 'cat-file', 'blob', 'FETCH_HEAD')) as Ended[]) : [];
  const all = [...before.filter((x) => !more.some((m) => m.issue === x.issue)), ...more].slice(-5 * WINDOW);
  const place = join(repo, '.git', 'line-score');
  writeFileSync(place, `${JSON.stringify(all, null, 1)}\n`);
  push(repo, LIST, git(repo, 'hash-object', '-w', '--no-filters', place));
  return all;
}

const share = (n: number, of: number) => (of ? `${Math.round((100 * n) / of)}% (${n} of ${of})` : 'none yet');

export function lastText(all: Ended[]): string[] {
  const last = all.filter((x) => x.how !== 'broke').slice(-WINDOW);
  if (!last.length) return [];
  const good = (x: Ended) => x.how === 'passed' && x.tries <= SOON;
  const count = (test: (x: Ended) => boolean, of = last) => share(of.filter(test).length, of.length);
  const faults = last.flatMap((x) => (x.noticed ? [x.noticed] : []));
  const sum = (i: 0 | 1) => faults.reduce((n, f) => n + f[i], 0);
  const broke = all.slice(all.indexOf(last[0]!)).filter((x) => x.how === 'broke').length;
  return [
    `### The coder over the last ${last.length} issues that ended`, '',
    `- Solved within ${SOON} tries: **${count(good)}**. By the size of the check: ${(['small', 'middle', 'large'] as const).flatMap((s) => { const of = last.filter((x) => x.size === s); return of.length ? [`${s} ${count(good, of)}`] : []; }).join(', ')}.`,
    `- Solved within ${SOON} tries and without a correction by the architect: ${count((x) => good(x) && !x.corrected)}.`,
    `- The coder called impossible: ${count((x) => x.how === 'refused')}.`,
    `- Faults made on purpose that the checks noticed: ${share(sum(0), sum(1))}.`,
    ...(broke ? [`- Not counted above: ${broke} that ended by a fault of the line.`] : []), '',
  ];
}
