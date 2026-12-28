import { readFileSync } from 'node:fs';
import { loadConfig, type Config } from './config.js';
import { inside, loadDesign, type Design } from './design.js';
import { countFailure, handover, startLevel } from './fix.js';
import { HttpError, type Call, type GitHub, type Issue } from './github.js';
import { afterDecline, gate, ownersWord, redChecks, type Review } from './merge/gate.js';
import { classify, joinChecks, type FileChange, type PackageJson } from './merge/classify.js';
import { nextStep } from './merge/updates.js';
import { undo, UndoConflict } from './live/undo.js';
import { afterCorrection } from './level3.js';
import { licenceReasons } from './check/scan.js';
import { TESTS } from './check.js';
import { notifyOwner } from './notify.js';
import { designPath } from './product.js';
import { branchOf, publish, startCheck } from './publish.js';
import { toQueue } from './queue.js';
import { afterFailedReview } from './rework.js';
import { isProof } from './review/proof.js';
import { pickNext, type Switches } from './scheduler.js';
import { HALT, readCounters, setState, stateOf, type Comment, type Counters, type State } from './state.js';
import { notReady, type Start } from './stations.js';
import { updateSummary } from './summary.js';
import { readTicket, type Ticket } from './ticket/format.js';
import type { Accounts } from './trust.js';

/** The jobs that hold the app's key. They read files and results and write to GitHub; they run nothing of the product. */
export interface App {
  gh: GitHub;
  call: Call;
  /** starts and repeats runs, with the run's own token, so the app needs no further right */
  actions: Call;
  /** the organisation or person the product belongs to */
  owner: string;
  accounts: Accounts;
  login: string;
  switches: Switches;
  /** link to this run */
  run: string;
}

const FAILED = /^<!-- assembly-line:failed (\{.*?\}) -->\n/;
export interface Failed { head: string; level: 1 | 2 | 3 }

export async function textAt(call: Call, path: string, ref: string): Promise<string | undefined> {
  try {
    const f = await call<{ sha: string }>('GET', `/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${ref}`);
    const blob = await call<{ content: string }>('GET', `/git/blobs/${f.sha}`); // unlike contents, not limited to 1 MB
    return Buffer.from(blob.content, 'base64').toString('utf8');
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return undefined;
    throw e;
  }
}

export async function settings(a: App, ref: string): Promise<{ config: Config; design: Design }> {
  const text = await textAt(a.call, '.assembly/config.json', ref);
  if (!text) throw new Error('the product has no .assembly/config.json');
  const config = loadConfig(text);
  return { config, design: loadDesign((await textAt(a.call, designPath(config), ref)) ?? '') };
}

export const mainHead = async (call: Call) => (await call<{ object: { sha: string } }>('GET', '/git/ref/heads/main')).object.sha;
export const again = (a: App, ticket = '') => a.actions('POST', '/actions/workflows/line.yml/dispatches', { ref: 'main', inputs: { ticket } });

/** Moves the ticket and says so in its one comment; the owner is told where a state needs him. */
export async function to(a: App, issue: Issue, state: State, change: (c: Counters) => Counters = (c) => c): Promise<void> {
  if (stateOf(issue.labels) !== state) await setState(a.gh, issue, state);
  await updateSummary(a.gh, issue.number, a.login, (c) => ({ ...change(c), outcome: state, ...(state === 'live' ? { finishedAt: new Date().toISOString() } : {}) }));
  await notifyOwner(a.gh, issue.number, state, a.accounts.owner, a.login);
}

/** Was the failure of this version counted before? */
const counted = (comments: Comment[], login: string, head: string) => comments.some((c) => c.author === login && c.body.includes(`"head":"${head}"`));

/** The last failed test after a pull request or a deploy, so that the next try can repair it. */
export async function lastFailure(a: App, issue: Issue, ticket: Ticket): Promise<Pick<Start, 'last' | 'failures'>> {
  const found = (await a.gh.listComments(issue.number)).filter((c) => c.author === a.login && FAILED.test(c.body)).at(-1);
  if (!found) return { failures: [] };
  const { head, level } = JSON.parse(FAILED.exec(found.body)![1]!) as Failed;
  const failed = found.body.replace(FAILED, '');
  const files: [string, string][] = [];
  for (const path of [...ticket.change, ...ticket.create].filter((f) => !isProof(f) && !f.endsWith('.md'))) {
    const text = await textAt(a.call, path, head);
    if (text !== undefined) files.push([path, text]);
  }
  return { last: { files, failed }, failures: [{ level, failed, files }] };
}

/** Marks the ticket as being in work. */
export async function take(a: App, issue: Issue): Promise<Issue> {
  for (const state of ['ready', 'working'] as const) {
    const from = stateOf(issue.labels);
    if (from !== 'working' && !(from === 'waiting-quota' && state === 'ready') && from !== state) {
      await setState(a.gh, issue, state);
      issue = await a.gh.getIssue(issue.number);
    }
  }
  return issue;
}

/** It has an open pull request, or an open undo, whose tests did not fail yet. */
async function inTests(a: App, issue: Issue): Promise<boolean> {
  const open = new Map((await all<Pull>(a.call, '/pulls?state=open&base=main')).map((p) => [p.head.ref, p.head.sha]));
  const head = open.get(branchOf(issue.number));
  return open.has(`line/undo-${issue.number}`) || (head !== undefined && !counted(await a.gh.listComments(issue.number), a.login, head));
}

const JUST_STARTED = 15 * 60_000;

/** Somebody works on this ticket: a run that began or was ordered a moment ago, or the tests of its pull request. */
async function busy(a: App, issue: Issue): Promise<boolean> {
  if (issue.updatedAt && Date.now() - Date.parse(issue.updatedAt) < JUST_STARTED) return true;
  if (await inTests(a, issue)) return true;
  const run = /\/actions\/runs\/(\d+)$/.exec(readCounters(await a.gh.listComments(issue.number), a.login).runs?.at(-1) ?? '')?.[1];
  return run !== undefined && !a.run.endsWith(`/${run}`) && (await a.call<Run>('GET', `/actions/runs/${run}`)).status !== 'completed';
}

/** Chooses the next ticket, or takes the one named, and gives everything the other jobs need. */
export async function pick(a: App, wanted?: number): Promise<Start | undefined> {
  if (a.switches.stopped || (a.switches.paused && !wanted)) return undefined;
  const issues = await a.gh.listTickets();
  if (issues.some((i) => i.labels.includes(HALT))) return undefined; // also for a ticket the owner named
  if (issues.some((i) => !i.closed && stateOf(i.labels) === 'written')) return undefined; // the run of the whole backlog is at work
  const base = await mainHead(a.call);
  const { config, design } = await settings(a, base);
  if (config.oneRun && !wanted) return undefined;
  const tree = await a.call<{ tree: { path: string }[] }>('GET', `/git/trees/${base}?recursive=1`);
  const paths = new Set(tree.tree.map((t) => t.path));
  const held = (i: Issue) => notReady(i.body, (p) => paths.has(p), design.storedData, config);
  let issue: Issue | undefined;
  if (wanted) {
    issue = issues.find((i) => i.number === wanted);
    const state = issue && stateOf(issue.labels);
    if (!issue || !state || !['inbox', 'ready', 'working', 'waiting-quota'].includes(state) || !toQueue([issue], a.accounts, a.login).length) return undefined;
    const merged = (n: number) => issues.some((i) => i.number === n && ['merged', 'live'].includes(stateOf(i.labels) ?? ''));
    const open = readTicket(issue.body).ticket.blockedBy.filter((n) => !merged(n));
    const waits = open.length ? `it waits for ${open.map((n) => `#${n}`).join(', ')}` : held(issue);
    const why = state === 'inbox' || state === 'ready' ? waits : undefined;
    if (why) throw new Error(`#${wanted} cannot start: ${why}`);
    if (state === 'working' && (await inTests(a, issue))) return undefined; // started twice
  } else {
    const places = config.atOnce ?? 1;
    const mine = issues.filter((i) => toQueue([i], a.accounts, a.login).length);
    const at = (state: State) => mine.filter((i) => stateOf(i.labels) === state);
    const lost: Issue[] = [];
    for (const i of at('working')) if (!(await busy(a, i))) lost.push(i);
    // A ticket whose start was lost, or that waited for the free limit, goes on before a new one begins.
    const waited = at('waiting-quota').slice(0, Math.max(0, places - at('working').length));
    // An issue of the approved backlog is ready as soon as the architect's scenario check for it is on the main branch.
    const queue = toQueue(issues, a.accounts, a.login).map((q) => (q.state === 'inbox' && !held(issues.find((i) => i.number === q.number)!) ? { ...q, state: 'ready' as const } : q));
    const next = pickNext(queue, a.switches, places - waited.length);
    const chosen = [...lost, ...waited, ...next.map((n) => issues.find((i) => i.number === n)!)];
    if (places === 1) issue = chosen[0];
    else {
      // This run only hands out the work, so that the next hand-out never waits for a ticket. Every ticket gets a run of its own.
      for (const i of chosen) {
        await take(a, i);
        await again(a, String(i.number));
      }
      console.log(`started: ${chosen.map((i) => `#${i.number}`).join(', ') || 'none'}`);
    }
    if (!issue) return undefined;
  }
  issue = await take(a, issue);
  await a.gh.reopen(issue.number); // the merge of an undo closes it, and a pull request may only name an open issue
  const { ticket } = readTicket(issue.body);
  const counters = await updateSummary(a.gh, issue.number, a.login, (c) => ({
    ...c, startedAt: c.startedAt ?? new Date().toISOString(), runs: [...(c.runs ?? []), a.run], outcome: 'in progress',
    level: c.level === 1 ? startLevel(ticket) : c.level,
  }));
  return { issue: issue.number, title: issue.title, body: issue.body, base, counters, result: 'open', why: [], ...(await lastFailure(a, issue, ticket)) };
}

const BROKE = 'The run broke before it had a result';

/** After the last job of a start: publish, start again, wait, or hand over to the architect. */
export async function finish(a: App, s: Start | undefined, number: number): Promise<void> {
  const issue = await a.gh.getIssue(number);
  if (stateOf(issue.labels) !== 'working') return; // it was stopped or moved by hand meanwhile
  if (!s) {
    // Most breaks pass by themselves, such as a package that did not download. The hourly run tries once more.
    const before = (await a.gh.listComments(number)).filter((c) => c.author === a.login).at(-1)?.body.startsWith(BROKE);
    await a.gh.addComment(number, `${BROKE}: ${a.run}`);
    return before ? to(a, issue, 'for-architect') : undefined;
  }
  const keep = (c: Counters): Counters => ({ ...s.counters, runs: c.runs, startedAt: c.startedAt });
  const architect = async (why: string[]) => {
    const tried = s.failures.map((f) => ({ ...f, files: new Map(f.files) }));
    await a.gh.addComment(number, `**For the architect**\n${why.map((w) => `- ${w}`).join('\n')}${tried.length ? `\n\n${handover(tried)}` : ''}`.slice(0, 60_000));
    await to(a, issue, 'for-architect', keep);
    await again(a); // its place is free
  };
  if (s.result === 'waiting-quota') return to(a, issue, 'waiting-quota', keep); // not a word to the others: they use the same limit
  if (s.result === 'for-architect') return architect(s.why);
  if (s.result === 'reworked') {
    await a.gh.setBody(number, s.body);
    await updateSummary(a.gh, number, a.login, keep);
    await again(a, String(number));
    return;
  }
  if (s.result === 'open') {
    if (afterFailedReview(s.counters) === 'for-architect') return architect(s.why);
    await updateSummary(a.gh, number, a.login, keep);
    await again(a, String(number));
    return;
  }
  if (s.result !== 'passed' || !s.files) return architect(['the start ended without a result']);
  const { ticket } = readTicket(s.body);
  const { config } = await settings(a, s.base);
  const pull = await publish(a.call, a.owner, {
    issue: number, title: s.title, ticket, base: s.base, files: new Map(s.files), proofs: [...[...ticket.change, ...ticket.create].filter(isProof), ...(s.given ?? [])],
    labels: config.pullRequest?.labels ?? [], run: a.run,
  });
  await updateSummary(a.gh, number, a.login, (c) => ({ ...keep(c), outcome: `in tests: #${pull.number}` }));
}

export interface Pull { number: number; title: string; user: { login: string }; draft: boolean; head: { sha: string; ref: string; repo: { full_name: string } | null }; base: { repo: { full_name: string } }; labels: { name: string }[]; mergeable?: boolean | null }
interface Run { id: number; name: string; path: string; status: string; run_attempt: number }
interface Job { id: number; name: string; conclusion: string | null; steps?: { name: string; conclusion: string | null }[] }
interface CheckRun { id: number; name: string; conclusion: string | null; completed_at: string | null; app: { slug: string } }

export async function all<T>(call: Call, path: string, list: (page: unknown) => T[] = (p) => p as T[]): Promise<T[]> {
  const found: T[] = [];
  for (let page = 1; ; page++) {
    const part = list(await call<unknown>('GET', `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`));
    found.push(...part);
    if (part.length < 100) return found;
  }
}

export interface RawFile { filename: string; status: string; previous_filename?: string; changes: number; sha?: string }
const toChange = (f: RawFile): FileChange => ({
  path: f.filename, oldPath: f.previous_filename,
  status: f.status === 'added' ? 'added' : f.status === 'removed' ? 'deleted' : f.status === 'renamed' ? 'renamed' : 'modified',
  exact: f.status === 'renamed' && f.changes === 0, blob: f.sha,
});

/** How the steps of the line's own test job ended on this commit. The newest run counts. */
async function testSteps(a: App, head: string): Promise<{ steps: Map<string, string>; run?: Run; job?: Job }> {
  const { workflow_runs: runs } = await a.call<{ workflow_runs: Run[] }>('GET', `/actions/runs?head_sha=${head}&event=pull_request&per_page=100`);
  const mine = runs.filter((r) => r.path.startsWith('.github/workflows/line.yml')).sort((x, y) => y.id - x.id)[0];
  if (!mine) return { steps: new Map() };
  const jobs = await all<Job>(a.call, `/actions/runs/${mine.id}/jobs`, (p) => (p as { jobs: Job[] }).jobs);
  const job = jobs.find((j) => j.name === 'tests' || j.name.endsWith(' / tests'));
  const steps = new Map((job?.steps ?? []).filter((s) => (TESTS as readonly string[]).includes(s.name)).map((s) => [s.name, s.conclusion ?? 'running']));
  return { steps, run: mine, ...(job ? { job } : {}) };
}

export async function productChecks(a: App, head: string): Promise<{ found: Map<string, string | null>; ids: Map<string, number>; running: string[] }> {
  const runs = (await all<CheckRun>(a.call, `/commits/${head}/check-runs?filter=latest`, (p) => (p as { check_runs: CheckRun[] }).check_runs)).sort((x, y) => x.id - y.id);
  const { workflow_runs: flows } = await a.call<{ workflow_runs: Run[] }>('GET', `/actions/runs?head_sha=${head}&event=pull_request&per_page=100`);
  const running = flows.filter((r) => r.status !== 'completed' && !r.path.startsWith('.github/workflows/line.yml')).map((r) => r.name);
  return { running, found: new Map(runs.map((r) => [r.name, r.conclusion])), ids: new Map(runs.filter((r) => r.app.slug === 'github-actions').map((r) => [r.name, r.id])) };
}

/** What the failed step of a job printed up to its first error, without times, colours and what passed. */
export function logTail(log: string, lines = 60): string {
  const plain = log.replace(/^\ufeff?\d{4}-\d\d-\d\dT[\d:.]+Z /gm, '').replace(/\u001b\[[\d;]*m/g, '').split('\n');
  const at = plain.findIndex((l) => l.startsWith('##[error]'));
  const end = at < 0 ? plain.length : at + 1;
  const start = plain.slice(0, end).lastIndexOf('##[endgroup]') + 1; // before it stand the commands and the environment
  return plain.slice(start, end).filter((l) => !/^ok\b/.test(l)).slice(-lines).join('\n').trim();
}

/** A pull request or a deploy failed: one try is counted, the log is kept, and the coder starts again or the architect gets it. */
async function sendBack(a: App, issue: Issue, head: string, text: string, count: (c: Counters) => { counters: Counters; state: State }): Promise<void> {
  const comments = await a.gh.listComments(issue.number);
  if (counted(comments, a.login, head)) return;
  const now = readCounters(comments, a.login);
  const mark: Failed = { head, level: now.level };
  await a.gh.addComment(issue.number, `<!-- assembly-line:failed ${JSON.stringify(mark)} -->\n${text.slice(0, 50_000)}`);
  const { counters, state } = count(now);
  await to(a, issue, state, () => counters);
  if (state === 'working') await again(a, String(issue.number));
}

/** The version the owner saw, and the ones that only took in the main branch since: nobody but GitHub writes such a merge here. */
export async function sameChange(a: App, branch: string, head: string): Promise<string[]> {
  const same = [head];
  for (;;) {
    const { message, parents } = await a.call<{ message: string; parents: { sha: string }[] }>('GET', `/git/commits/${same.at(-1)!}`);
    if (parents.length !== 2 || !message.startsWith(`Merge branch 'main' into ${branch}`)) return same;
    same.push(parents[0]!.sha);
  }
}

export interface Merged { issue: number; merge: string; undone: boolean }

/**
 * Looks at every pull request of the line and of Dependabot and does the next step of each. It can run at any time:
 * the facts come from GitHub, not from the event that started it. At most one ticket merges, because its live check follows.
 */
export async function lookAtPulls(a: App, failedText: (head: string) => string | undefined): Promise<Merged | undefined> {
  const pulls = (await all<Pull>(a.call, '/pulls?state=open&base=main')).filter((p) => !p.draft && p.head.repo?.full_name === p.base.repo.full_name);
  const main = await mainHead(a.call);
  const { config, design } = await settings(a, main);
  const outdated: (() => Promise<void>)[] = [];
  let testing = false;
  let merged: Merged | undefined;
  for (const p of pulls) {
    const mine = /^line\/(undo-)?(\d+)$/.exec(p.head.ref);
    const update = p.user.login === 'dependabot[bot]';
    if (!mine && !update) continue;
    const head = p.head.sha;
    const raw = await all<RawFile>(a.call, `/pulls/${p.number}/files`);
    const behind = (await a.call<{ behind_by: number }>('GET', `/compare/main...${head}`)).behind_by;
    const checks = await productChecks(a, head);
    const wanted = config.pullRequest?.checks ?? [];
    const labels = config.pullRequest?.labels ?? [];
    const merge = async (title: string) => (await a.call<{ sha: string }>('PUT', `/pulls/${p.number}/merge`, { merge_method: 'squash', sha: head, commit_title: `${title} (#${p.number})` })).sha;
    const upToDate = async () => {
      await a.call('PUT', `/pulls/${p.number}/update-branch`, { expected_head_sha: head });
      await startCheck(a.call, p.number, labels, true);
    };
    if (update) {
      if (a.switches.stopped) continue;
      const { mergeable } = await a.call<Pull>('GET', `/pulls/${p.number}`);
      const step = nextStep({ author: p.user.login, files: raw.map((f) => f.filename), behind, conflict: mergeable === false, labels: p.labels.map((l) => l.name), found: checks.found, running: checks.running }, wanted);
      console.log(`#${p.number}: ${step.do}${'why' in step ? `, ${step.why}` : ''}`);
      if (step.do === 'merge') {
        await merge(p.title);
        break; // the main branch moved, so every other result is old
      }
      if (step.do === 'start the check') await startCheck(a.call, p.number, labels, true);
      if (step.do === 'bring up to date') await upToDate();
      continue;
    }
    const number = Number(mine![2]);
    const undone = mine![1] !== undefined;
    if (undone && p.user.login !== a.login) continue;
    const issue = await a.gh.getIssue(number);
    const changes = joinChecks(raw.map(toChange));
    const packages: Record<string, PackageJson> = {};
    for (const c of changes.filter((x) => /(^|\/)package\.json$/.test(x.path))) packages[c.path] = { before: await textAt(a.call, c.path, main), after: await textAt(a.call, c.path, head) };
    const stored = changes.filter((c) => [c.path, c.oldPath ?? c.path].some((f) => [...design.storedData].some((d) => inside(f, d)))).map((c) => `stored data: ${c.path}`);
    // An undo brings back files that were on the main branch before, so nobody has to judge them again.
    const reasons = undone ? [] : [...classify(changes, config, packages).reasons, ...stored, ...(await licenceReasons(changes, (path, when) => textAt(a.call, path, when === 'before' ? main : head)))];
    const { word, text } = ownersWord(await all<Review>(a.call, `/pulls/${p.number}/reviews`), a.accounts.owner, reasons.length ? await sameChange(a, p.head.ref, head) : [head]);
    const { steps, run, job } = await testSteps(a, head);
    if (job?.conclusion === 'failure' && ![...steps.values()].includes('failure') && run!.status === 'completed' && run!.run_attempt < 3) {
      // Something around the tests broke, such as a download. That says nothing about the change, so it is tested again.
      console.log(`#${p.number}: the tests did not run to their end`);
      if (!a.switches.stopped) await a.actions('POST', `/actions/runs/${run!.id}/rerun-failed-jobs`);
      continue;
    }
    if (job?.conclusion === 'failure' && ![...steps.values()].includes('failure') && run!.status === 'completed' && !undone && stateOf(issue.labels) === 'working') {
      await a.gh.addComment(number, `**For the architect**\nThe tests of [the change](https://github.com/${p.base.repo.full_name}/pull/${p.number}) did not run to their end three times. Something around them is broken, not the change.`);
      await to(a, issue, 'for-architect');
      continue;
    }
    const verdict = gate({ tests: steps, checks: { wanted, found: checks.found, running: checks.running }, behind, reasons, owner: word, stopped: a.switches.stopped });
    console.log(`#${p.number}: ${verdict.do}${'why' in verdict ? `, ${verdict.why}` : ''}`);
    if (verdict.do === 'test again') outdated.push(upToDate);
    if (verdict.do === 'wait' && !behind) testing = true;
    if (verdict.do === 'ask the owner' && stateOf(issue.labels) === 'working') {
      await a.gh.addComment(number, `Every test passed. The owner decides, because of: ${verdict.why}. Approve or decline [the change](https://github.com/${p.base.repo.full_name}/pull/${p.number}) there.`);
      await to(a, issue, 'waiting-owner');
    }
    if (verdict.do === 'back to the coder') {
      if (undone) {
        await halt(a, issue, `The undo did not pass its tests: ${verdict.why}`);
        continue;
      }
      if (word === 'declined') {
        await sendBack(a, issue, head, `The owner declined this version: ${text || 'no reason given'}`, afterDecline);
        continue;
      }
      const jobLog = async (id: number) => logTail(await a.call<string>('GET', `/actions/jobs/${id}/logs`));
      const own = [...steps.values()].includes('failure');
      const logs: string[] = own ? [failedText(head) ?? (await jobLog(job!.id))] : [];
      for (const c of redChecks(checks.found)) {
        const id = checks.ids.get(c);
        logs.push(`[${c}]\n${id ? await jobLog(id) : 'it failed without a log'}`);
      }
      await sendBack(a, issue, head, logs.filter(Boolean).join('\n\n') || verdict.why, countFailure);
    }
    if (verdict.do === 'merge') {
      const sha = await merge(p.title);
      if (!undone) await to(a, { ...issue, labels: issue.labels }, 'merged');
      merged = { issue: number, merge: sha, undone };
      testing = false; // what is in tests now is behind as well
      if (!undone) await again(a); // a ticket that waited for this one may start
    }
  }
  // One after the other: each merge makes all the others old again. The oldest pull request comes last in the list.
  if (!testing && !a.switches.stopped) await outdated.at(-1)?.();
  return merged;
}

/** The hourly run looks for a merged ticket whose live check never ended, for example because the line was stopped. */
export async function lostLiveCheck(a: App): Promise<Merged | undefined> {
  const issue = a.switches.stopped ? undefined : (await a.gh.listTickets()).find((i) => stateOf(i.labels) === 'merged' && toQueue([i], a.accounts, a.login).length);
  return issue && { issue: issue.number, merge: await mergeOf(a, issue.number), undone: false };
}

export async function halt(a: App, issue: Issue, why: string): Promise<void> {
  if (issue.labels.includes(HALT)) return;
  await a.gh.addComment(issue.number, `@${a.accounts.owner} The live product may be broken and the line stopped. ${why}\n\nWhen it is repaired, take the label "${HALT}" away.`);
  await a.gh.setLabels(issue.number, [...issue.labels, HALT]);
}

export const changesAt = async (call: Call, commit: string): Promise<FileChange[]> =>
  (await all<RawFile>(call, `/commits/${commit}`, (p) => (p as { files?: RawFile[] }).files ?? [])).map(toChange);

/** What the live check found decides: finished, or the version before comes back and the coder gets one more try. */
export async function afterLive(a: App, m: Merged, faults: string[]): Promise<void> {
  const issue = await a.gh.getIssue(m.issue);
  if (!m.undone && stateOf(issue.labels) !== 'merged') return; // checked by another run meanwhile
  if (m.undone) {
    if (faults.length) return halt(a, issue, `After the undo: ${faults.join('; ')}`);
    await a.gh.reopen(m.issue); // the merge of the undo closed it
    if (stateOf(issue.labels) === 'working') await again(a, String(m.issue));
    return;
  }
  if (!faults.length) {
    await to(a, issue, 'live');
    return;
  }
  await undoTicket(a, issue, m.merge, `The live check failed: ${faults.join('; ')}`, true);
}

/** Used by the line after a failed live check and by the owner's button. Stored data stays as it is. */
export async function undoTicket(a: App, issue: Issue, merge: string, why: string, count: boolean): Promise<void> {
  const { config, design } = await settings(a, 'main');
  const { ticket } = readTicket(issue.body);
  const data = [...ticket.change, ...ticket.create, ...ticket.remove].some((f) => design.storedData.some((d) => inside(f, d)));
  if (data) await a.gh.addComment(issue.number, 'The undo brings back the code only. The stored data stays as this change left it.');
  await a.gh.reopen(issue.number); // a pull request may only name an open issue
  try {
    await undo(a.call, a.owner, issue.number, merge, config.pullRequest?.labels ?? [], why);
  } catch (e) {
    if (!(e instanceof UndoConflict)) throw e;
    return halt(a, issue, `${why} It could not be undone by script: ${e.message}`);
  }
  const comments = await a.gh.listComments(issue.number);
  await a.gh.addComment(issue.number, `<!-- assembly-line:failed ${JSON.stringify({ head: merge, level: readCounters(comments, a.login).level } satisfies Failed)} -->\n${why}`);
  const next = count ? countFailure(readCounters(comments, a.login)) : { counters: readCounters(comments, a.login), state: 'waiting-owner' as State };
  await to(a, issue, next.state, () => next.counters);
}

/** The commit that merged a ticket: the newest merged pull request of its branch. */
export async function mergeOf(a: App, issue: number): Promise<string> {
  const pulls = await a.call<{ merged_at: string | null; merge_commit_sha: string }[]>('GET', `/pulls?state=closed&head=${a.owner}:${encodeURIComponent(branchOf(issue))}&sort=updated&direction=desc`);
  const found = pulls.filter((p) => p.merged_at).sort((x, y) => y.merged_at!.localeCompare(x.merged_at!))[0];
  if (!found) throw new Error(`no merged change of #${issue} was found, so there is nothing to undo`);
  return found.merge_commit_sha;
}

/**
 * Claude or the architect corrected an issue or its check: it starts again, once. The second time the owner is told. In
 * the run of a backlog a round sees by itself that the words changed (openRound); this is for issues tried before it could.
 */
export async function corrected(a: App, number: number): Promise<void> {
  const issue = await a.gh.getIssue(number);
  const from = stateOf(issue.labels);
  const inRun = (await settings(a, 'main')).config.oneRun === true;
  if (from !== 'for-architect' && !(inRun && from === 'working')) throw new Error(`#${number} is not with the architect`);
  const { counters, state } = afterCorrection(readCounters(await a.gh.listComments(number), a.login));
  await to(a, issue, state, () => ({ ...counters, ...(inRun ? { told: '' } : {}) }));
}

export const failedFile = (path: string) => (): string | undefined => {
  try {
    return readFileSync(path, 'utf8') || undefined;
  } catch {
    return undefined; // the tests did not fail, or did not run here
  }
};
