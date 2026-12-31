import { merge3 } from './merge3.js';
import { nobodyHasIt } from './released.js';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';
import { changesOf, failureText, productCommand, QUICK, runTests, type TestName, type TestResult } from './check.js';
import { codeWithAgent } from './coder-agent.js';
import { code, coderFiles, question, type Files, type Tried, type Work } from './coder.js';
import { touchesData } from './check-data.js';
import { isLater } from './check/files.js';
import { loadConfig, type Config } from './config.js';
import { inside } from './design.js';
import { countFailure, type Failure } from './fix.js';
import { ModelError, QuotaError, spend, type Net } from './model.js';
import { helpers, neighbours } from './neighbours.js';
import { agreedOf } from './plan.js';
import { filesFor, git, listOf, openProduct, sizeIn, type Product } from './product.js';
import { architecturalReview } from './review/architectural.js';
import { formalReview } from './review/formal.js';
import { changeOf, isHelper, isList, isOurs, isProof, isSteps, joinSteps, placeProof, runProof, waitingOf } from './review/proof.js';
import { checkReview, sizeReview, TRUE_ALREADY } from './review/technical.js';
import { rework } from './rework.js';
import { emptyCounters, type Counters } from './state.js';
import { parseTicket, readTicket, type Ticket } from './ticket/format.js';

/**
 * The state of one start. It travels from job to job as a file, because the job that holds the model key runs no code
 * of the product, and the job that runs it holds no key.
 */
export interface Start {
  issue: number;
  title: string;
  body: string;
  /** commit of the main branch this start works on */
  base: string;
  counters: Counters;
  /** characters of the checks the coder reads; they tell best whether it will pass (src/question.ts) */
  check?: number;
  /** characters of the programs that several checks share (folders named worlds); the rule about size leaves them out */
  helpers?: number;
  last?: { files: [string, string][]; failed: string };
  failures: { level: Failure['level']; failed: string; files: [string, string][] }[];
  /** an answer not yet tested */
  answer?: [string, string][];
  /** the answer was made by tools/divide.py: its text is the old one and only its form is made */
  divided?: true;
  /** issues of the same round that Claude answered too and that this answer needs, in their order; it is tested on top of them */
  under?: Pick<Start, 'issue' | 'title' | 'body'>[];
  /** issues of the same round it needs, in their order: it is written and tested on top of them, as soon as they passed */
  needs?: number[];
  /** open issues that only pass together with it: without them it is neither finished nor blamed */
  with?: number[];
  /** faults made on purpose in the new code: how many its check noticed, and how many were made */
  noticed?: [number, number];
  /** it passed the tests together with the others of the round */
  together?: true;
  /** this answer passed in an earlier round */
  known?: true;
  /** it passed, but not what it needs; its answer is kept although no try failed */
  kept?: true;
  /** the answer is Claude's own from `.assembly/solved/`: its imports stand where they stand for a reason */
  solved?: true;
  /** files of a ready answer into which newer changes of other issues were taken */
  merged?: [string, string][];
  /** an answer without a model was tried in this round: a division by script, or the files of level 3 */
  given3?: true;
  /** lists the architect has finished; they move from their waiting place into the product, as the checks do */
  given?: string[];
  /** the tested files, ready for the publisher */
  files?: [string, string][];
  result: 'open' | 'reviewed' | 'reworked' | 'passed' | 'for-architect' | 'waiting-quota';
  /** what the architect or the next rework has to know */
  why: string[];
}

/** Where the architect's file for this issue waits in the product. */
const waits = (folder: string, t: Ticket) => (path: string) => waitingOf(path, t.task, (p) => existsSync(join(folder, p)));

/**
 * A list of facts, such as official codes and names, is never written by a model: it would invent some. The architect
 * takes it from its source, and it waits next to the checks.
 */
const givenOf = (folder: string, t: Ticket): string[] => [...t.change, ...t.create].filter((f) => isList(f) && existsSync(join(folder, waits(folder, t)(f))));

/** The lists of steps whose new lines the architect wrote, as they are after this issue. A script adds the lines (applyStep). */
function linedOf(folder: string, t: Ticket): [string, string][] {
  return [...t.change, ...t.create].filter(isSteps).flatMap((f): [string, string][] => {
    const from = join(folder, waits(folder, t)(changeOf(f)!));
    if (!existsSync(from)) return [];
    return [[f, joinSteps(existsSync(join(folder, f)) ? readFileSync(join(folder, f), 'utf8') : '', readFileSync(from, 'utf8'))]];
  });
}

/** What the coder of this issue does not write although the issue names it. */
const finishedOf = (folder: string, t: Ticket): string[] => [...givenOf(folder, t), ...linedOf(folder, t).map(([f]) => f)];

const work = (p: Product, s: Start, ticket: Ticket, given: string[]): Work => ({
  ticket, context: p.context, given: [...given, ...linedOf(p.folder, ticket).map(([f]) => f)],
  files: new Map([...filesFor(p, ticket, waits(p.folder, ticket)), ...linedOf(p.folder, ticket), ...given.map((f): [string, string] => [f, listOf(p.folder, f, waits(p.folder, ticket)(f), s.counters.level > 1)])]),
  ...(s.last ? { last: { files: new Map(s.last.files), failed: s.last.failed } } : {}),
});

/** The three reviews by script. No key, no model. */
export function review(folder: string, s: Start): Start {
  const p = openProduct(folder);
  const formal = formalReview(s.body, p.facts, p.config.data?.sourcePaths);
  const ticket = formal.ticket!;
  const answered = !!ticket.task && existsSync(join(folder, solvedOf(ticket.task)));
  const faults = [...formal.failures, ...(answered ? [] : sizeReview(ticket, sizeIn(folder), p.design.generated, (f) => existsSync(join(folder, waits(folder, ticket)(f))))), ...architecturalReview(ticket, p.design)];
  // The architect's files are not part of what a coder may be asked to do.
  if (faults.length) return { ...s, result: 'open', why: faults };
  const ours = [...[...ticket.change, ...ticket.create].filter((f) => isOurs(f)), ...ticket.remove.filter((f) => isOurs(f, true))];
  if (ours.length) return { ...s, result: 'for-architect', why: ours.map((f) => `no coder may write ${f}: Claude does, and the owner merges`) };
  if (p.config.commands.install) {
    const installed = productCommand(folder, p.config.commands.install);
    if (!installed.ok) throw new Error(`the product does not install:\n${installed.log}`);
  }
  let red = false;
  let checks = checkReview(ticket, (path) => {
    const text = placeProof(folder, path, ticket.task);
    if (text === undefined) return undefined;
    const run = runProof(folder, path, { PYTHONPATH: resolve(folder) });
    red ||= run.crashed || run.cases.some((c) => c.result !== 'ok');
    return { text, run };
  }, !answered);
  // An earlier part of a divided issue may have done the work of a later one. Then nobody is asked, and the tests decide.
  if (isLater(ticket.goal)) {
    checks = checks.filter((c) => !c.endsWith(TRUE_ALREADY));
    const own = coderFiles(ticket, finishedOf(folder, ticket)).map((f): [string, string] => [f, existsSync(join(folder, f)) ? readFileSync(join(folder, f), 'utf8') : '']);
    if (!checks.length && !red && !answered && own.length && own.every(([, text]) => text.trim())) return { ...s, result: 'reviewed', why: [], last: { files: own, failed: `${PASSED} An earlier part did the work of this one.` } };
  }
  return checks.length ? { ...s, result: 'for-architect', why: checks } : { ...s, result: 'reviewed', why: [] };
}

/** One rework by the cheap model. The changed issue starts again at the formal review. */
export async function reworkStep(folder: string, s: Start, net: Net): Promise<Start> {
  const p = openProduct(folder);
  const names = [...p.design.modules.map((m) => `module ${m.name}: ${m.paths.join(', ')}`), ...Object.entries(p.design.uses).flatMap(([kind, all]) => all.map((n) => `${kind}: ${n}`))];
  try {
    const done = await rework(s.body, s.why, names, net);
    const counters = { ...spend(s.counters, done), reworks: s.counters.reworks + 1 };
    return done.body ? { ...s, counters, body: done.body, result: 'reworked', why: [] } : { ...s, counters, result: 'open', why: [...s.why, `The rework was refused: ${done.refused}`] };
  } catch (e) {
    if (e instanceof QuotaError) return { ...s, result: 'waiting-quota', why: [] };
    throw e;
  }
}

const AFTER = '\n\nThe answer after it ';

/** How far a try is from done, from the text of its faults: a failed case counts one, a fault of a rule a half. */
export function distance(failed: string): number {
  const count = (what: RegExp) => [...failed.matchAll(what)].length;
  const broken = /did not run to its end|syntax-error|^\[files\]/m.test(failed) ? 50 : 0;
  return broken + count(/^FAILED /gm) + (count(/^\S+, line \d+: |^ +--> |error TS\d+/gm) || (failed.includes('[rules]') ? 1 : 0)) / 2;
}

/** The best try so far is the one that is repaired. A repair that made more wrong than right is thrown away, and the next one hears of it. */
export function keepBest(last: Start['last'], reason: string, files: [string, string][]): NonNullable<Start['last']> {
  if (!last?.files.length) return { files, failed: reason };
  const own = last.failed.split(AFTER)[0]!;
  if (!files.length) return { files: last.files, failed: `${own}${AFTER}could not be used: ${reason}` };
  if (distance(reason) <= distance(own)) return { files, failed: reason };
  return { files: last.files, failed: `${own}${AFTER}was worse and is thrown away. Do not repeat it. It failed with:\n${reason.slice(0, 1500)}` };
}

export function failed(s: Start, reason: string, files: [string, string][]): Start {
  if (s.solved) {
    const { answer: _a, files: _f, divided: _d, solved: _s, ...own } = s;
    return { ...own, result: 'for-architect', why: [`Claude's own answer in ${solvedOf(parseTicket(s.body).task ?? '?')} failed: ${reason}`] }; // no model repairs it
  }
  if (!coderFiles(parseTicket(s.body), s.given).length) { // no coder writes anything here, so the next try would be the same
    const { answer: _a, files: _f, ...own } = s;
    return { ...own, result: 'for-architect', why: [`No coder writes a file of this issue, so its text, its lists or its check are wrong: ${reason}`] };
  }
  const { counters, state } = countFailure(s.counters);
  const { answer: _, files: __, divided: ___, solved: ____, ...rest } = s;
  const last = keepBest(s.last, reason, files);
  return { ...rest, counters, last, failures: [...s.failures, { level: s.counters.level, failed: reason, files }], result: state === 'working' ? 'reviewed' : 'for-architect', why: state === 'working' ? [] : [s.counters.coder ? 'its three answers are used. The issue comes back only changed' : 'every try of the first two levels is used'] };
}

const tool = (name: string) => new URL(`../../tools/${name}`, import.meta.url).pathname;

/**
 * A Python file is divided without a model when the architect agreed which names move (tools/divide.py). Nothing of the
 * product runs. Undefined when it cannot be done this way: then a model gets the issue, with the same agreed names.
 */
export function divideByScript(folder: string, ticket: Ticket): Files | undefined {
  const [old] = ticket.divide;
  const parts = coderFiles(ticket).filter((f) => f !== old);
  if (!old?.endsWith('.py') || !parts.every((f) => ticket.create.includes(f) && f.endsWith('.py') && existsSync(join(folder, agreedOf(f))))) return undefined;
  const done = spawnSync('python3', ['-I', tool('divide.py'), old, ...parts], { cwd: folder, encoding: 'utf8', maxBuffer: 1 << 26 });
  if (done.status === 0) return new Map(Object.entries(JSON.parse(done.stdout) as Record<string, string>));
  console.log(`${old} is not divided by the script: ${(done.stderr || String(done.error ?? '')).trim()}`);
  return undefined;
}

/** Where the files wait that Claude wrote for an issue at level 3 (LIFECYCLE.md, step 3): the line tests and lands them like any answer. */
export const solvedOf = (task: string): string => `.assembly/solved/${task}`;

/** The first words about an answer that was right while something it needs was not. */
export const PASSED = 'This answer passed its tests.';

/** The version of a file on which Claude wrote its ready answer: the one that stood there when the answer was saved last. */
export function writtenOnto(folder: string, task: string, file: string): { commit: string; text: string } | undefined {
  const commit = git(folder, 'log', '-1', '--format=%H', '--', `${solvedOf(task)}/${file}`).trim();
  return commit && git(folder, 'ls-tree', commit, '--', file) ? { commit, text: execFileSync('git', ['-C', folder, 'show', `${commit}:${file}`], { encoding: 'utf8', maxBuffer: 1 << 28 }) } : undefined;
}

/**
 * A ready answer holds whole files, and other issues may have changed them since it was written. So only its own change
 * goes in. Where both changed the same place nothing is tested: the architect gets the file and the issues.
 */
function broughtUp(folder: string, s: Start): Start {
  const task = parseTicket(s.body).task;
  if (!s.solved || !task) return s;
  const merged: [string, string][] = [];
  const clash: string[] = [];
  const answer = s.answer!.map(([path, text]): [string, string] => {
    const before = writtenOnto(folder, task, path);
    if (!before || !existsSync(join(folder, path))) return [path, text];
    const now = readFileSync(join(folder, path), 'utf8');
    const both = merge3(before.text, now, text);
    if (both === undefined) clash.push(`${path} was changed at the same place after ${solvedOf(task)} was written, by: ${git(folder, 'log', '--format=%s', `${before.commit}..HEAD`, '--', path).trim().split('\n').join('; ')}`);
    else if (both !== text) merged.push([path, both]);
    return [path, both ?? text];
  });
  if (clash.length) return { ...s, result: 'for-architect', why: [...clash, 'The answer was not tested. Bring it in line with the file of today.'] };
  return merged.length ? { ...s, answer, merged } : s;
}

/** An answer that needs no model, tried first in every round. The free limits are not touched. */
export function withoutModel(folder: string, s: Start): Start | undefined {
  if (s.given3) return undefined;
  const ticket = parseTicket(s.body);
  const given = givenOf(folder, ticket);
  if (given.length) s = { ...s, given };
  const place = ticket.task ? join(folder, solvedOf(ticket.task)) : '';
  if (s.last?.failed.includes(PASSED) && !(place && existsSync(place))) return { ...s, answer: s.last.files, last: undefined, given3: true, known: true };
  if (place && existsSync(place)) {
    const answer = coderFiles(ticket, finishedOf(folder, ticket)).filter((f) => existsSync(join(place, f))).map((f): [string, string] => [f, readFileSync(join(place, f), 'utf8')]);
    if (answer.length) return { ...s, answer, solved: true, given3: true, ...(ticket.divide.length ? { divided: true as const } : {}) };
  }
  const parts = divideByScript(folder, ticket);
  return parts ? { ...s, answer: [...parts], divided: true, given3: true } : undefined;
}

/** The functions in the coder's own files that may hardly grow any more. Only a help: without it the try goes on. */
export function fullFunctions(w: Work): string[] {
  const texts = coderFiles(w.ticket, w.given).filter((f) => f.endsWith('.py')).flatMap((f) => { const text = w.last?.files.get(f) ?? w.files.get(f); return text ? [[f, text]] : []; });
  if (!texts.length) return [];
  const done = spawnSync('python3', ['-I', tool('limits.py')], { input: JSON.stringify(Object.fromEntries(texts)), encoding: 'utf8', maxBuffer: 1 << 24 });
  return done.status === 0 ? (JSON.parse(done.stdout) as string[]).slice(0, 12) : [];
}

/**
 * The columns of the lists that the issue and its checks name, by folder or by file. A check often builds such a list
 * itself, and a coder who does not see the columns makes them up (KPI-005, 27 Dec 2026). The architect's waiting lists
 * and the samples of the checks are left out.
 */
export function listsNamed(folder: string, texts: string[]): string[] {
  const words = new Set(texts.join('\n').match(/[\w-]{3,}/g));
  const all = git(folder, 'ls-files', '-z', '--', '*.csv').split('\0').filter((f) => f && !/^\.assembly\/|\/(samples|proof)\//.test(f));
  const parts = new Set(all.filter((f) => basename(f).startsWith('_')).map(dirname)); // a list kept in parts, one file for each source
  const first = new Map<string, string>(); // one file stands for its folder
  for (const path of all) {
    const name = parts.has(dirname(path)) ? basename(dirname(path)) : basename(path, '.csv');
    if (words.has(name) && !first.has(name)) first.set(name, path);
  }
  return [...first.values()].slice(0, 8).map((path) => `--- ${path}\n${readFileSync(join(folder, path), 'utf8').split('\n').slice(0, 2).map((l) => l.slice(0, 600)).join('\n')}`);
}

/** All that the coder is told of an issue. */
function workOf(p: Product, s: Start, ticket: Ticket, given: string[]): Work {
  const w = work(p, s, ticket, given);
  w.full = fullFunctions(w);
  const told = [s.body, ...[...w.files].filter(([f]) => isProof(f) || f.startsWith('.assembly/')).map(([, text]) => text)];
  w.lists = listsNamed(p.folder, told);
  w.around = neighbours(p.folder, told, new Map([...w.files, ...(w.last?.files ?? [])]), coderFiles(ticket, w.given), ticket.remove);
  w.helpers = helpers(p.folder, w.files);
  return w;
}

/** Characters of the checks that the coder reads. */
const lengthOf = (w: Work, helpers: boolean): number => [...w.files].filter(([f]) => isProof(f) && isHelper(f) === helpers).reduce((sum, [, text]) => sum + text.length, 0);
export const checkLength = (w: Work): number => lengthOf(w, false);

/** The first question of an issue as the coder gets it, for the one who prepares it (src/question.ts). */
export function firstQuestion(folder: string, body: string): { text: string; work: Work } {
  const p = openProduct(folder);
  const ticket = parseTicket(body);
  const w = workOf(p, { body, counters: emptyCounters() } as Start, ticket, givenOf(folder, ticket));
  return { text: question(w, 'none').input, work: w };
}

/** One try of the coder. Holds the model key and runs nothing. */
export async function codeStep(folder: string, s: Start, net: Net): Promise<Start> {
  const p = openProduct(folder);
  const ticket = parseTicket(s.body);
  const given = givenOf(folder, ticket);
  if (given.length) s = { ...s, given };
  if (!coderFiles(ticket, finishedOf(folder, ticket)).length) return { ...s, answer: [] };
  const made = withoutModel(folder, s);
  if (made) return made;
  let tried: Tried;
  const w = workOf(p, s, ticket, given);
  s = { ...s, check: checkLength(w), helpers: lengthOf(w, true) };
  try {
    tried = s.counters.level === 1 || net.claude ? await code(w, net.claude && s.last ? 1 : s.counters.tries, net, s.issue, s.counters.thinksLong) : await codeWithAgent(w, net);
  } catch (e) {
    if (e instanceof QuotaError) return { ...s, result: 'waiting-quota', why: [e.message] };
    if (e instanceof ModelError) throw new ModelError(`the model did not answer: ${e.message}`);
    throw e;
  }
  const { level, levelTokens = {} } = s.counters;
  const next = { ...s, counters: { ...spend(s.counters, tried), ...(tried.long ? { thinksLong: true as const } : {}), levelTokens: { ...levelTokens, [level]: (levelTokens[level] ?? 0) + tried.tokens } } };
  if (tried.cannotDo) return { ...next, result: 'for-architect', why: [`the coder says it cannot be done: ${tried.cannotDo}`] };
  if (tried.failed) return failed(next, tried.failed, []);
  return { ...next, answer: [...tried.files!] };
}

const write = (folder: string, files: Files | [string, string][]) => {
  for (const [path, text] of files) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
};

/** The template marks of a query. A formatter that loses one of them broke the query (DIM-002, 28 Dec 2026: three right answers). */
const tags = (text: string): string => [...text.matchAll(/\{%.*?%\}|\{\{.*?\}\}/gs)].map((m) => m[0].replace(/\s+/g, '')).join('\n');

/**
 * Puts an answer into the product, makes its form by script, and adds the architect's checks and texts. Nothing of the
 * answer runs here, so the files it keeps for the publisher are those the coder wrote.
 */
export function applyStep(folder: string, s: Start): Start {
  if (!s.answer) return s;
  s = broughtUp(folder, s);
  if (s.result === 'for-architect' || !s.answer) return s;
  const ticket = parseTicket(s.body);
  write(folder, s.answer.map(([p, text]): [string, string] => [p, p.endsWith('.sql') ? text.replace(/[ \t]+$/gm, '') : text]));
  const python = s.answer.map(([p]) => p).filter((p) => p.endsWith('.py'));
  if (python.length) {
    const tidy = spawnSync('python3', [tool('tidy.py'), ...(s.divided || s.solved ? ['--moved'] : []), ...python], { cwd: folder, encoding: 'utf8' });
    if (tidy.status !== 0) throw new Error(`the form could not be made: ${tidy.stderr}`);
  }
  const settings = join(folder, '.assembly/config.json');
  const form = existsSync(settings) ? loadConfig(readFileSync(settings, 'utf8')).commands.form : undefined;
  const changed = s.answer.map(([p]) => p).join('\n');
  // Only the form changes, so its result is no result of the issue; the tests judge what comes out.
  if (form && !s.divided && !s.solved) {
    const queries = s.answer.map(([p]) => p).filter((p) => p.endsWith('.sql')).map((p) => [join(folder, p), readFileSync(join(folder, p), 'utf8')] as const);
    productCommand(folder, form, 25, { CHANGED_FILES: changed });
    for (const [path, text] of queries) if (tags(readFileSync(path, 'utf8')) !== tags(text)) writeFileSync(path, text);
  }
  const named = [...ticket.change, ...ticket.create];
  for (const path of named.filter((f) => f.endsWith('.md'))) {
    const patch = join(folder, waits(folder, ticket)(`${path}.patch`));
    if (!existsSync(patch)) return { ...s, result: 'for-architect', why: [`the text of the document is not written: ${path}`] };
    try {
      git(folder, 'apply', patch);
      rmSync(patch);
    } catch {
      return { ...s, result: 'for-architect', why: [`the text of the document no longer fits: ${path}`] };
    }
  }
  const lined = linedOf(folder, ticket);
  write(folder, lined);
  for (const [path] of lined) rmSync(join(folder, waits(folder, ticket)(changeOf(path)!)));
  const waiting = [...named.filter(isProof), ...(s.given ?? [])];
  const files = named.filter((f) => !waiting.includes(f)).map((f): [string, string] => [f, readFileSync(join(folder, f), 'utf8')]);
  for (const path of waiting) if (placeProof(folder, path, ticket.task) !== undefined) rmSync(join(folder, waits(folder, ticket)(path)));
  for (const path of ticket.remove) rmSync(join(folder, path), { recursive: true, force: true });
  git(folder, 'add', '-A');
  git(folder, '-c', 'user.name=line', '-c', 'user.email=line@example.org', 'commit', '-qm', s.title);
  return { ...s, files };
}

/** The part of the product before the change, in a folder beside it. */
function before(folder: string, base: string): string {
  const copy = `${resolve(folder)}-before`;
  if (!existsSync(copy)) git(folder, 'worktree', 'add', '-q', '--detach', copy, base);
  else if (git(copy, 'rev-parse', 'HEAD') !== git(folder, 'rev-parse', base)) git(copy, 'checkout', '-q', '-f', '--detach', base);
  return copy;
}

const ruffConfig = (folder: string) => {
  const own = join(resolve(folder), '.assembly/ruff.toml');
  return existsSync(own) ? own : new URL('../../templates/data/ruff.toml', import.meta.url).pathname;
};

/** Several tickets as one, for the tests of a group. */
export function unite(tickets: Ticket[]): Ticket {
  if (tickets.length === 1) return tickets[0]!;
  const create = [...new Set(tickets.flatMap((t) => t.create))];
  return {
    ...tickets[0]!, create, blockedBy: [],
    change: [...new Set(tickets.flatMap((t) => t.change))].filter((f) => !create.includes(f)),
    remove: tickets.flatMap((t) => t.remove), read: tickets.flatMap((t) => t.read), uses: tickets.flatMap((t) => t.uses), divide: tickets.flatMap((t) => t.divide),
    startedBy: tickets.flatMap((t) => t.startedBy), requirements: tickets.flatMap((t) => t.requirements), scenarios: tickets.flatMap((t) => t.scenarios),
  };
}

/** The words of a download that did not come, or of a store beside the test that did not answer. They say nothing about an answer. */
const NO_LINE = /Could not connect to server|Could not establish connection|Failed to download|Temporary failure in name resolution|EAI_AGAIN|ETIMEDOUT|ECONNRESET|Connection reset by peer|Read timed out/;

export function testsOf(folder: string, base: string, ticket: Ticket, names: readonly TestName[], tests: typeof runTests = runTests, whole?: number, minutes?: number): TestResult[] {
  const p = openProduct(folder);
  const run = (some: readonly TestName[]) => tests({ ticket, config: p.config, design: p.design, base: before(folder, base), head: resolve(folder), ...changesOf(folder, base), ruff: ruffConfig(folder), ...(names === QUICK ? { on: git(folder, 'rev-parse', base) } : {}), ...(whole === undefined ? {} : { whole }), ...(minutes === undefined ? {} : { minutes }) }, some);
  const first = run(names);
  const lost = first.filter((r) => r.result === 'failed' && NO_LINE.test(r.log)).map((r) => r.name);
  if (!lost.length) return first;
  console.log(`the line outside did not answer, so ${lost.join(', ')} runs once more`);
  const again = run(lost);
  return first.map((r) => again.find((x) => x.name === r.name) ?? r);
}

/** Minutes for the finished checks that a group does not touch. line.yml and round/land.ts leave room for them. */
const ALL_CHECKS = 15;
/** Minutes a command of the product may take for a group; one answer gets 25. */
export const GROUP_MINUTES = 60;

/**
 * Tests of a pull request of the line. An undo brings back files that were on the main branch before: the issue does
 * not name them, and its own scenario check waits again, so only what is finished has to pass. A group (its issues come
 * as a list) is asked with every finished check of the product; an undo is not, because it must not wait.
 */
export function pullTests(folder: string, body: string | string[], undone: boolean, names: readonly TestName[]): TestResult[] {
  const ticket = unite([body].flat().map((b) => parseTicket(b)));
  const group = Array.isArray(body) && !undone;
  const wanted = undone ? names.filter((n) => n !== 'files' && n !== 'rules') : names;
  return testsOf(folder, git(folder, 'merge-base', 'origin/main', 'HEAD'), undone ? { ...ticket, change: [], create: [] } : ticket, wanted, runTests, group ? ALL_CHECKS : undefined, group ? GROUP_MINUTES : undefined);
}

/** The quick tests of one answer. No key. A failure goes to the next try, and the last one to the architect. */
export function testStep(folder: string, s: Start): Start {
  if (!s.files) return s;
  const text = failureText(testsOf(folder, s.base, parseTicket(s.body), QUICK));
  const mine = coderFiles(parseTicket(s.body));
  if (text) return failed(s, text, s.files.filter(([p]) => mine.includes(p)));
  const { answer: _, ...rest } = s;
  return { ...rest, result: 'passed' };
}

/** Does the ticket wait for its scenario check, or for a way to test its data? `has` looks at the main branch. */
export function notReady(body: string, has: (path: string) => boolean, stored: string[], config: Config): string | undefined {
  const { ticket, faults } = readTicket(body);
  if (faults.length) return undefined; // the formal review names them
  const proofs = [...ticket.create, ...ticket.change].filter(isProof);
  const missing = proofs.filter((p) => !has(waitingOf(p, ticket.task, has)));
  if (missing.length) return `its scenario check is not written yet: ${missing.join(', ')}`;
  if (nobodyHasIt(config)) return undefined; // there is no data yet that a change could lose
  const files = [...ticket.change, ...ticket.create, ...ticket.remove];
  if (!config.commands.data && touchesData(files.map((path) => ({ path })), config)) return 'it changes data, and the product has no throwaway store to test that yet (commands.data)';
  if (!config.commands.tables && files.some((f) => stored.some((d) => inside(f, d) || inside(d, f)))) return 'it touches stored data, and the product cannot compare its tables yet (commands.tables)';
  return undefined;
}

