import { lastFailure, settings, type App, type Failed } from '../app.js';
import { changesOf, failureText, productCommand, type TestName } from '../check.js';
import { licenceReasons } from '../check/scan.js';
import { inside } from '../design.js';
import { countFailure, handover, startLevel } from '../fix.js';
import type { Issue } from '../github.js';
import { taskOf } from '../import.js';
import { classify, matches } from '../merge/classify.js';
import { ModelError, type Net } from '../model.js';
import { isAgreed, linkKind } from '../plan.js';
import { git, openProduct } from '../product.js';
import { toQueue } from '../queue.js';
import { isProof } from '../review/proof.js';
import { HALT, readCounters, setState, stateOf, type Counters, type State } from '../state.js';
import { breakIt } from '../breaks.js';
import { applyStep, codeStep, notReady, review, solvedOf, testsOf, testStep, unite, withoutModel, type Start } from '../stations.js';
import { updateSummary } from '../summary.js';
import { readTicket, type Ticket } from '../ticket/format.js';
import { BUILD, commitIssue, drop, fetchAll, has, keep, push, replay, writtenOn } from './branch.js';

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

export interface Opened { batch: Batch; held: { issue: number; why: string }[] }

/** Chooses what can be written now out of the issues of this round and those an earlier round left. */
export async function openRound(a: App, repo: string, wanted: number[]): Promise<Opened> {
  const issues = await a.gh.listTickets();
  if (a.switches.stopped || issues.some((i) => i.labels.includes(HALT))) throw new Error('the line is stopped');
  fetchAll(repo);
  const at = new Map(issues.map((i) => [i.number, i]));
  // What went live leaves the branch of the run, and what no longer fits the main branch is written again.
  const alive = writtenOn(repo).filter((w) => at.get(w.issue) && !isDone(at.get(w.issue)!));
  const left = keep(repo, alive);
  for (const w of left) await mark(a, at.get(w.issue)!, 'working');
  const written = new Set(alive.filter((w) => !left.includes(w)).map((w) => w.issue));
  const base = git(repo, 'rev-parse', `origin/${BUILD}`);
  const paths = new Set(git(repo, 'ls-tree', '-r', '--name-only', '-z', base).split('\0'));
  const { config, design } = await settings(a, 'main');
  const tickets = new Map(issues.map((i) => [i.number, readTicket(i.body).ticket]));
  const taken = new Set<string>();
  const starts: Start[] = [];
  const held: Opened['held'] = [];
  const isSolved = (n: number) => [...paths].some((p) => p.startsWith(`${solvedOf(tickets.get(n)?.task ?? '?')}/`));
  for (const n of [...new Set(wanted)]) {
    const issue = at.get(n);
    if (!issue) {
      held.push({ issue: n, why: 'it is no issue of the line' });
      continue;
    }
    if (isDone(issue) || written.has(n)) continue;
    const ticket = tickets.get(n)!;
    const under: NonNullable<Start['under']> = [];
    const hold = (): string | undefined => {
      const state = left.some((w) => w.issue === n) ? 'working' : stateOf(issue.labels)!;
      const solved = isSolved(n);
      if (!['inbox', 'ready', 'working', 'written', 'waiting-quota', ...(solved ? ['for-architect'] : [])].includes(state)) return `it stands at "${state}"`;
      if (!toQueue([issue], a.accounts, a.login).length) return 'it was not made by the line or the owner';
      for (const b of ticket.blockedBy) {
        const before = at.get(b);
        if (written.has(b) || (before && isDone(before))) continue;
        if (!before) return `it waits for #${b}, which is no issue of the line`;
        if (solved) {
          // Claude's answers may build on each other within one round; on one of a model they wait for the next round.
          const below = starts.find((s) => s.issue === b);
          if (!below || !isSolved(b)) return `Claude's answer waits for #${b}`;
          for (const u of [...(below.under ?? []), { issue: b, title: below.title, body: below.body }]) if (!under.some((x) => x.issue === u.issue)) under.push(u);
          continue;
        }
        const first = (config.first ?? []).includes(taskOf(before.body) ?? '');
        if (first || linkKind(writesOf(tickets.get(b)!), writesOf(ticket), ticket.read, (p) => isAgreed(p, (x) => paths.has(x))) !== 'order') return `it needs what #${b} writes`;
      }
      const missing = notReady(issue.body, (p) => paths.has(p), config.stored ? [] : design.storedData, config);
      if (missing) return missing;
      const twice = [...writesOf(ticket)].filter((f) => taken.has(f));
      return twice.length ? `another issue of this round writes ${twice.join(', ')}` : undefined;
    };
    const why = hold();
    if (why) {
      held.push({ issue: n, why });
      continue;
    }
    for (const f of writesOf(ticket)) taken.add(f);
    if (stateOf(issue.labels) === 'for-architect') await mark(a, issue, 'inbox'); // level 3 has written it
    const comments = await a.gh.listComments(n);
    const counters = again(readCounters(comments, a.login));
    starts.push({
      issue: n, title: issue.title, body: issue.body, base, result: 'open', why: [], ...(under.length ? { under } : {}), ...(await lastFailure(a, issue, ticket)),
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

/** The part of one worker; the same worker gets the same issues at every try. */
export const part = (b: Batch, worker: number, workers: number): Batch => ({ ...b, starts: b.starts.filter((_, i) => i % workers === worker) });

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

/** Something around the issues broke, such as a download. It says nothing about any of them, so the job ends red and runs again. */
export class Around extends Error {}

/** One broken issue must not take the others with it, so what breaks is written down and goes to the architect. */
async function each(b: Batch, open: (s: Start) => boolean, work: (s: Start) => Start | Promise<Start>): Promise<Batch> {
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
    console.log(`#${done.issue}: ${done.result}${done.why.length ? `, ${done.why.join('; ').slice(0, 300)}` : ''}`);
  }
  return { ...b, starts };
}

/** The reviews by script. The whole backlog passed them before the run, so a fault here is the architect's, not a rework. */
export const reviewAll = (folder: string, b: Batch): Promise<Batch> => each(b, (s) => s.result === 'open', (s) => {
  fresh(folder, b.base);
  const done = review(folder, s);
  return done.result === 'open' ? { ...done, result: 'for-architect' } : done;
});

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
  const open = starts.map((s, i) => ({ s, i })).filter(({ s }) => s.result === 'reviewed' && !s.answer);
  const worker = async (work: typeof open, until = end) => {
    for (let next = work.shift(); next; next = work.shift()) {
      if (now() > until) return;
      const { level } = next.s.counters;
      if (used.has(level)) {
        starts[next.i] = { ...next.s, result: 'waiting-quota', why: ['the free limit is used up'] };
        continue;
      }
      await net.wait(asked++ ? spacing : 0);
      const batch = await each({ ...b, starts: [next.s] }, () => true, (s) => codeStep(folder, s, net).catch((e: unknown) => {
        if (!(e instanceof ModelError)) throw e;
        return { ...s, why: [e.message] }; // no answer is no failed try: the next try asks again
      }));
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
    const made = withoutModel(folder, one.s);
    if (made) starts[one.i] = made;
    else (one.s.counters.level === 1 ? quick : agent).push(one);
  }
  await Promise.all([worker(quick), worker(quick), worker(quick), worker(quick)]);
  const more = starts.some((s) => s.counters.level === 1 && s.result === 'reviewed' && s.answer);
  if (last || !more) await worker(agent, now() + AGENT_MINUTES * 60_000);
  return { batch: { ...b, starts }, quota: used.size > 0 };
}

/** What decides whether the packages have to be installed again. */
const PACKAGES = /(^|\/)(package(-lock)?\.json|requirements[^/]*\.txt|pyproject\.toml|uv\.lock)$/;

/** Every answer on its own in the product, with the quick tests. No key. */
export function testAll(folder: string, b: Batch): Promise<Batch> {
  let installed = false;
  return each(b, (s) => s.result === 'reviewed' && s.answer !== undefined, (s) => {
    fresh(folder, b.base);
    for (const u of s.solved ? (s.under ?? []) : []) {
      const below = withoutModel(folder, { ...u, base: b.base, result: 'reviewed', why: [], failures: [], counters: s.counters });
      if (below) applyStep(folder, below);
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

/** The check of an issue that passed is tried on purpose with small faults in the new code. The coder cannot repair a weak check, so it goes to the architect. */
function noticed(folder: string, s: Start): Start {
  if (!passed(s) || s.divided) return s;
  const { tried, missed, weak } = breakIt(folder, s.base, readTicket(s.body).ticket);
  if (tried) console.log(`#${s.issue}: the check noticed ${tried - missed.length} of ${tried} faults made on purpose${missed.length ? `; not noticed: ${missed.join('; ')}` : ''}`);
  if (!weak || s.solved) return s; // the architect wrote this answer and its check; for that one it is only a note
  return { ...s, result: 'for-architect', why: [`the scenario check is too weak: it noticed ${tried - missed.length} of ${tried} faults made on purpose in the new code`, ...missed.map((m) => `not noticed: ${m}`)] };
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
const GROUP: TestName[] = ['files', 'rules', 'unit', 'scenarios', 'keys'];

/** Everything that passed alone is tested together. A red group is halved until the issue that breaks it stands alone. */
export function testGroup(folder: string, b: Batch, tests: readonly TestName[] = GROUP): Batch {
  const why = new Map<number, string>();
  const run = (list: Start[]): string | undefined => {
    fresh(folder, b.base);
    for (const s of list) {
      const { ticket } = readTicket(s.body);
      commitIssue(folder, { issue: s.issue, title: s.title, ticket, files: new Map(s.files), proofs: movedOf(s, ticket) });
    }
    install(folder);
    return failureText(testsOf(folder, b.base, unite(list.map((s) => readTicket(s.body).ticket)), tests)) || undefined;
  };
  const accept = (good: Start[], more: Start[]): Start[] => {
    if (!more.length) return good;
    const fault = run([...good, ...more]);
    console.log(`${good.length} + ${more.length} issues together: ${fault ? 'red' : 'green'}`);
    if (!fault) return [...good, ...more];
    if (more.length === 1) {
      why.set(more[0]!.issue, fault);
      return good;
    }
    const half = Math.ceil(more.length / 2);
    return accept(accept(good, more.slice(0, half)), more.slice(half));
  };
  accept([], b.starts.filter(passed));
  return {
    ...b, starts: b.starts.map((s): Start => {
      const fault = why.get(s.issue);
      if (!fault) return s;
      const { counters, state } = countFailure(s.counters);
      return { ...s, counters, result: state === 'working' ? 'reviewed' : 'for-architect', why: [`It passed alone and broke the product together with the others:\n${fault}`] };
    }),
  };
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
  return (t) => [...writesOf(t)].some((f) => design.storedData.some((d) => inside(f, d) || inside(d, f)) || config.dataPaths.some((p) => matches(f, p)));
}

/** Writes the results down: one commit for each issue that passed, and the word on the issue for every other. Holds the app's key. */
export async function closeRound(a: App, repo: string, b: Batch): Promise<{ written: number[]; left: number[] }> {
  fetchAll(repo);
  if (git(repo, 'rev-parse', `origin/${BUILD}`) !== b.base) throw new Error('the branch of the run moved while this round was written');
  const written: number[] = [];
  const left: number[] = [];
  replay(repo, b.base, []);
  for (const s of b.starts) {
    const { ticket } = readTicket(s.body);
    const issue = await a.gh.getIssue(s.issue);
    if (issue.body !== s.body || isDone(issue)) {
      left.push(s.issue); // the architect changed it meanwhile
      continue;
    }
    /** Not finished in this round. The last try is kept once, so that the next one repairs it and does not start anew. */
    const goesOn = async (state: 'waiting-quota' | 'working') => {
      left.push(s.issue);
      const { fixTries } = readCounters(await a.gh.listComments(s.issue), a.login);
      if (s.last?.files.length && s.counters.fixTries !== fixTries) {
        const before = git(repo, 'rev-parse', 'HEAD');
        const commit = commitIssue(repo, { issue: s.issue, title: s.title, ticket, files: new Map(s.last.files), proofs: movedOf(s, ticket) });
        push(repo, `refs/line/left/${s.issue}`, commit);
        git(repo, 'checkout', '-q', '-f', '--detach', before);
        const failed: Failed = { head: commit, level: s.failures.at(-1)?.level ?? s.counters.level };
        await a.gh.addComment(s.issue, `<!-- assembly-line:failed ${JSON.stringify(failed)} -->\n**${state === 'working' ? 'The next round goes on with it' : 'The free limit of the model is used up; the line goes on by itself'}**\n${s.last.failed}`.slice(0, 60_000));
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
    const commit = commitIssue(repo, { issue: s.issue, title: s.title, ticket, files: new Map(s.files), proofs: movedOf(s, ticket) });
    if (passed(s)) {
      // What a script divided by the architect's plan holds no line of a model, nor do files that are Claude's to the letter.
      const at = (ref: string, f: string) => (git(repo, 'ls-tree', ref, '--', f) ? git(repo, 'show', `${ref}:${f}`) : undefined);
      const claudes = s.solved && [...s.files].every(([f, text]) => text.trimEnd() === at(b.base, `${solvedOf(ticket.task ?? '?')}/${f}`)?.trimEnd());
      const mine = s.divided || claudes ? [] : await architects(a, repo, commit);
      if (!mine.length) {
        written.push(s.issue);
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
  push(repo, `refs/heads/${BUILD}`, git(repo, 'rev-parse', 'HEAD'));
  for (const s of b.starts.filter((x) => written.includes(x.issue))) {
    await mark(a, await a.gh.getIssue(s.issue), 'written', s.counters);
  }
  return { written, left };
}

/** The end of the run: everything is closed, or it says what is still open. */
export async function report(a: App, repo: string, wanted: number[]): Promise<{ done: number; open: { issue: number; why: string }[] }> {
  const at = new Map((await a.gh.listTickets()).map((i) => [i.number, i]));
  const open = wanted.filter((n) => !at.has(n) || !isDone(at.get(n)!)).map((n) => ({ issue: n, why: at.has(n) ? (stateOf(at.get(n)!.labels) ?? 'no state') : 'no issue of the line' }));
  fetchAll(repo);
  if (!open.length) drop(repo, BUILD);
  return { done: wanted.length - open.length, open };
}

