import { halt, logTail, productChecks, settings, type App, type Failed, type Pull } from '../app.js';
import { countFailure } from '../fix.js';
import { HttpError, type Issue } from '../github.js';
import { checkLive, deploys, deployState, pageFaults } from '../live/check.js';
import { buildTables, storedStep, type Action } from '../live/stored.js';
import { redChecks } from '../merge/gate.js';
import { wholeGroup } from '../plan.js';
import { git } from '../product.js';
import { startCheck } from '../publish.js';
import { isOff } from '../control/stop.js';
import { HALT, readCounters, stateOf } from '../state.js';
import { readTicket } from '../ticket/format.js';
import { mayRun, nobodyHasIt } from '../released.js';
import { solvedOf } from '../stations.js';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AS, drop, fetchAll, keep, push, replaced, replay, writtenOn, type Written } from './branch.js';
import { isDone, mark, storesData } from './round.js';

/** What the outside gives: waiting, and how the pages of the product look. */
export interface World {
  wait(ms: number): Promise<void>;
  pages: typeof pageFaults;
  minutes: number;
  /** issues are still to be written, so the stored tables are built only when many need it */
  sparing?: boolean;
  /** minutes this job may still run; GitHub ends a job after six hours */
  left?(): number;
}
/** Without so many minutes for its checks a group is not begun; the next job that brings things live takes it. */
const CHECKS = 90;

/** The product builds its stored tables only a few times a day, and a build takes hours. */
const MANY = 40;
/** Tests, copy and one full build of the first product took up to three hours; with less left the job would end in the middle. */
const HOURS = 200;
/** What is left of the job after the checks of a group with stored tables: the copy and the build. */
const BUILDS = 125;

/** The parts whose own files a fault names: `models/silver/rates.sql`, or the table as `silver.rates` or `rates`. */
export function named(parts: Written[][], fault: string): Written[][] {
  const words = new Set(fault.match(/\w+/g));
  return parts.filter((unit) => unit.some((w) => w.files.some((f) => {
    const name = f.split('/').at(-1)!.split('.')[0]!;
    return /\.(sql|csv|py)$/.test(f) && !/(^|\/)macros\//.test(f) && !f.startsWith('ops/') && name.length > 5 && words.has(name);
  })));
}

/** Issues of a group in an order in which each one only needs what stands before it. A knot of issues that need each other stays together. */
export function units(commits: Written[], needs: (issue: number) => number[]): Written[][] {
  const at = new Map(commits.map((c) => [c.issue, c]));
  const order = new Map(commits.map((c, i) => [c.issue, i]));
  const reach = (from: number): Set<number> => {
    const seen = new Set<number>();
    const open = [from];
    for (let n = open.pop(); n !== undefined; n = open.pop()) for (const x of needs(n)) if (at.has(x) && !seen.has(x)) { seen.add(x); open.push(x); }
    return seen;
  };
  const all = new Map(commits.map((c) => [c.issue, reach(c.issue)]));
  const out: Written[][] = [];
  const placed = new Set<number>();
  // Whoever needs less stands earlier; those that need each other reach the same set.
  for (const c of [...commits].sort((a, b) => all.get(a.issue)!.size - all.get(b.issue)!.size || order.get(a.issue)! - order.get(b.issue)!)) {
    if (placed.has(c.issue)) continue;
    const knot = commits.filter((x) => x.issue === c.issue || (all.get(c.issue)!.has(x.issue) && all.get(x.issue)!.has(c.issue)));
    for (const x of knot) placed.add(x.issue);
    out.push(knot);
  }
  return out;
}

/**
 * The group that is on its way, written down in the product's repository, outside its branches. A job that GitHub ends
 * leaves it there, and the next one finishes it (29 Dec 2026: this was done by hand).
 */
interface OnItsWay { branch: string; numbers: number[]; copy: string; heavy: boolean; marked?: boolean; /** it is going back, for this reason */ back?: string }
const NOTE = 'refs/line/landing';
const remember = (repo: string, note: OnItsWay) => {
  const place = join(repo, '.git', 'line-landing');
  writeFileSync(place, JSON.stringify(note));
  push(repo, NOTE, git(repo, 'hash-object', '-w', '--no-filters', place));
};
const forget = (repo: string) => { if (git(repo, 'ls-remote', 'origin', NOTE)) git(repo, 'push', '-q', 'origin', `:${NOTE}`); };
function remembered(repo: string): OnItsWay | undefined {
  if (!git(repo, 'ls-remote', 'origin', NOTE)) return undefined;
  git(repo, 'fetch', '-q', 'origin', NOTE);
  return JSON.parse(git(repo, 'cat-file', 'blob', 'FETCH_HEAD')) as OnItsWay;
}

type Result = { ok: true } | { ok: false; why: string };

type Passed = Result & { merge?: string; behind?: boolean; unready?: string; /** its checks did not end, which says nothing about its issues */ slow?: true };

/** Opens a pull request of the line for a commit, waits for every check, and merges it when all are green. `ready` runs just before the merge and may refuse it. */
async function through(a: App, repo: string, branch: string, head: string, title: string, issues: number[], why: string, world: World, minutes: number, ready?: () => Promise<string | undefined>): Promise<Passed> {
  const { config } = await settings(a, 'main');
  push(repo, `refs/heads/${branch}`, head);
  const base = git(repo, 'rev-parse', 'origin/main');
  const body = `${issues.map((n) => `Closes #${n}`).join('\n')}\n\n${why}: ${a.run}`;
  const open = await a.call<Pull[]>('GET', `/pulls?state=open&head=${a.owner}:${encodeURIComponent(branch)}`);
  const pull = open[0] ?? (await a.call<Pull>('POST', '/pulls', { title, head: branch, base: 'main', body }));
  await startCheck(a.call, pull.number, config.pullRequest?.labels ?? [], open.length > 0);
  const wanted = ['line / tests', ...(config.pullRequest?.checks ?? [])];
  const end = async (result: Passed) => {
    if (!result.ok || result.behind || result.unready) await a.call('PATCH', `/pulls/${pull.number}`, { state: 'closed' });
    drop(repo, branch);
    return result;
  };
  for (let left = minutes * 2; ; left--) {
    const { found, ids, running } = await productChecks(a, head);
    const red = [...(found.get('line / tests') === 'failure' ? ['line / tests'] : []), ...redChecks(found)];
    if (red.length && !running.length) {
      const logs: string[] = [];
      for (const name of red) logs.push(`[${name}]\n${ids.has(name) ? logTail(await a.call<string>('GET', `/actions/jobs/${ids.get(name)}/logs`)) : 'it failed without a log'}`);
      return end({ ok: false, why: logs.join('\n\n') });
    }
    if (!red.length && !running.length && wanted.every((w) => found.get(w) === 'success')) break;
    // GitHub calls a job cancelled that ran out of its time.
    const cut = !running.length && found.get('line / tests') === 'cancelled';
    if (left <= 0 || cut) return end({ ok: false, slow: true, why: `these checks did not end in ${cut ? 'the time of their job' : `${minutes} minutes`}: ${wanted.filter((w) => found.get(w) !== 'success').concat(running).join(', ')}` });
    await world.wait(30_000);
  }
  const newest = async () => (await a.call<{ object: { sha: string } }>('GET', '/git/ref/heads/main')).object.sha;
  let main = await newest();
  if (main !== base && !onlyWaiting(repo, base, main)) return end({ ok: true, behind: true });
  if (ready) {
    const unready = await ready();
    if (unready) return end({ ok: true, unready });
    main = await newest();
    if (main !== base && !onlyWaiting(repo, base, main)) return end({ ok: true, behind: true });
  }
  try {
    const { sha } = await a.call<{ sha: string }>('PUT', `/pulls/${pull.number}/merge`, { merge_method: 'squash', sha: head, commit_title: `${title} (#${pull.number})` });
    return end({ ok: true, merge: sha });
  } catch (e) {
    // GitHub refuses a branch that does not fit the newest main or must be up to date with it.
    if (main !== base && e instanceof HttpError && [405, 409].includes(e.status)) return end({ ok: true, behind: true });
    throw e;
  }
}

/** Something else was merged meanwhile, so the tests saw another product, unless it only brought texts that wait for other issues. */
function onlyWaiting(repo: string, base: string, main: string): boolean {
  fetchAll(repo);
  return git(repo, 'diff', '--name-only', '--no-renames', '-z', base, main).split('\0').filter(Boolean).every((f) => /^\.assembly\/(proof|agreed|solved)\//.test(f));
}

/** Did the merge arrive on the live product? */
async function liveFaults(a: App, merge: string, repo: string, world: World): Promise<string[]> {
  const { config } = await settings(a, 'main');
  const changes = git(repo, 'diff', '--name-only', '--no-renames', '-z', `${merge}^`, merge).split('\0').filter(Boolean).map((path) => ({ path, status: 'modified' as const }));
  if (!config.live || !deploys(changes, config.live)) return [];
  const state = async () => deployState((await a.call<{ check_runs: { name: string; status: string; conclusion: string | null }[] }>('GET', `/commits/${merge}/check-runs?per_page=100`)).check_runs, config.live!.deploy);
  return (await checkLive(config.live, state, () => world.pages(config.live!), world.wait)).faults;
}

export interface Landed { live: number[]; back: number[]; waits: { issue: number; why: string }[] }

/**
 * Brings what is written to the live product, a part at a time. A part whose tests or whose live check fail goes back and
 * is halved until the issue that broke it stands alone; the others go live without it.
 */
/** Asked before anything goes live. The stop button leaves the end of the run to this job, because only it knows that no group is on its way. */
async function goOn(a: App, issues: Issue[]): Promise<void> {
  if (await isOff(a.actions)) {
    await a.actions('POST', `/actions/runs/${a.run.split('/').at(-1)}/cancel`);
    throw new Error('the stop button was pressed, so this run ends here');
  }
  if (a.switches.stopped || issues.some((i) => i.labels.includes(HALT))) throw new Error('the line is stopped');
}

export async function land(a: App, repo: string, world: World): Promise<Landed> {
  const { config } = await settings(a, 'main');
  const size = config.group ?? 20;
  if (nobodyHasIt(config)) await mayRun(a.call, config);
  const stores = await storesData(a);
  const out: Landed = { live: [], back: [], waits: [] };
  let limit = size; // for what stores nothing; the stored tables are built rarely, so everything that needs them goes together
  /** issues that wait for another day, with the reason */
  const late = new Map<number, string>();
  const twice = new Set<number>(); // red once when it stood alone
  let built = false; // a second build would not end within the time of the job
  // The tables are built a few times a day, so how far a red group was halved is kept as a mark in git.
  const halves = 'refs/line/stored-limit/';
  const small = () => Math.min(...git(repo, 'ls-remote', 'origin', `${halves}*`).split('\n').filter(Boolean).map((x) => Number(x.split(halves)[1])));
  /** What follows a merge: the live check and the stored tables. On a fault code and tables come back; it is returned then. */
  const settle = async (note: OnItsWay, merge: string, first: Issue, back?: string): Promise<string | undefined> => {
    const tables = (action: Action) => storedStep(a, config.stored!, action, note.copy, world.wait);
    let fault = back;
    if (!fault) {
      const faults = await liveFaults(a, merge, repo, world);
      if (note.heavy && !faults.length) faults.push(...[(await buildTables(a, config.stored!, world.wait)) ?? (await tables('check'))].filter((f) => f !== undefined));
      if (!faults.length) {
        if (note.heavy) await tables('end');
        return undefined;
      }
      fault = `The live check failed: ${faults.join('; ')}`;
      remember(repo, { ...note, back: fault });
    }
    const undone = git(repo, 'log', '--format=%s', `${merge}..origin/main`).split('\n').some((l) => l.startsWith(`Undo ${merge.slice(0, 7)}`));
    if (undone) for (const n of note.numbers) await a.gh.reopen(n);
    else if (!(await takeBack(a, repo, merge, first, note.numbers, fault, world))) {
      forget(repo);
      throw new Error('the version before could not be brought back');
    }
    if (note.heavy) {
      const lost = await tables('restore');
      if (lost) {
        forget(repo);
        await halt(a, first, `The code is back, but the stored tables are not: ${lost}\nThe copy ${note.copy} is still there.`);
        throw new Error('the stored tables could not be brought back');
      }
      await tables('end');
    }
    return fault;
  };
  const cut = remembered(repo);
  if (cut) {
    const issues = new Map((await a.gh.listTickets()).map((i) => [i.number, i]));
    await goOn(a, [...issues.values()]);
    fetchAll(repo);
    const pulls = async (state: string) => a.call<(Pull & { merged_at: string | null; merge_commit_sha: string })[]>('GET', `/pulls?state=${state}&head=${a.owner}:${encodeURIComponent(cut.branch)}`);
    const merge = (await pulls('closed')).find((p) => p.merged_at)?.merge_commit_sha;
    console.log(`an earlier job was cut off with ${cut.numbers.map((n) => `#${n}`).join(' ')}, ${merge ? 'after' : 'before'} the merge`);
    if (!merge) {
      for (const p of await pulls('open')) await a.call('PATCH', `/pulls/${p.number}`, { state: 'closed' });
      drop(repo, cut.branch);
      if (cut.marked) await storedStep(a, config.stored!, 'end', cut.copy, world.wait);
    } else if (cut.back || cut.numbers.some((n) => issues.get(n)?.closed && stateOf(issues.get(n)!.labels) !== 'live')) {
      // One that is live already says that the checks after the merge were green.
      const checked = !cut.back && cut.numbers.some((n) => stateOf(issues.get(n)!.labels) === 'live');
      const fault = checked ? undefined : await settle(cut, merge, issues.get(cut.numbers[0]!)!, cut.back);
      built = cut.heavy;
      if (!fault) {
        for (const n of cut.numbers) await mark(a, issues.get(n)!, 'live');
        fetchAll(repo);
        keep(repo, (w) => !cut.numbers.includes(w.issue));
        out.live.push(...cut.numbers);
      } else {
        // Its issues are open again and still written, so the group is halved below like any other that came back.
        limit = Math.ceil(cut.numbers.length / 2);
        if (cut.heavy) push(repo, `${halves}${limit}`, git(repo, 'rev-parse', 'origin/main'));
      }
    } // else every issue is live, or a person opened them again and took care of it
    forget(repo);
  }
  for (let turn = 1; ; turn++) {
    const issues = new Map((await a.gh.listTickets()).map((i) => [i.number, i]));
    await goOn(a, [...issues.values()]);
    fetchAll(repo);
    const all = writtenOn(repo);
    const alive = all.filter((w) => issues.has(w.issue) && !isDone(issues.get(w.issue)!));
    /** Leaves the branch of the run without these. What a round wrote there meanwhile stays. */
    const without = (gone: number[]) => keep(repo, (w) => !gone.includes(w.issue) && (alive.some((x) => x.issue === w.issue) || !all.some((x) => x.issue === w.issue)));
    if ((world.left?.() ?? CHECKS) < CHECKS) {
      out.waits = alive.map((w) => ({ issue: w.issue, why: 'the time of this job is almost over, the next one goes on' }));
      return out;
    }
    const writer = new Map<string, number>();
    const before = new Map<number, number[]>();
    for (const w of alive) {
      before.set(w.issue, w.files.flatMap((f) => writer.get(f) ?? []));
      for (const f of w.files) writer.set(f, w.issue);
    }
    const ticket = (n: number) => readTicket(issues.get(n)!.body).ticket;
    const needs = (n: number) => [...new Set([...before.get(n)!, ...ticket(n).blockedBy.filter((b) => !issues.has(b) || !isDone(issues.get(b)!))])];
    for (const w of alive) if (!w.together) late.set(w.issue, 'it was saved without a test together with the others, the round does that first');
    for (const w of alive) if (replaced(repo, w, solvedOf(ticket(w.issue).task ?? '?'))) late.set(w.issue, 'the architect corrected his answer, the next round takes the new one');
    const free = alive.filter((w) => !late.has(w.issue) && (config.stored || !stores(ticket(w.issue))));
    const group = wholeGroup(free.map((w) => w.issue), needs);
    out.waits = alive.filter((w) => !group.has(w.issue)).map((w) => ({ issue: w.issue, why: late.get(w.issue) ?? (free.includes(w) ? `needs ${needs(w.issue).filter((x) => !group.has(x)).map((x) => `#${x}`).join(', ')}` : 'it changes stored data, and the product cannot save a copy yet') }));
    if (!group.size) return out;
    const part: Written[] = [];
    const taken: Written[][] = [];
    const parts = units(alive.filter((w) => group.has(w.issue)), needs);
    // Building the stored tables takes long, so what stores nothing and waits for nothing that does goes live first.
    const heavy = new Set<number>();
    for (const unit of parts) if (unit.some((w) => stores(ticket(w.issue)) || needs(w.issue).some((n) => heavy.has(n)))) for (const w of unit) heavy.add(w.issue);
    const light = parts.filter((unit) => !unit.some((w) => heavy.has(w.issue)));
    if (!light.length) {
      const early = world.sparing && heavy.size < MANY && ![...issues.values()].some((i) => stateOf(i.labels) === 'waiting-quota');
      const why = built ? 'the stored tables are built once in a round' : early ? `the stored tables are built when ${MANY} issues need it, the free limit of the day is used up, or no round is left` : (world.left?.() ?? HOURS) < HOURS ? 'the time of this job is too short for a build of the stored tables, the next round does it' : undefined;
      if (why) {
        for (const n of heavy) late.set(n, why);
        continue;
      }
    }
    for (const unit of light.length ? light : parts) {
      if (part.length && part.length + unit.length > (light.length ? limit : small())) break;
      part.push(...unit);
      taken.push(unit);
    }
    const numbers = part.map((w) => w.issue);
    const chosen = alive.filter((w) => numbers.includes(w.issue)); // in the order they were written
    const { head, left } = replay(repo, 'origin/main', chosen);
    if (left.length) throw new Error(`these commits do not fit together: ${left.map((w) => `#${w.issue}`).join(', ')}`);
    const title = numbers.length === 1 ? issues.get(numbers[0]!)!.title : `${numbers.length} issues of the backlog, ${issues.get(numbers[0]!)!.title.split(':')[0]} and others`;
    console.log(`part ${turn}: ${numbers.map((n) => `#${n}`).join(' ')}`);
    const copy = `run-${a.run.split('/').at(-1)}-${turn}`;
    const tables = (action: Action) => storedStep(a, config.stored!, action, copy, world.wait);
    // Marking every table takes a quarter of an hour, so it waits until the tests of the group are green.
    let marked = false;
    const note: OnItsWay = { branch: `line/group-${a.run.split('/').at(-1)}-${turn}`, numbers, copy, heavy: !light.length };
    const save = () => { marked = true; remember(repo, { ...note, marked }); return tables('save'); };
    remember(repo, note);
    const done = await through(a, repo, note.branch, head, title, numbers, 'Written and tested by the run of the backlog', world, light.length ? world.minutes : Math.max(world.minutes, (world.left?.() ?? 0) - BUILDS), light.length ? undefined : save);
    let fault = done.ok ? undefined : done.why;
    if (marked && !done.merge) await tables('end');
    if (!done.merge) forget(repo);
    if (done.unready) {
      // Nothing was merged. The next run of the day after tries again.
      for (const n of heavy) late.set(n, `the stored tables could not be marked, so nothing was changed: ${done.unready}`);
      continue;
    }
    if (done.behind) continue;
    if (done.merge) {
      fetchAll(repo);
      if (!light.length) built = true;
      fault = await settle({ ...note, marked }, done.merge, issues.get(numbers[0]!)!);
      if (!fault) {
        for (const n of numbers) await mark(a, issues.get(n)!, 'live');
        without(numbers);
        forget(repo);
        out.live.push(...numbers);
        limit = Math.min(size, limit * 2);
        continue;
      }
      forget(repo);
    }
    if (!done.ok && taken.length === 1) {
      if (done.slow) {
        for (const n of numbers) late.set(n, `nothing was changed: ${done.why}`);
        continue;
      }
      // Checks can disturb each other, so an issue is blamed only when it is red twice.
      if (!twice.has(numbers[0]!)) {
        twice.add(numbers[0]!);
        limit = Math.min(limit, part.length);
        continue;
      }
    }
    // A build names the table that broke; then only the issue that wrote it goes back.
    const blamed = light.length || !done.merge ? [] : named(taken, fault!);
    const guilty = taken.length === 1 ? taken : blamed.length < taken.length ? blamed : [];
    if (!guilty.length) {
      limit = Math.ceil(part.length / 2);
      if (!light.length) push(repo, `${halves}${limit}`, git(repo, 'rev-parse', 'origin/main'));
      continue;
    }
    // The commit stays reachable, so that the next round repairs this text.
    for (const w of guilty.flat()) {
      push(repo, `refs/line/left/${w.issue}`, w.commit);
      const comments = await a.gh.listComments(w.issue);
      const now = readCounters(comments, a.login);
      const { counters, state } = countFailure(now);
      const failed: Failed = { head: w.commit, level: now.level };
      await a.gh.addComment(w.issue, `<!-- assembly-line:failed ${JSON.stringify(failed)} -->\n${fault}`.slice(0, 60_000));
      await mark(a, issues.get(w.issue)!, state, counters);
      out.back.push(w.issue);
    }
    // Whatever was written on top of it no longer fits and is written again as well.
    fetchAll(repo);
    for (const w of without(guilty.flat().map((x) => x.issue))) {
      await mark(a, issues.get(w.issue)!, 'working');
      out.back.push(w.issue);
    }
    limit = size;
  }
}

/** The version before comes back through a pull request of its own, because the main branch takes nothing else. */
async function takeBack(a: App, repo: string, merge: string, first: Issue, numbers: number[], why: string, world: World): Promise<boolean> {
  for (const n of numbers) await a.gh.reopen(n); // the merge closed them, and a pull request may only name an open issue
  for (let i = 0; i < 3; i++) {
    fetchAll(repo);
    git(repo, 'checkout', '-q', '-f', '--detach', 'origin/main');
    try {
      git(repo, ...AS, 'revert', '--no-edit', merge);
    } catch {
      git(repo, 'revert', '--abort');
      await halt(a, first, `${why}\nIt could not be undone by script: the same files changed again.`);
      return false;
    }
    const back = await through(a, repo, `line/back-${merge.slice(0, 7)}`, git(repo, 'rev-parse', 'HEAD'), `Undo ${merge.slice(0, 7)}`, [first.number], why, world, world.minutes);
    if (back.behind) continue;
    if (!back.ok) {
      await halt(a, first, `${why}\nThe undo did not pass its tests: ${back.why}`);
      return false;
    }
    await a.gh.reopen(first.number);
    fetchAll(repo);
    const faults = await liveFaults(a, back.merge!, repo, world);
    if (!faults.length) return true;
    await halt(a, first, `After the undo: ${faults.join('; ')}`);
    return false;
  }
  await halt(a, first, `${why}\nThe main branch moved three times during the undo.`);
  return false;
}
