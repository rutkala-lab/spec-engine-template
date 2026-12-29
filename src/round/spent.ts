import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { all } from '../app.js';
import type { Call } from '../github.js';
import { git } from '../product.js';
import { readCounters, type Comment } from '../state.js';
import { push } from './branch.js';

/**
 * The money of the paid coder. The limit holds over all rounds and all runs, also when a job is cancelled or its machine is
 * lost, because money is set aside before it can be spent:
 *
 * - The round, before its first try: a list in the product's repository, outside its branches, gets the whole rest of the
 *   limit under the name of the round and "open". At its end the round puts there what it really used.
 * - The job that asks names one of its steps after all it may use, and waits until GitHub shows that name before it asks. A
 *   later step, which also runs when the job fails or is cancelled, is named after what it used. Without the second one the
 *   first one counts.
 * - A round that never came to its end is settled by the next one from these names. When GitHub has forgotten the run, all
 *   that was set aside counts as spent (docs/runbook.md, "The money of the paid coder").
 *
 * Names of steps, because they stay when a job is started again; GitHub drops the files of the earlier start (tried 29 Dec 2026).
 */
const LIST = 'refs/line/spent';
const OPEN = ' open';
/** Never less than it was. */
export const moneyText = (dollars: number): string => (Math.ceil(dollars * 1e4 - 1e-6) / 1e4).toFixed(4);

interface Job { name: string; started_at?: string | null; run_attempt?: number; steps?: { name: string; status?: string; conclusion: string | null }[] }

/** What the jobs of a run that asked have to count with, over all starts of each: dollars for the number of a round. */
export async function askedIn(actions: Call, run: number): Promise<Map<number, number>> {
  const found = new Map<number, number>();
  const seen = new Set<string>();
  for (const j of await all<Job>(actions, `/actions/runs/${run}/jobs?filter=all`, (p) => (p as { jobs: Job[] }).jobs)) {
    const round = Number(/^Round (\d+) \/ Try \d+ \/ Write$/.exec(j.name)?.[1]);
    if (!round) continue;
    // When only failed jobs start again, GitHub shows the others a second time, with the same start.
    const start = `${j.name} ${j.started_at ?? ''}`;
    if (seen.has(start)) continue;
    seen.add(start);
    const named = (what: RegExp) => j.steps?.filter((s) => s.conclusion !== 'skipped' && s.status !== 'pending' && s.status !== 'queued').map((s) => what.exec(s.name)?.[1]).find(Boolean);
    found.set(round, (found.get(round) ?? 0) + Number(named(/^Paid (\d+\.\d+) dollars$/) ?? named(/^May pay at most (\d+\.\d+) dollars$/) ?? 0));
  }
  return found;
}

/** Before the first question: what this job may use stands where a lost machine cannot take it away. */
export async function standsThere(actions: Call, run: number, attempt: number, dollars: string, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<void> {
  for (let i = 0; i < 30; i++) {
    const jobs = await all<Job>(actions, `/actions/runs/${run}/jobs?filter=all`, (p) => (p as { jobs: Job[] }).jobs);
    if (jobs.some((j) => j.run_attempt === attempt && j.steps?.some((s) => s.name === `May pay at most ${dollars} dollars` && s.status === 'in_progress'))) return;
    await wait(4000);
  }
  throw new Error('GitHub does not show what this job may pay, so nothing is asked');
}

/** What a round of a version before 29 Dec 2026 left beside its answers, when this one takes it over. */
export function ofOldRound(folder = 'in'): number {
  const files = (existsSync(folder) ? readdirSync(folder) : []).filter((f) => /^round-\d+-\d+-a$/.test(f)).map((f) => join(folder, f, 'spent.json')).filter((f) => existsSync(f));
  return sum(files.map((f) => (JSON.parse(readFileSync(f, 'utf8')) as { dollars: number }).dollars));
}
export const sum = (values: Iterable<number>): number => [...values].reduce((a, b) => a + b, 0);

function list(repo: string): Record<string, number> {
  if (!git(repo, 'ls-remote', 'origin', LIST)) return {};
  git(repo, 'fetch', '-q', 'origin', LIST);
  return JSON.parse(git(repo, 'cat-file', 'blob', 'FETCH_HEAD')) as Record<string, number>;
}
/** What all rounds but this one count with. */
export const spentBefore = (repo: string, but = ''): number => sum(Object.entries(list(repo)).filter(([name]) => name !== but && name !== but + OPEN).map(([, dollars]) => dollars));

function write(repo: string, all: Record<string, number>): number {
  const place = join(repo, '.git', 'line-spent');
  writeFileSync(place, `${JSON.stringify(all, null, 1)}\n`);
  push(repo, LIST, git(repo, 'hash-object', '-w', '--no-filters', place));
  return sum(Object.values(all));
}

/**
 * Writes one round down, in place of what was set aside for it. The same round again counts with the higher number: what
 * was counted once never becomes less, whatever happens to the run. Returns the sum.
 */
export function writeSpent(repo: string, name: string, dollars: number): number {
  const { [name + OPEN]: _, ...rest } = list(repo);
  return write(repo, { ...rest, [name]: Math.max(rest[name] ?? 0, dollars) });
}

/** Sets the whole rest of the limit aside for a round that is about to ask. */
export const setAside = (repo: string, name: string, limit: number): number => {
  const all = list(repo);
  return write(repo, { ...all, [name + OPEN]: Math.max(0, limit - sum(Object.values(all))) });
};

export const isOpen = (repo: string, name: string): boolean => name + OPEN in list(repo);

/**
 * A list that is not there means $0 only for a product that never paid. Somebody can have deleted it, so two other places
 * are asked: the comments of the line on the issues, which name the paid coder, and the runs, which name what they paid.
 */
export async function neverPaid(call: Call, actions: Call, repo: string, login: string, run: number): Promise<void> {
  if (git(repo, 'ls-remote', 'origin', LIST)) return;
  const stop = (where: string) => new Error(`the list of what the paid coder cost (${LIST}) is gone, but ${where}. Nothing is asked until the list is back: docs/runbook.md, "The money of the paid coder"`);
  for (let page = 1; ; page++) {
    const part = await call<{ body?: string; user?: { login: string }; html_url: string }[]>('GET', `/issues/comments?per_page=100&page=${page}`);
    const paid = part.find((c) => readCounters([{ author: c.user?.login ?? '', body: c.body ?? '' } as Comment], login).coder);
    if (paid) throw stop(`an issue was worked on by it: ${paid.html_url}`);
    if (part.length < 100) break;
  }
  const { workflow_id } = await actions<{ workflow_id: number }>('GET', `/actions/runs/${run}`);
  for (const { id } of await all<{ id: number }>(actions, `/actions/workflows/${workflow_id}/runs`, (p) => (p as { workflow_runs: { id: number }[] }).workflow_runs)) {
    const paid = [...(await askedIn(actions, id)).values()].reduce((a, b) => a + b, 0);
    if (paid > 0) throw stop(`run ${id} counts with $${paid.toFixed(2)}`);
  }
}

/**
 * Settles every round that was opened and never came to its end. No job asks while a round is chosen: a product has one run
 * at a time, and the rounds of a run follow each other. Returns what it did, for the page of the run.
 */
export async function settle(actions: Call, repo: string): Promise<string[]> {
  const said: string[] = [];
  for (const [entry, held] of Object.entries(list(repo)).filter(([name]) => name.endsWith(OPEN))) {
    const name = entry.slice(0, -OPEN.length);
    const [run, round] = name.split('/').map(Number) as [number, number];
    let dollars: number | undefined;
    try {
      dollars = (await askedIn(actions, run)).get(round) ?? 0;
    } catch (e) {
      if (![404, 410].includes((e as { status?: number }).status ?? 0)) throw e; // the run is gone; any other fault ends the round before it asks
    }
    // What is set aside is the rest without what an earlier start of this round paid, so that comes on top.
    writeSpent(repo, name, dollars ?? held + (list(repo)[name] ?? 0));
    said.push(`Round ${round} of run ${run} never came to its end. ${dollars === undefined ? `What it paid can no longer be seen, so all that was set aside counts: $${held.toFixed(2)}. The Claude Console shows the real cost` : `It counts with $${dollars.toFixed(2)}`}.`);
  }
  return said;
}

/**
 * What one job may use at most: the limit without all other rounds and without the earlier jobs of this one. The list is
 * read again here, because an old run can be started again after a newer one paid. Then its round is settled already.
 */
export async function mayPay(actions: Call, repo: string, run: number, round: string, limit: number): Promise<number> {
  const name = `${run}/${round}`;
  if (!isOpen(repo, name)) throw new Error('this round is settled already, so it asks nothing more: start a new run');
  const most = limit - spentBefore(repo, name) - ((await askedIn(actions, run)).get(Number(round)) ?? 0);
  return Math.max(0, Math.floor(most * 1e4 + 1e-6) / 1e4); // rounded down here, up everywhere else
}
