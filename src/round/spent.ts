import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { git } from '../product.js';
import { push } from './branch.js';

/**
 * The money of the paid coder. Every try leaves a small file beside its results; the end of a round adds them to a list
 * that stays in the product's repository, outside its branches. So the limit holds over all rounds and all runs. A round
 * that is stopped by hand before its end is not on the list.
 */
const LIST = 'refs/line/spent';
const NAME = 'spent.json';

/** What the tries of this round used: the name of the round, and dollars for each try. */
export function ofRound(folder = 'in'): { round: string; tries: Map<string, number> } {
  const found = !existsSync(folder) ? [] : readdirSync(folder).filter((f) => /^round-\d+-\d+-a$/.test(f) && existsSync(join(folder, f, NAME)));
  return { round: found[0]?.split('-')[1] ?? '', tries: new Map(found.map((f) => [f.split('-')[2]!, (JSON.parse(readFileSync(join(folder, f, NAME), 'utf8')) as { dollars: number }).dollars])) };
}
export const sum = (values: Iterable<number>): number => [...values].reduce((a, b) => a + b, 0);

function list(repo: string): Record<string, number> {
  if (!git(repo, 'ls-remote', 'origin', LIST)) return {};
  git(repo, 'fetch', '-q', 'origin', LIST);
  return JSON.parse(git(repo, 'cat-file', 'blob', 'FETCH_HEAD')) as Record<string, number>;
}
export const spentBefore = (repo: string): number => sum(Object.values(list(repo)));

/** Writes one round down. The same round again replaces its number, so a job that runs twice counts once. Returns the sum. */
export function writeSpent(repo: string, name: string, dollars: number): number {
  const all = { ...list(repo), [name]: dollars };
  const place = join(repo, '.git', 'line-spent');
  writeFileSync(place, `${JSON.stringify(all, null, 1)}\n`);
  push(repo, LIST, git(repo, 'hash-object', '-w', '--no-filters', place));
  return sum(Object.values(all));
}
