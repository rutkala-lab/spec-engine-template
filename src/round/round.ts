import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { all, lastFailure, settings, type App, type Failed } from '../app.js';
import { changesOf, failureText, NOT_ENDED, productCommand, type TestName } from '../check.js';
import { licenceReasons } from '../check/scan.js';
import { inside } from '../design.js';
import { countFailure, handover, startLevel } from '../fix.js';
import type { Issue } from '../github.js';
import { taskOf } from '../import.js';
import { classify, matches } from '../merge/classify.js';
import { ModelError, type Net } from '../model.js';
import { git, openProduct } from '../product.js';
import { toQueue } from '../queue.js';
import { isProof, isSteps, waitingOf } from '../review/proof.js';
import { HALT, readCounters, setState, stateOf, type Counters, type State } from '../state.js';
import { breakIt } from '../breaks.js';
import { nobodyHasIt } from '../released.js';
import { applyStep, codeStep, failed, GROUP_MINUTES, notReady, review, solvedOf, testsOf, testStep, unite, withoutModel, PASSED, type Start } from '../stations.js';
import { updateSummary } from '../summary.js';
import { readTicket, type Ticket } from '../ticket/format.js';
import { BUILD, commitIssue, drop, fetchAll, has, keep, moveBuild, push, replaced, replay, writtenOn, type Written } from './branch.js';
import { partnersOf, units } from './together.js';

/**
 * The stations of one round of the run (design, L-31). Every station works on many issues; between the jobs they
 * travel as a file. A job that holds a key runs nothing of the product.
 */
export interface Batch { base: string; starts: Start[] }

/** Moves an issue of the run. Nobody is notified: the run ends with one list of what is open (owner, 27 Dec 2026). */
export async function mark(a: App, issue: Issue, state: State, counters?: Counters): Promise<void> {
  if (stateOf(issue.labels) !== state) await setState(a.gh, issue, state);
  await updateSummary(a.gh, issue.number, a.login, (c) => ({ ...(counters ?? c), outcome: state, ...(state === 'live' ? { finishedAt: new Date().toISOString() } : {}) }));
}

/** An issue that is finished as far as the others are concerned. */
export const isDone = (i: Issue): boolean => i.closed === true || ['merged', 'live'].includes(stateOf(i.labels) ?? '');
export const writesOf = (t: Pick<Ticket, 'change' | 'create' | 'remove'>) => new Set([...t.change, ...t.create, ...t.remove].filter((f) => !isProof(f)));

/** The issues of the same round this one stands on. */
const below = (s: Start): number[] => s.needs ?? (s.under ?? []).map((u) => u.issue);

/**
 * What stands on the branch of the run without having passed together with the others leaves it: a version before
 * 29 Dec 2026 saved it untested. The same holds for one whose partner is gone, since they only pass together. Its answers
 * are kept, so the round tests them again and asks no model. What was written on top of them goes along.
 */
async function untested(a: App, repo: string, at: Map<number, Issue>, partners: (n: number) => number[]): Promise<Written[]> {
  const all = writtenOn(repo);
  const alone = (w: Written) => partners(w.issue).some((n) => !all.some((x) => x.issue === n) && !(at.has(n) && isDone(at.get(n)!)));
  const from = all.findIndex((w) => !w.together || alone(w));
  const again = from < 0 ? [] : all.slice(from);
  for (const w of again) {
    push(repo, `refs/line/left/${w.issue}`, w.commit);
    const { level } = readCounters(await a.gh.listComments(w.issue), a.login);
    const place = solvedOf(readTicket(at.get(w.issue)!.body).ticket.task ?? '?');
    if (git(repo, 'ls-tree', 'origin/main', '--', place)) continue; // the architect's own answer waits in the product
    const failed: Failed = { head: w.commit, level };
    await a.gh.addComment(w.issue, `<!-- assembly-line:failed ${JSON.stringify(failed)} -->\n**It is tested again**\n${PASSED} ${all[from]!.together ? 'An issue that goes live as one with it, or with one it stands on, is written again' : 'It was saved without a test together with the others'}, so it has to pass once more. No model is asked.`);
  }
  if (again.length) keep(repo, (w) => !again.some((x) => x.issue === w.issue));
  return again;
}

export interface Opened { batch: Batch; held: { issue: number; why: string }[] }

/**
 * As many issues at once as the backlog allows (owner, 29 Dec 2026). What waits costs no machine: it joins when what it
 * needs has passed. Until then 120 were taken and 16 free ones left out. One behind more others than a round has tries is not reached.
 */
const LARGEST = 400;
const TRIES = 6;

/** How many open issues wait for each one, directly or behind others. */
function waitingFor(tickets: Map<number, Ticket>, open: (n: number) => boolean): (n: number) => number {
  const behind = new Map<number, number[]>();
  for (const [n, t] of tickets) if (open(n)) for (const b of t.blockedBy) behind.set(b, [...(behind.get(b) ?? []), n]);
  const all = (n: number, seen = new Set<number>()): Set<number> => {
    for (const x of behind.get(n) ?? []) if (!seen.has(x)) all(x, seen.add(x));
    return seen;
  };
  const known = new Map<number, number>();
  return (n) => known.get(n) ?? (known.set(n, all(n).size), known.get(n)!);
}

/** The product as the running round found it. */
const BASE = 'refs/line/base/now';

/**
 * Chooses what can be written now out of the issues of the backlog that are open. What waits for nothing goes first, and of
 * these the one that holds up most others. An issue may need others of the same round: its first try is made as soon as they passed, on top of them. (Until
 * 28 Dec 2026 it was written beside them, and 46 of 49 such issues failed because what they need was missing.)
 */
export async function openRound(a: App, repo: string, wanted: number[], most = LARGEST): Promise<Opened> {
  const issues = await a.gh.listTickets();
  if (a.switches.stopped || issues.some((i) => i.labels.includes(HALT))) throw new Error('the line is stopped');
  fetchAll(repo);
  const at = new Map(issues.map((i) => [i.number, i]));
  // What went live leaves the branch of the run, and what no longer fits the main branch is written again.
  const alive = writtenOn(repo).filter((w) => at.get(w.issue) && !isDone(at.get(w.issue)!));
  const old = alive.filter((w) => replaced(repo, w, solvedOf(readTicket(at.get(w.issue)!.body).ticket.task ?? '?')));
  const left = [...old, ...keep(repo, (w) => alive.some((x) => x.issue === w.issue) && !old.some((x) => x.issue === w.issue))];
  const tickets = new Map(issues.map((i) => [i.number, readTicket(i.body).ticket]));
  const partners = partnersOf([...tickets].map(([n, t]) => [n, t.landsWith ?? []] as const));
  const unproven = await untested(a, repo, at, partners);
  left.push(...unproven);
  for (const w of left) await mark(a, at.get(w.issue)!, 'working');
  const written = new Set(alive.filter((w) => !left.some((x) => x.issue === w.issue)).map((w) => w.issue));
  const base = git(repo, 'rev-parse', `origin/${BUILD}`);
  push(repo, BASE, base); // what goes live meanwhile moves the branch, and every job of this round still needs this commit
  const paths = new Set(git(repo, 'ls-tree', '-r', '--name-only', '-z', base).split('\0'));
  const { config, design } = await settings(a, 'main');
  const taken = new Map<string, number>(); // the last issue of this round that writes a file
  const starts: Start[] = [];
  const held: Opened['held'] = [];
  const isSolved = (n: number) => [...paths].some((p) => p.startsWith(`${solvedOf(tickets.get(n)?.task ?? '?')}/`));
  // An issue whose words or check changed since its last try is a new question, also when it waits for the architect.
  const toldNow = (i: Issue): string => {
    const t = tickets.get(i.number)!;
    const checks = [...t.change, ...t.create].filter(isProof).map((f) => waitingOf(f, t.task, (p) => paths.has(p))).filter((p) => paths.has(p));
    return createHash('sha256').update([i.body, ...checks.map((p) => git(repo, 'rev-parse', `${base}:${p}`))].join('\n')).digest('hex').slice(0, 16);
  };
  const counted = new Map<number, Counters>();
  for (const n of wanted) {
    const issue = at.get(n);
    if (issue && stateOf(issue.labels) === 'for-architect') counted.set(n, readCounters(await a.gh.listComments(n), a.login));
  }
  const holdsUp = waitingFor(tickets, (n) => !isDone(at.get(n)!) && !written.has(n));
  const depth = new Map<number, number>();
  // What waits for nothing goes first: it is worked on for sure, one behind others only when they pass.
  const place = new Map(unproven.map((w, i) => [w.issue, i - unproven.length])); // these come first, in the order they were written
  const free = (n: number) => Number((tickets.get(n)?.blockedBy ?? []).every((b) => written.has(b) || (at.get(b) && isDone(at.get(b)!))));
  for (const n of [...new Set(wanted)].sort((x, y) => (place.get(x) ?? 0) - (place.get(y) ?? 0) || free(y) - free(x) || holdsUp(y) - holdsUp(x) || x - y)) {
    const issue = at.get(n);
    if (!issue) {
      held.push({ issue: n, why: 'it is no issue of the line' });
      continue;
    }
    if (isDone(issue) || written.has(n)) continue;
    const ticket = tickets.get(n)!;
    const under: NonNullable<Start['under']> = [];
    const needs: number[] = [];
    const hold = (): string | undefined => {
      const state = left.some((w) => w.issue === n) ? 'working' : stateOf(issue.labels)!;
      const solved = isSolved(n);
      const told = counted.get(n)?.told;
      const corrected = told !== undefined && told !== toldNow(issue);
      if (!['inbox', 'ready', 'working', 'written', 'waiting-quota', ...(solved || corrected ? ['for-architect'] : [])].includes(state)) return `it stands at "${state}"`;
      if (!toQueue([issue], a.accounts, a.login).length) return 'it was not made by the line or the owner';
      const open: Start[] = [];
      for (const b of ticket.blockedBy) {
        const before = at.get(b);
        if (written.has(b) || (before && isDone(before))) continue;
        if (!before) return `it waits for #${b}, which is no issue of the line`;
        const below = starts.find((x) => x.issue === b);
        if (!below) return `it waits for #${b}`;
        open.push(below);
      }
      // Who changes the same file follows the other one in this round, on top of it.
      for (const f of writesOf(ticket)) {
        const other = isSteps(f) ? undefined : starts.find((x) => x.issue === taken.get(f));
        if (other && !open.includes(other)) open.push(other);
      }
      const row = 1 + Math.max(0, ...open.map((x) => depth.get(x.issue)!));
      if (row > TRIES) return 'too many issues of this round stand before it';
      const add = (x: number) => { if (!needs.includes(x)) needs.push(x); };
      // Claude's answers may build on each other without waiting for a try.
      const ready = solved && open.every((x) => isSolved(x.issue) && !x.needs);
      for (const x of open) {
        if (ready) for (const u of [...(x.under ?? []), { issue: x.issue, title: x.title, body: x.body }]) { if (!under.some((y) => y.issue === u.issue)) under.push(u); }
        else for (const y of [...below(x), x.issue]) add(y);
      }
      depth.set(n, ready ? 1 : row);
      const missing = notReady(issue.body, (p) => paths.has(p), config.stored ? [] : design.storedData, config);
      if (missing) return missing;
      return starts.length >= Math.min(most, LARGEST) ? 'the round is full' : undefined;
    };
    const why = hold();
    if (why) {
      held.push({ issue: n, why });
      continue;
    }
    for (const f of writesOf(ticket)) taken.set(f, n);
    if (stateOf(issue.labels) === 'for-architect') await mark(a, issue, 'inbox'); // level 3 has written it, or its question is a new one
    const comments = await a.gh.listComments(n);
    const before = readCounters(comments, a.login);
    const told = toldNow(issue);
    const together = partners(n).filter((x) => !written.has(x) && !(at.has(x) && isDone(at.get(x)!)));
    const isNew = before.told !== undefined && before.told !== told && !place.has(n);
    const { thinksLong: _, ...rest } = before;
    const counters = { ...(isNew ? { ...rest, level: 1 as const, tries: 0, ...(rest.requests ? { reworded: true as const } : {}) } : config.coder ? withCoder(before, config.coder.model) : again(before)), told };
    starts.push({
      issue: n, title: issue.title, body: issue.body, base, result: 'open', why: [], ...(under.length ? { under } : {}), ...(needs.length ? { needs } : {}), ...(together.length ? { with: together } : {}), ...(isNew ? { failures: [] } : await lastFailure(a, issue, ticket)),
      counters: { ...counters, startedAt: counters.startedAt ?? new Date().toISOString(), level: counters.level === 1 ? startLevel(ticket) : counters.level, runs: [...new Set([...(counters.runs ?? []), a.run])] },
    });
  }
  return { batch: { base, starts }, held };
}

/**
 * The quick models are free and many requests a day; the agent does only some issues an hour. So an issue that used its
 * first tries gets them once more in the next round, from its best try, before the agent takes it.
 */
export const again = (c: Counters): Counters => (c.level === 2 && !c.tries && c.requests && !c.second ? { ...c, level: 1, second: true } : c);

/** A new coder starts with fresh tries, on the best try there is. It gets them once: a paid model that failed so often will fail again. */
export const withCoder = (c: Counters, coder: string): Counters => (c.coder === coder ? c : { ...c, coder, level: 1, tries: 0 });

/** The part of one worker. What has an answer to test is shared out evenly, so that no worker keeps the others waiting. */
export const part = (b: Batch, worker: number, workers: number): Batch => {
  const work = (s: Start) => s.answer !== undefined && s.result === 'reviewed';
  return { ...b, starts: [...b.starts.filter(work), ...b.starts.filter((s) => !work(s))].filter((_, i) => i % workers === worker) };
};

/** Later results replace earlier ones of the same issue; the order of the first list stays. */
export function latest(batches: Batch[]): Batch {
  const found = new Map<number, Start>();
  for (const b of batches) for (const s of b.starts) found.set(s.issue, s);
  return { base: batches[0]?.base ?? '', starts: [...found.values()] };
}

const fresh = (folder: string, base: string) => {
  git(folder, 'checkout', '-q', '-f', '--detach', base);
  git(folder, 'clean', '-ffdq'); // what the product ignores stays, such as its installed packages
};

const isReady = (s: Start, b: Batch) => (s.needs ?? []).every((n) => b.starts.some((x) => x.issue === n && passed(x)));

/** The product as this issue finds it: with everything of the same round that it needs. */
function stand(folder: string, s: Start, b: Batch): void {
  fresh(folder, b.base);
  for (const n of s.needs ?? []) {
    const x = b.starts.find((y) => y.issue === n)!;
    const { ticket } = readTicket(x.body);
    commitIssue(folder, { issue: x.issue, title: x.title, ticket, files: new Map(x.files), proofs: movedOf(x, ticket) });
  }
}

/** Something around the issues broke, such as a download. It says nothing about any of them, so the job ends red and runs again. */
export class Around extends Error {}

/** One broken issue must not take the others with it, so what breaks is written down and goes to the architect. */
async function each(b: Batch, open: (s: Start) => boolean, work: (s: Start) => Start | Promise<Start>, quiet = false): Promise<Batch> {
  const starts: Start[] = [];
  for (const s of b.starts) {
    if (!open(s)) {
      starts.push(s);
      continue;
    }
    try {
      starts.push(await work(s));
    } catch (e) {
      if (e instanceof Around) throw e;
      const { answer: _, files: __, ...rest } = s;
      starts.push({ ...rest, result: 'for-architect', why: [`it broke: ${(e as Error).message.slice(0, 2000)}`] });
    }
    const done = starts.at(-1)!;
    if (!quiet) console.log(`#${done.issue}: ${done.result}${done.why.length ? `, ${done.why.join('; ').slice(0, 300)}` : ''}`);
  }
  return { ...b, starts };
}

/** The reviews by script. The whole backlog passed them before the run, so a fault here is the architect's, not a rework. */
export const reviewAll = (folder: string, b: Batch): Promise<Batch> => each(b, (s) => s.result === 'open', (s) => {
  if (s.needs || s.under) return { ...s, result: 'reviewed' }; // what it changes may not be there yet
  fresh(folder, b.base);
  const done = review(folder, s);
  return done.result === 'open' ? { ...done, result: 'for-architect' } : done;
});

/**
 * The product with everything written so far has to keep its own rules before the coder is asked. Else every answer fails
 * for a fault it did not make, and the tries are paid for nothing (29 Dec 2026: 24 of 30). A round that only takes ready
 * answers of the architect may start, because they can be the repair.
 */
export function soundStart(folder: string, b: Batch): void {
  fresh(folder, b.base);
  const { lint } = openProduct(folder).config.commands;
  const ready = (s: Start) => existsSync(join(folder, solvedOf(readTicket(s.body).ticket.task ?? '?')));
  if (!lint || b.starts.every(ready)) return;
  install(folder);
  const changed = git(folder, 'diff', '--name-only', '--no-renames', 'origin/main', b.base);
  const { ok, log } = productCommand(folder, lint, 25, { CHANGED_FILES: changed });
  if (!ok) throw new Error(`the product with everything written so far breaks its own rules, so no answer could pass:\n${log.slice(-6000)}`);
}

/** A job may run for six hours. What is not asked by then is asked at the next try. */
const HOURS = 4.5;
const AGENT_MINUTES = 20;

/**
 * One try for every issue that still needs one. Holds the model's key and runs nothing. A used up free limit ends the try
 * for the issues of that level only: what the others finish goes on to the live product.
 */
export async function codeAll(folder: string, b: Batch, net: Net, spacing = 5000, last = true, now: () => number = Date.now): Promise<{ batch: Batch; quota: boolean }> {
  const used = new Set<number>();
  const end = now() + HOURS * 3_600_000;
  let asked = 0;
  const starts = b.starts.map((s): Start => (s.result === 'waiting-quota' ? { ...s, result: 'reviewed', why: [] } : s));
  fresh(folder, b.base);
  const open = starts.map((s, i) => ({ s, i })).filter(({ s }) => s.result === 'reviewed' && !s.answer && isReady(s, b));
  const worker = async (work: typeof open, until = end) => {
    for (let next = work.shift(); next; next = work.shift()) {
      if (now() > until) return;
      const { level } = next.s.counters;
      if (used.has(level)) {
        starts[next.i] = { ...next.s, result: 'waiting-quota', why: ['the limit of the model is used up'] };
        continue;
      }
      await net.wait(asked++ ? spacing : 0);
      const batch = await each({ ...b, starts: [next.s] }, () => true, (s) => {
        stand(folder, s, b); // the coder reads its files before the first answer is waited for, so workers may share the folder
        return codeStep(folder, s, net).catch((e: unknown) => {
          if (!(e instanceof ModelError)) throw e;
          return { ...s, why: [e.message] }; // no answer is no failed try: the next try asks again
        });
      });
      const done = batch.starts[0]!;
      if (done.result === 'waiting-quota') {
        console.log(`level ${level}: ${done.why.join(' ').replace(/\s+/g, ' ')}`);
        used.add(level);
      }
      starts[next.i] = done;
    }
  };
  // Google's agent uses so much of the limit of a minute that only one works at a time, for minutes on each issue. So it
  // waits until the quick models have nothing more to do in this round, or until the last try. It must not hold up the others.
  const quick: typeof open = [];
  const agent: typeof open = [];
  for (const one of open) {
    const done = (await each({ ...b, starts: [one.s] }, () => true, (s) => (stand(folder, s, b), withoutModel(folder, s) ?? s), true)).starts[0]!;
    if (done !== one.s) starts[one.i] = done;
    else (one.s.counters.level === 1 || net.claude ? quick : agent).push(one);
  }
  await Promise.all(Array.from({ length: net.claude ? 12 : 4 }, () => worker(quick)));
  const more = starts.some((s) => s.counters.level === 1 && s.result === 'reviewed' && s.answer);
  if (last || !more) await worker(agent, now() + AGENT_MINUTES * 60_000);
  return { batch: { ...b, starts }, quota: used.size > 0 };
}

/** What decides whether the packages have to be installed again. */
const PACKAGES = /(^|\/)(package(-lock)?\.json|requirements[^/]*\.txt|pyproject\.toml|uv\.lock)$/;

/** Every answer on its own in the product, with the quick tests. No key. */
export function testAll(folder: string, b: Batch, all: Batch = b): Promise<Batch> {
  let installed = false;
  return each(b, (s) => s.result === 'reviewed' && s.answer !== undefined, (s) => {
    stand(folder, s, all);
    for (const u of s.under ?? []) { // also under an answer kept from an earlier round
      const below = withoutModel(folder, { ...u, base: b.base, result: 'reviewed', why: [], failures: [], counters: s.counters });
      const under = below && applyStep(folder, below);
      if (under?.result === 'for-architect') return { ...s, result: 'for-architect', why: [`it builds on #${u.issue}, whose ready answer does not fit: ${under.why.join(' ')}`] };
    }
    const applied = applyStep(folder, { ...s, base: git(folder, 'rev-parse', 'HEAD') });
    if (!applied.files || applied.result === 'for-architect') return { ...applied, base: b.base };
    const own = applied.files.some(([p]) => PACKAGES.test(p));
    if (own) install(folder);
    else if (!installed) around(() => install(folder));
    installed = !own;
    return { ...noticed(folder, testStep(folder, applied)), base: b.base };
  });
}

/**
 * The check of an issue that passed is tried on purpose with small faults in the new code. Most often the coder wrote more
 * than the check asks, such as the next parts of a divided issue, so it is told which lines nothing asks for. When its
 * last answer is the same, the check may be weak, and the architect gets it.
 */
function noticed(folder: string, s: Start): Start {
  if (!passed(s) || s.divided || s.known) return s;
  const { tried, missed, weak } = breakIt(folder, s.base, readTicket(s.body).ticket);
  if (tried) s = { ...s, noticed: [tried - missed.length, tried] };
  if (tried) console.log(`#${s.issue}: the check noticed ${tried - missed.length} of ${tried} faults made on purpose${missed.length ? `; not noticed: ${missed.join('; ')}` : ''}`);
  if (!weak || s.solved) return s; // the architect wrote this answer and its check; for that one it is only a note
  const found = `noticed ${tried - missed.length} of ${tried} faults made on purpose in the new code`;
  const next = failed(s, `The tests pass, but the check only ${found}. So most of the code is not asked for by this issue. Leave out every function, branch and message that no case of the check reaches, also when the notes at its top describe them: other issues write them. A fault in these lines was not noticed:\n${missed.map((m) => `- ${m}`).join('\n')}`, s.files!.filter(([p]) => !isProof(p)));
  return next.result === 'for-architect' ? { ...next, why: [`the scenario check is too weak, or the coder writes too much: it ${found}`, ...missed.map((m) => `not noticed: ${m}`)] } : next;
}

function around(work: () => void): void {
  try {
    work();
  } catch (e) {
    throw new Around((e as Error).message);
  }
}

function install(folder: string): void {
  const command = openProduct(folder).config.commands.install;
  const done = command ? productCommand(folder, command) : { ok: true, log: '' };
  if (!done.ok) throw new Error(`the product does not install:\n${done.log}`);
}

/** What moves from its waiting place into the product: the checks, and the lists the architect finished. */
const movedOf = (s: Start, t: Ticket) => [...[...t.change, ...t.create].filter(isProof), ...(s.given ?? [])];
const passed = (s: Start) => s.result === 'passed' && s.files !== undefined;
/** With the browser tests of the product (`accessibility`, src/check.ts): until 31 Dec 2026 their faults first showed when a group went live. */
const GROUP: TestName[] = ['files', 'rules', 'unit', 'scenarios', 'accessibility', 'keys'];

/** It is right, but something it needs is not: its answer is kept for the next round, and no try is counted. A ready answer waits in the product anyway. */
function stays({ files = [], ...s }: Start, why = 'What it builds on is written again, so it has to pass once more.'): Start {
  return { ...s, result: 'reviewed', kept: true, last: s.solved || s.divided ? undefined : { files, failed: `${PASSED} ${why}` } };
}

/** So many answers are added at a time to those that passed together. */
const PORTION = 40;
/** Minutes that are left for writing down what was found. */
const RESERVE = 10;
/** The time of the job does not reach for one more test. */
class Over extends Error {}

/**
 * Everything that passed alone is tested together, a portion at a time on top of those that passed together already. A red
 * portion is halved until the issue that breaks it stands alone. While it is halved only the test that failed is asked;
 * what is left over then has to pass every test again.
 *
 * Checks can disturb each other, and then a red test says nothing about an issue (29 Dec 2026: ten answers were written again
 * for money). So a red portion is asked once more unchanged, and an issue is blamed only when it is red twice with it and
 * green without it. Browser tests that are red before any answer is added say nothing about them, so this round goes on
 * without them; the landing stops at them and tells the architect. Issues that go live as one are added, halved and blamed as one. `left` tells the minutes of this job; what is not decided in time stays for the next round. `save` gets
 * the result after every portion, because a job can end in the middle.
 */
export function testGroup(folder: string, b: Batch, left: () => number = () => Infinity, save: (b: Batch) => void = () => {}, portion = PORTION, tests: readonly TestName[] = GROUP): Batch {
  const why = new Map<number, string>();
  const unclear = new Map<number, string>();
  let longest = { minutes: 0, size: 1 };
  const run = (list: Start[], names: readonly TestName[]): { text: string; names: TestName[] } | undefined => {
    // A larger group takes longer, so the next test is given more than the longest one took.
    if (left() < RESERVE + 1.25 * longest.minutes * Math.max(1, list.length / longest.size)) throw new Over();
    const from = left();
    fresh(folder, b.base);
    for (const s of list) {
      const { ticket } = readTicket(s.body);
      commitIssue(folder, { issue: s.issue, title: s.title, ticket, files: new Map(s.files), proofs: movedOf(s, ticket) });
    }
    around(() => install(folder));
    const began = Date.now();
    const results = testsOf(folder, b.base, unite(list.map((s) => readTicket(s.body).ticket)), names, undefined, undefined, GROUP_MINUTES);
    const text = failureText(results);
    const red = results.filter((r) => r.result === 'failed').map((r) => r.name);
    console.log(`${list.length} issues together, ${names.join(', ')}: ${text ? `red in ${red.join(', ')}` : 'green'} after ${Math.round((Date.now() - began) / 1000)} s`);
    const minutes = Number.isFinite(from) ? from - left() : 0;
    if (minutes > longest.minutes) longest = { minutes, size: Math.max(1, list.length) };
    return text ? { text, names: red } : undefined;
  };
  /** What is added or left out as one, in an order in which each stands after what it needs. */
  const lots = (list: Start[]): Start[][] => (list.some((s) => s.with) ? units(list, (n) => { const s = list.find((x) => x.issue === n)!; return [...below(s), ...(s.with ?? [])]; }) : list.map((s) => [s]));
  // Without what it needs and what goes live with it an issue cannot be judged: it goes on in the next round.
  const complete = (good: Start[], more: Start[]): Start[] => {
    for (let size = -1; size !== more.length;) {
      size = more.length;
      more = more.filter((s) => [...below(s), ...(s.with ?? [])].every((n) => good.some((x) => x.issue === n) || more.some((x) => x.issue === n)));
    }
    return more;
  };
  const disturbed = (what: string, text: string) => console.log(`::warning title=Checks disturb each other::${what}, so no issue is blamed. ${text.replace(/\s+/g, ' ').slice(0, 600)}`);
  /** `lot` is red on top of `good`. Is it really its fault? */
  const judge = (good: Start[], lot: Start[], names: readonly TestName[], text: string): Start[] => {
    const one = lot.map((s) => `#${s.issue}`).join(' with ');
    const again = run([...good, ...lot], names);
    if (!again) {
      disturbed(`${one} was red and then green without a change`, text);
      return [...good, ...lot];
    }
    const began = Date.now();
    const without = run(good, again.names);
    // A command that is almost too slow without it says nothing about it either.
    const slow = again.text.includes(NOT_ENDED) && Date.now() - began > (GROUP_MINUTES / 2) * 60_000;
    if (without || slow) {
      disturbed(slow ? `the tests of the group take too long with ${one}, and almost without it` : `the group is red without ${one} too`, (without ?? again).text);
      for (const s of lot) unclear.set(s.issue, 'The group was red without it too, so it has to pass once more.');
    } else for (const s of lot) why.set(s.issue, lot.length > 1 ? `(${one}, which go live as one)\n${again.text}` : again.text);
    return good;
  };
  /** `known`: these are red together, so they are not asked again. */
  const accept = (good: Start[], more: Start[], names: readonly TestName[], known?: string): Start[] => {
    const all = more.length;
    more = complete(good, more);
    if (!more.length) return good;
    const fault = (more.length === all ? known : undefined) ?? run([...good, ...more], names)?.text;
    if (!fault) return [...good, ...more];
    const parts = lots(more);
    if (parts.length === 1) return judge(good, more, names, fault);
    const half = parts.slice(0, Math.ceil(parts.length / 2)).flat();
    const first = accept(good, half, names);
    // The first half is right as a whole, so the fault is in the second one. One alone is asked, for its own words.
    const rest = parts.slice(Math.ceil(parts.length / 2));
    return accept(first, rest.flat(), names, first.length === good.length + half.length && rest.length > 1 ? fault : undefined);
  };
  let good: Start[] = [];
  const result = (): Batch => {
    const together = new Set(good.map((s) => s.issue));
    return {
      ...b, starts: b.starts.map((s): Start => {
        const fault = why.get(s.issue);
        if (!fault && passed(s)) return together.has(s.issue) ? { ...s, together: true } : stays(s, unclear.get(s.issue) ?? (below(s).some((n) => why.has(n)) ? undefined : lacks(s) ?? 'The time for testing it together with the others was over, so it has to pass once more.'));
        if (!fault) return s;
        const { counters, state } = countFailure(s.counters);
        return { ...s, counters, result: state === 'working' ? 'reviewed' : 'for-architect', why: [`It passed alone and broke the product together with the others:\n${fault}`] };
      }),
    };
  };
  const waiting = b.starts.filter(passed);
  const lacks = (s: Start): string | undefined => {
    const others = (s.with ?? []).filter((n) => why.has(n) || unclear.has(n) || !waiting.some((x) => x.issue === n));
    return others.length ? `It goes live as one with ${others.map((n) => `#${n}`).join(', ')}, which did not pass in this round, so it has to pass once more.` : undefined;
  };
  const portions: Start[][] = [];
  for (const lot of lots(waiting)) {
    if (portions.length && portions.at(-1)!.length + lot.length <= portion) portions.at(-1)!.push(...lot);
    else portions.push([...lot]);
  }
  let asked = tests;
  try {
    for (const some of portions) {
      // Each one stands after what it needs, so a portion only needs what is before it.
      let more = complete(good, some);
      while (more.length) {
        const first = run([...good, ...more], asked);
        const red = first && run([...good, ...more], first.names);
        const before = red && !good.length && red.names.join() === 'accessibility' ? run([], red.names) : undefined;
        if (before) {
          disturbed('the browser tests are red before any answer is added, and this round goes on without them', before.text);
          asked = asked.filter((n) => n !== 'accessibility');
          continue;
        }
        if (first && !red) disturbed(`${good.length + more.length} issues were red and then green without a change`, first.text);
        const sure = red ? accept(good, more, red.names, red.text) : [...good, ...more];
        const all = sure.length === good.length + more.length; // also when they were red and are green now: the pull request asks once more
        more = all ? [] : sure.slice(good.length);
        if (all) good = sure;
      }
      save(result());
    }
  } catch (e) {
    if (!(e instanceof Over)) throw e;
    console.log(`::warning title=Test together::The time was over with ${good.length} of ${waiting.length} answers tested together. The others are kept and tested in the next round.`);
  }
  return result();
}

/** Why a script may not take this change from a cheap model: rules, workflows, settings and existing tests are written by the architect. */
async function architects(a: App, repo: string, commit: string): Promise<string[]> {
  const { config } = await settings(a, 'main');
  const { changes } = changesOf(repo, `${commit}^`, commit);
  const text = (path: string, ref: string) => (has(repo, ref) && git(repo, 'ls-tree', ref, '--', path) ? git(repo, 'show', `${ref}:${path}`) : undefined);
  const packages = Object.fromEntries(changes.filter((c) => /(^|\/)package\.json$/.test(c.path)).map((c) => [c.path, { before: text(c.path, `${commit}^`), after: text(c.path, commit) }]));
  const licences = await licenceReasons(changes, async (path, when) => text(path, when === 'before' ? `${commit}^` : commit));
  return [...classify(changes, config, packages).reasons.filter((r) => !r.startsWith('stored data format')), ...licences];
}

/** Does this issue change stored data or what makes it? */
export async function storesData(a: App): Promise<(t: Ticket) => boolean> {
  const { config, design } = await settings(a, 'main');
  if (nobodyHasIt(config)) return () => false;
  return (t) => [...writesOf(t)].some((f) => design.storedData.some((d) => inside(f, d) || inside(d, f)) || config.dataPaths.some((p) => matches(f, p)));
}

/** Writes the results down: one commit for each issue that passed, and the word on the issue for every other. Holds the app's key. */
export async function closeRound(a: App, repo: string, b: Batch): Promise<{ written: number[]; left: number[] }> {
  fetchAll(repo);
  if (!has(repo, b.base)) git(repo, 'fetch', '-q', 'origin', BASE);
  // Meanwhile an earlier round went live. What came back from there is no ground to stand on.
  const still = new Set(writtenOn(repo).map((w) => w.issue));
  const back: Written[] = [];
  for (const w of writtenOn(repo, b.base)) if (!still.has(w.issue) && !isDone(await a.gh.getIssue(w.issue))) back.push(w);
  const lost = (t: Ticket) => back.some((w) => t.blockedBy.includes(w.issue) || [...writesOf(t)].some((f) => !isSteps(f) && w.files.includes(f)));
  const written: number[] = [];
  const own: Written[] = [];
  const left: number[] = [];
  replay(repo, b.base, []);
  for (const one of b.starts) {
    const { ticket } = readTicket(one.body);
    // Without the word of the joint test nothing counts as finished (29 Dec 2026: its job ran out of time, and 167 answers were saved untested).
    const s = !passed(one) ? one : lost(ticket) || !below(one).every((n) => written.includes(n)) ? stays(one) : one.together ? one : stays(one, 'It was not tested together with the others, so it has to pass once more.');
    const issue = await a.gh.getIssue(s.issue);
    if (issue.body !== s.body || isDone(issue)) {
      left.push(s.issue); // the architect changed it meanwhile
      continue;
    }
    /** Not finished in this round. The last try is kept once, so that the next one repairs it and does not start anew. */
    const goesOn = async (state: 'waiting-quota' | 'working') => {
      left.push(s.issue);
      const { fixTries } = readCounters(await a.gh.listComments(s.issue), a.login);
      if (s.last?.files.length && (s.kept || s.counters.fixTries !== fixTries)) {
        const before = git(repo, 'rev-parse', 'HEAD');
        const commit = commitIssue(repo, { issue: s.issue, title: s.title, ticket, files: new Map(s.last.files), proofs: movedOf(s, ticket) });
        push(repo, `refs/line/left/${s.issue}`, commit);
        git(repo, 'checkout', '-q', '-f', '--detach', before);
        const failed: Failed = { head: commit, level: s.failures.at(-1)?.level ?? s.counters.level };
        await a.gh.addComment(s.issue, `<!-- assembly-line:failed ${JSON.stringify(failed)} -->\n**${state === 'working' ? 'The next round goes on with it' : 'The limit of the model is used up'}**\n${s.last.failed}`.slice(0, 60_000));
      }
      await mark(a, issue, state, s.counters);
    };
    const note = async (state: 'working' | 'for-architect', why: string[], head = '') => {
      left.push(s.issue);
      const tried = s.failures.map((f) => ({ ...f, files: new Map(f.files) }));
      await a.gh.addComment(s.issue, `${head}**${state === 'working' ? 'It is written again' : 'For the architect'}**\n${why.map((w) => `- ${w}`).join('\n')}${tried.length && state !== 'working' ? `\n\n${handover(tried)}` : ''}`.slice(0, 60_000));
      await mark(a, issue, state, s.counters);
    };
    if (!s.files) {
      if (s.result === 'for-architect') await note('for-architect', s.why);
      else await goesOn(s.result === 'waiting-quota' ? 'waiting-quota' : 'working');
      continue;
    }
    const before = git(repo, 'rev-parse', 'HEAD');
    const commit = commitIssue(repo, { issue: s.issue, title: s.title, ticket, files: new Map(s.files), proofs: movedOf(s, ticket), together: passed(s), ...(s.merged ? { ready: solvedOf(ticket.task!) } : {}) });
    if (passed(s)) {
      // What a script divided by the architect's plan holds no line of a model, nor do files that are Claude's to the letter.
      const at = (ref: string, f: string) => (git(repo, 'ls-tree', ref, '--', f) ? git(repo, 'show', `${ref}:${f}`) : undefined);
      const claudes = s.solved && [...s.files].every(([f, text]) => text.trimEnd() === (s.merged?.find(([p]) => p === f)?.[1] ?? at(b.base, `${solvedOf(ticket.task ?? '?')}/${f}`))?.trimEnd());
      const mine = s.divided || claudes ? [] : await architects(a, repo, commit);
      if (!mine.length) {
        written.push(s.issue);
        own.push({ issue: s.issue, commit, files: git(repo, 'diff', '--name-only', '--no-renames', '-z', `${commit}^`, commit).split('\0').filter(Boolean) });
        continue;
      }
      await note('for-architect', mine.map((r) => `a coder may not change this, the architect does: ${r}`));
    } else {
      // The next round repairs this text, so it stays reachable.
      push(repo, `refs/line/left/${s.issue}`, commit);
      const failed: Failed = { head: commit, level: s.counters.level };
      if (s.result === 'for-architect') await note('for-architect', s.why);
      else await note('working', s.why, `<!-- assembly-line:failed ${JSON.stringify(failed)} -->\n`);
    }
    git(repo, 'checkout', '-q', '-f', '--detach', before);
  }
  // First the commits, then the labels: a run that breaks between the two finds everything on the branch.
  const head = git(repo, 'rev-parse', 'HEAD');
  const startOf = (n: number) => b.starts.find((s) => s.issue === n)!;
  // One of them may have been refused here, after the joint test. Then the others do not stay either.
  const alone = own.filter((w) => startOf(w.issue).with?.some((n) => !written.includes(n)));
  const { gone } = moveBuild(repo, () => {
    if (!alone.length && git(repo, 'rev-parse', `origin/${BUILD}`) === b.base) return { head, gone: [] as Written[] };
    // The branch moved, so these commits go on top of what stands there now, and nothing stays without what it needs.
    const gone: Written[] = [...alone];
    for (;;) {
      const done = replay(repo, `origin/${BUILD}`, own.filter((w) => !gone.includes(w)));
      gone.push(...done.left);
      const more = own.filter((w) => !gone.includes(w) && [...below(startOf(w.issue)), ...(startOf(w.issue).with ?? [])].some((n) => gone.some((g) => g.issue === n)));
      if (!more.length) return { head: done.head, gone };
      gone.push(...more);
    }
  });
  for (const s of b.starts.filter((x) => written.includes(x.issue))) {
    const w = gone.find((x) => x.issue === s.issue);
    if (w) {
      push(repo, `refs/line/left/${s.issue}`, w.commit);
      written.splice(written.indexOf(s.issue), 1);
      left.push(s.issue);
      if (alone.length && s.files) {
        const failed: Failed = { head: w.commit, level: s.counters.level };
        await a.gh.addComment(s.issue, `<!-- assembly-line:failed ${JSON.stringify(failed)} -->\n**It is tested again**\n${PASSED} An issue that goes live as one with it, or with one it stands on, was refused, so it has to pass once more. No model is asked.`);
      }
    }
    const issue = await a.gh.getIssue(s.issue);
    if (!isDone(issue)) await mark(a, issue, w ? 'working' : 'written', s.counters);
  }
  return { written, left };
}

/**
 * A round of an earlier run that was cut off after its coder was asked: GitHub ends a job after six hours, and a person can
 * stop a run. Only the last run that chose issues counts, because it took over from the one before.
 */
export async function lostRound(a: App): Promise<{ run: number; round: string } | undefined> {
  const mine = Number(a.run.split('/').at(-1));
  const { workflow_id } = await a.actions<{ workflow_id: number }>('GET', `/actions/runs/${mine}`);
  const { workflow_runs: runs } = await a.actions<{ workflow_runs: { id: number; status: string }[] }>('GET', `/actions/workflows/${workflow_id}/runs?per_page=20`);
  for (const run of runs.filter((r) => r.id < mine && r.status === 'completed').sort((x, y) => y.id - x.id)) {
    const jobs = await all<{ name: string; conclusion: string | null }>(a.actions, `/actions/runs/${run.id}/jobs`, (p) => (p as { jobs: { name: string; conclusion: string | null }[] }).jobs);
    const ended = (name: RegExp, how: (c: string | null) => boolean) => new Set(jobs.flatMap((j) => (name.test(j.name) && how(j.conclusion) ? [/^Round (\d+) /.exec(j.name)![1]!] : [])));
    const saved = ended(/^Round \d+ \/ Save$/, (c) => c === 'success');
    const asked = ended(/^Round \d+ \/ Try \d+ \/ Write$/, (c) => c !== 'skipped');
    const lost = [...asked].filter((r) => !saved.has(r)).sort((x, y) => Number(y) - Number(x))[0];
    if (lost) return { run: run.id, round: lost.padStart(2, '0') };
    if (ended(/^Round \d+ \/ Choose$/, (c) => c === 'success').size) return undefined;
  }
  return undefined;
}

/**
 * Takes over what a cut-off round had finished. Its answers were not tested together, and this job runs nothing of the
 * product, so they are kept: the next round tests them again without asking a model.
 */
export async function takeOver(a: App, repo: string, b: Batch): Promise<number[]> {
  fetchAll(repo);
  const safe = new Set(writtenOn(repo).map((w) => w.issue)); // it was cut off while it saved
  const starts = b.starts.filter((s) => !safe.has(s.issue));
  await closeRound(a, repo, { ...b, starts: starts.map((s) => (passed(s) ? stays(s, 'Its round was cut off, so it has to pass once more.') : s)) });
  return starts.filter(passed).map((s) => s.issue);
}

/** The end of the run: everything is closed, or it says what is still open. */
export async function report(a: App, repo: string, wanted: number[]): Promise<{ done: number; open: { issue: number; why: string }[] }> {
  const at = new Map((await a.gh.listTickets()).map((i) => [i.number, i]));
  const open = wanted.filter((n) => !at.has(n) || !isDone(at.get(n)!)).map((n) => ({ issue: n, why: at.has(n) ? (stateOf(at.get(n)!.labels) ?? 'no state') : 'no issue of the line' }));
  fetchAll(repo);
  // An issue of another part may be written there and not live yet.
  if (!open.length && writtenOn(repo).every((w) => at.has(w.issue) && isDone(at.get(w.issue)!))) drop(repo, BUILD);
  return { done: wanted.length - open.length, open };
}

