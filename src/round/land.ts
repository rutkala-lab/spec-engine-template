import { halt, logTail, productChecks, settings, type App, type Failed, type Pull } from '../app.js';
import { countFailure } from '../fix.js';
import { HttpError, type Issue } from '../github.js';
import { checkLive, deploys, deployState, pageFaults } from '../live/check.js';
import { buildTables, storedStep, type Action } from '../live/stored.js';
import { redChecks } from '../merge/gate.js';
import { wholeGroup } from '../plan.js';
import { git } from '../product.js';
import { startCheck } from '../publish.js';
import { HALT, readCounters, stateOf } from '../state.js';
import { readTicket } from '../ticket/format.js';
import { solvedOf } from '../stations.js';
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
const CHECKS = 75;

/** The product builds its stored tables only a few times a day, and a build takes hours. */
const MANY = 40;
/** Tests, copy and one full build of the first product took up to three hours; with less left the job would end in the middle. */
const HOURS = 200;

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

type Result = { ok: true } | { ok: false; why: string };

type Passed = Result & { merge?: string; behind?: boolean; unready?: string };

/** Opens a pull request of the line for a commit, waits for every check, and merges it when all are green. `ready` runs just before the merge and may refuse it. */
async function through(a: App, repo: string, branch: string, head: string, title: string, issues: number[], why: string, world: World, ready?: () => Promise<string | undefined>): Promise<Passed> {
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
  for (let left = world.minutes * 2; ; left--) {
    const { found, ids, running } = await productChecks(a, head);
    const red = [...(found.get('line / tests') === 'failure' ? ['line / tests'] : []), ...redChecks(found)];
    if (red.length && !running.length) {
      const logs: string[] = [];
      for (const name of red) logs.push(`[${name}]\n${ids.has(name) ? logTail(await a.call<string>('GET', `/actions/jobs/${ids.get(name)}/logs`)) : 'it failed without a log'}`);
      return end({ ok: false, why: logs.join('\n\n') });
    }
    if (!red.length && !running.length && wanted.every((w) => found.get(w) === 'success')) break;
    if (left <= 0) return end({ ok: false, why: `these checks did not end in ${world.minutes} minutes: ${wanted.filter((w) => found.get(w) !== 'success').concat(running).join(', ')}` });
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
export async function land(a: App, repo: string, world: World): Promise<Landed> {
  const { config } = await settings(a, 'main');
  const size = config.group ?? 20;
  const stores = await storesData(a);
  const out: Landed = { live: [], back: [], waits: [] };
  let limit = size; // for what stores nothing; the stored tables are built rarely, so everything that needs them goes together
  /** issues that wait for another day, with the reason */
  const late = new Map<number, string>();
  let built = false; // a second build would not end within the time of the job
  // The tables are built a few times a day, so how far a red group was halved is kept as a mark in git.
  const halves = 'refs/line/stored-limit/';
  const small = () => Math.min(...git(repo, 'ls-remote', 'origin', `${halves}*`).split('\n').filter(Boolean).map((x) => Number(x.split(halves)[1])));
  for (let turn = 1; ; turn++) {
    const issues = new Map((await a.gh.listTickets()).map((i) => [i.number, i]));
    if (a.switches.stopped || [...issues.values()].some((i) => i.labels.includes(HALT))) throw new Error('the line is stopped');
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
    const save = () => { marked = true; return tables('save'); };
    const done = await through(a, repo, `line/group-${a.run.split('/').at(-1)}-${turn}`, head, title, numbers, 'Written and tested by the run of the backlog', world, light.length ? undefined : save);
    let fault = done.ok ? undefined : done.why;
    if (marked && !done.merge) await tables('end');
    if (done.unready) {
      // Nothing was merged. The next run of the day after tries again.
      for (const n of heavy) late.set(n, `the stored tables could not be marked, so nothing was changed: ${done.unready}`);
      continue;
    }
    if (done.behind) continue;
    if (done.merge) {
      fetchAll(repo);
      const faults = await liveFaults(a, done.merge, repo, world);
      if (!light.length) built = true;
      if (!light.length && !faults.length) faults.push(...[(await buildTables(a, config.stored!, world.wait)) ?? (await tables('check'))].filter((f) => f !== undefined));
      if (!faults.length) {
        if (!light.length) await tables('end');
        for (const n of numbers) await mark(a, issues.get(n)!, 'live');
        without(numbers);
        out.live.push(...numbers);
        limit = Math.min(size, limit * 2);
        continue;
      }
      fault = `The live check failed: ${faults.join('; ')}`;
      if (!(await takeBack(a, repo, done.merge, issues.get(numbers[0]!)!, numbers, fault, world))) throw new Error('the version before could not be brought back');
      if (!light.length) {
        const lost = await tables('restore');
        if (lost) {
          await halt(a, issues.get(numbers[0]!)!, `The code is back, but the stored tables are not: ${lost}\nThe copy ${copy} is still there.`);
          throw new Error('the stored tables could not be brought back');
        }
        await tables('end');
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
    const back = await through(a, repo, `line/back-${merge.slice(0, 7)}`, git(repo, 'rev-parse', 'HEAD'), `Undo ${merge.slice(0, 7)}`, [first.number], why, world);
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
