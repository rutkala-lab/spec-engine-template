import { halt, logTail, productChecks, settings, type App, type Failed, type Pull } from '../app.js';
import { countFailure } from '../fix.js';
import type { Issue } from '../github.js';
import { checkLive, deploys, deployState, pageFaults } from '../live/check.js';
import { redChecks } from '../merge/gate.js';
import { wholeGroup } from '../plan.js';
import { git } from '../product.js';
import { startCheck } from '../publish.js';
import { HALT, readCounters } from '../state.js';
import { readTicket } from '../ticket/format.js';
import { AS, drop, fetchAll, keep, push, replay, writtenOn, type Written } from './branch.js';
import { isDone, mark, storesData } from './round.js';

/** What the outside gives: waiting, and how the pages of the product look. */
export interface World { wait(ms: number): Promise<void>; pages: typeof pageFaults; minutes: number }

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

/** Opens a pull request of the line for a commit, waits for every check, and merges it when all are green. */
async function through(a: App, repo: string, branch: string, head: string, title: string, issues: number[], why: string, world: World): Promise<Result & { merge?: string; behind?: boolean }> {
  const { config } = await settings(a, 'main');
  push(repo, `refs/heads/${branch}`, head);
  const base = git(repo, 'rev-parse', 'origin/main');
  const body = `${issues.map((n) => `Closes #${n}`).join('\n')}\n\n${why}: ${a.run}`;
  const open = await a.call<Pull[]>('GET', `/pulls?state=open&head=${a.owner}:${encodeURIComponent(branch)}`);
  const pull = open[0] ?? (await a.call<Pull>('POST', '/pulls', { title, head: branch, base: 'main', body }));
  await startCheck(a.call, pull.number, config.pullRequest?.labels ?? [], open.length > 0);
  const wanted = ['line / tests', ...(config.pullRequest?.checks ?? [])];
  const end = async (result: Result & { merge?: string; behind?: boolean }) => {
    if (!result.ok || result.behind) await a.call('PATCH', `/pulls/${pull.number}`, { state: 'closed' });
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
  const main = (await a.call<{ object: { sha: string } }>('GET', '/git/ref/heads/main')).object.sha;
  if (main !== base) return end({ ok: true, behind: true }); // something else was merged meanwhile, so the tests saw another product
  const { sha } = await a.call<{ sha: string }>('PUT', `/pulls/${pull.number}/merge`, { merge_method: 'squash', sha: head, commit_title: `${title} (#${pull.number})` });
  return end({ ok: true, merge: sha });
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
  let limit = size;
  for (let turn = 1; ; turn++) {
    const issues = new Map((await a.gh.listTickets()).map((i) => [i.number, i]));
    if (a.switches.stopped || [...issues.values()].some((i) => i.labels.includes(HALT))) throw new Error('the line is stopped');
    fetchAll(repo);
    const alive = writtenOn(repo).filter((w) => issues.has(w.issue) && !isDone(issues.get(w.issue)!));
    const writer = new Map<string, number>();
    const before = new Map<number, number[]>();
    for (const w of alive) {
      before.set(w.issue, w.files.flatMap((f) => writer.get(f) ?? []));
      for (const f of w.files) writer.set(f, w.issue);
    }
    const ticket = (n: number) => readTicket(issues.get(n)!.body).ticket;
    const needs = (n: number) => [...new Set([...before.get(n)!, ...ticket(n).blockedBy.filter((b) => !issues.has(b) || !isDone(issues.get(b)!))])];
    const free = alive.filter((w) => config.commands.tables || !stores(ticket(w.issue)));
    const group = wholeGroup(free.map((w) => w.issue), needs);
    out.waits = alive.filter((w) => !group.has(w.issue)).map((w) => ({ issue: w.issue, why: free.includes(w) ? `needs ${needs(w.issue).filter((x) => !group.has(x)).map((x) => `#${x}`).join(', ')}` : 'it changes stored data, and the product cannot save a copy yet' }));
    if (!group.size) return out;
    const part: Written[] = [];
    let knots = 0;
    for (const unit of units(alive.filter((w) => group.has(w.issue)), needs)) {
      if (part.length && part.length + unit.length > limit) break;
      part.push(...unit);
      knots++;
    }
    const numbers = part.map((w) => w.issue);
    const chosen = alive.filter((w) => numbers.includes(w.issue)); // in the order they were written
    const { head, left } = replay(repo, 'origin/main', chosen);
    if (left.length) throw new Error(`these commits do not fit together: ${left.map((w) => `#${w.issue}`).join(', ')}`);
    const title = numbers.length === 1 ? issues.get(numbers[0]!)!.title : `${numbers.length} issues of the backlog, ${issues.get(numbers[0]!)!.title.split(':')[0]} and others`;
    console.log(`part ${turn}: ${numbers.map((n) => `#${n}`).join(' ')}`);
    const done = await through(a, repo, `line/group-${a.run.split('/').at(-1)}-${turn}`, head, title, numbers, 'Written and tested by the run of the backlog', world);
    let fault = done.ok ? undefined : done.why;
    if (done.behind) continue;
    if (done.merge) {
      fetchAll(repo);
      const faults = await liveFaults(a, done.merge, repo, world);
      if (!faults.length) {
        for (const n of numbers) await mark(a, issues.get(n)!, 'live');
        keep(repo, alive.filter((w) => !numbers.includes(w.issue)));
        out.live.push(...numbers);
        limit = Math.min(size, limit * 2);
        continue;
      }
      fault = `The live check failed: ${faults.join('; ')}`;
      if (!(await takeBack(a, repo, done.merge, issues.get(numbers[0]!)!, numbers, fault, world))) throw new Error('the version before could not be brought back');
    }
    if (knots > 1) {
      limit = Math.ceil(part.length / 2);
      continue;
    }
    // The commit stays reachable, so that the next round repairs this text.
    for (const w of chosen) {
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
    for (const w of keep(repo, alive.filter((x) => !numbers.includes(x.issue)))) {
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
