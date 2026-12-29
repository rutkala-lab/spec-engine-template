import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { HttpError, RateLimited, restGitHub } from '../src/github.js';
import { toBody, type BacklogTicket } from '../src/import.js';
import { main } from '../src/index.js';
import { alignIssues, directLinks, linkFaults, setLinks } from '../src/links.js';
import { fakeGitHub, issue } from './helpers.js';

const LINE = 'line[bot]';
const quick = async () => {};
const waits = (list: Record<string, string[]>) => Object.entries(list).map(([ticket_id, depends_on]) => ({ ticket_id, depends_on }) as BacklogTicket);
/** One issue for every entry, numbered from 1. */
const made = (list: Record<string, string[]>) => fakeGitHub(Object.keys(list).map((id, i) => issue({ number: i + 1, id: 1000 + i + 1, author: LINE, body: `<!-- task-id: ${id} -->` })));

const CHAIN = { A: [], B: ['A'], C: ['A', 'B'], D: ['C', 'A'] };

test('a link that follows from the others is left out', () => {
  assert.deepEqual(Object.fromEntries(directLinks(waits(CHAIN))), { A: [], B: ['A'], C: ['B'], D: ['C'] });
});

test('more links than GitHub allows are refused before anything is written', async () => {
  const list: Record<string, string[]> = { A: [] };
  for (let i = 0; i < 51; i++) list[`K-${i}`] = ['A'];
  const { gh, links } = made(list);
  await assert.rejects(setLinks(gh, waits(list), LINE, quick), /A: B-16 51 issues/);
  assert.equal(links.size, 0);
});

test('every issue gets the links of the backlog, and a second run changes nothing', async () => {
  const { gh, links } = made(CHAIN);
  assert.deepEqual(await setLinks(gh, waits(CHAIN), LINE, quick), { added: 3, removed: 0 });
  assert.deepEqual([...links], [[2, [1]], [3, [2]], [4, [3]]]);
  assert.deepEqual(await setLinks(gh, waits(CHAIN), LINE, quick), { added: 0, removed: 0 });
});

test('a link the backlog does not have goes, one to an issue outside the backlog stays', async () => {
  const { gh, links, issues } = made(CHAIN);
  issues.push(issue({ number: 9, id: 1009, author: 'rutkala' }));
  links.set(4, [1, 3, 9]);
  assert.deepEqual(await setLinks(gh, waits(CHAIN), LINE, quick), { added: 2, removed: 1 });
  assert.deepEqual(links.get(4), [3, 9]);
});

test('a closed issue is left as it is', async () => {
  const { gh, links, issues } = made(CHAIN);
  issues[1]!.closed = true;
  await setLinks(gh, waits(CHAIN), LINE, quick);
  assert.equal(links.has(2), false);
  assert.deepEqual(links.get(3), [2]);
});

test('setting links waits the time GitHub asks for', async () => {
  const { gh } = made(CHAIN);
  const add = gh.addBlocker;
  let first = true;
  gh.addBlocker = async (...args) => {
    if (first) { first = false; throw new RateLimited(7); }
    return add(...args);
  };
  const waited: number[] = [];
  assert.equal((await setLinks(gh, waits(CHAIN), LINE, async (s) => void waited.push(s))).added, 3);
  assert.ok(waited.includes(7));
});

test('an issue that GitHub does not list yet is waited for', async () => {
  const { gh } = made(CHAIN);
  const list = gh.listIssues;
  let asked = 0;
  gh.listIssues = async () => (await list()).slice(0, asked++ ? undefined : 2);
  assert.equal((await setLinks(gh, waits(CHAIN), LINE, quick)).added, 3);
});

test('a blocker that the backlog names twice is one link', async () => {
  const { gh, links } = made({ A: [], B: ['A'] });
  assert.equal((await setLinks(gh, waits({ A: [], B: ['A', 'A'] }), LINE, quick)).added, 1);
  assert.deepEqual(links.get(2), [1]);
});

test('a link that GitHub already has is fine, and every other refusal still stops', async () => {
  const { gh } = made(CHAIN);
  const add = gh.addBlocker;
  let refusal = 'Validation failed: Target issue has already been taken';
  gh.addBlocker = async (n, id) => { if (n === 3) throw new HttpError(422, refusal); return add(n, id); };
  assert.deepEqual(await setLinks(gh, waits(CHAIN), LINE, quick), { added: 2, removed: 0 });
  refusal = 'Validation failed: Issue may not create a circle';
  await assert.rejects(setLinks(gh, waits(CHAIN), LINE, quick), /circle/);
});

test('the check names every issue whose links differ from the backlog', async () => {
  const { gh, links } = made(CHAIN);
  links.set(2, [1]).set(4, [1]);
  assert.deepEqual(await linkFaults(gh, waits(CHAIN), LINE), ['C (#3): missing B', 'D (#4): missing C; not in the backlog: A']);
  await setLinks(gh, waits(CHAIN), LINE, quick);
  assert.deepEqual(await linkFaults(gh, waits(CHAIN), LINE), []);
});

test('an entry without an issue is a fault, and its neighbours get no half set of links', async () => {
  const { gh, links } = made({ A: [], B: ['A'] });
  assert.deepEqual(await linkFaults(gh, waits(CHAIN), LINE), ['B (#2): missing A', 'C: has no issue', 'D: has no issue']);
  await assert.rejects(setLinks(gh, waits(CHAIN), LINE, quick), /C, D/);
  assert.equal(links.size, 0);
});

test('GitHub gets the lasting id of the blocker, not its number', async () => {
  const calls: string[] = [];
  const gh = restGitHub('o/r', 't', (async (url: string, init: { method: string; body?: string }) => {
    calls.push(`${init.method} ${url.replace('https://api.github.com/repos/o/r', '')} ${init.body ?? ''}`.trim());
    return Response.json(init.method === 'GET' ? [{ number: 7, id: 1007, issue_dependencies_summary: { total_blocked_by: 2 }, title: 't', body: '', user: { login: 'x' }, labels: [], created_at: '', updated_at: '' }] : {});
  }) as unknown as typeof fetch);
  assert.deepEqual((await gh.listBlockers(4)).map((i) => [i.number, i.id, i.blockers]), [[7, 1007, 2]]);
  await gh.addBlocker(4, 1007);
  await gh.removeBlocker(4, 1007);
  assert.deepEqual(calls, [
    'GET /issues/4/dependencies/blocked_by?per_page=100&page=1',
    'POST /issues/4/dependencies/blocked_by {"issue_id":1007}',
    'DELETE /issues/4/dependencies/blocked_by/1007',
  ]);
});

/** The commands as a person or a workflow starts them, on a GitHub with two issues and no link. */
async function run(t: test.TestContext, args: (file: string) => string[]): Promise<string[]> {
  const file = join(mkdtempSync(join(tmpdir(), 'links-')), 'backlog.json');
  writeFileSync(file, JSON.stringify({ tickets: waits({ A: [], B: ['A'] }) }));
  const before = { ...process.env };
  Object.assign(process.env, { GITHUB_REPOSITORY: 'o/r', APP_TOKEN: 'x', APP_LOGIN: LINE, LINE_ACCOUNTS: 'agents.json', GITHUB_OUTPUT: '' });
  t.after(() => { process.env = before; });
  const written: string[] = [];
  const raw = (n: number, id: string) => ({ number: n, id: 1000 + n, title: id, body: `<!-- task-id: ${id} -->`, user: { login: LINE }, labels: [], created_at: '', updated_at: '', state: 'open' });
  t.mock.method(globalThis, 'fetch', async (url: string, init: { method: string; body?: string }) => {
    if (init.method !== 'GET') { written.push(`${init.method} ${url.split('/o/r')[1]} ${init.body}`); return Response.json({}); }
    return Response.json(/\/issues\?/.test(url) ? [raw(1, 'A'), raw(2, 'B')] : []);
  });
  await main(args(file));
  return written;
}

test('the command sets the links', async (t) => {
  assert.deepEqual(await run(t, (file) => ['links', file]), ['POST /issues/2/dependencies/blocked_by {"issue_id":1001}']);
});

/** Entries with every part an issue text needs. */
const whole = (list: Record<string, string[]>): BacklogTicket[] => waits(list).map((t) => ({
  ...t, title: `title of ${t.ticket_id}`, objective: 'o', release: 1, module: 'm', feature: 'f', uses: [], read: [], requirements: ['FR-001'],
  target_files: ['a.ts'], new_files: [], started_by: [], remove: [], divide: [],
  acceptance_criteria_gherkin: [{ id: 'S', given: 'g', when: 'w', then: 't', examples: [{ input: 'i', result: 'r' }] }],
}));

test('at the start of a run the open issues get the text, title and links of the backlog', async () => {
  const { gh, issues, links } = made(CHAIN);
  issues[0]!.closed = true;
  const old = issues[0]!.body;
  assert.deepEqual(await alignIssues(gh, whole(CHAIN), LINE, quick), { texts: 3, added: 3, removed: 0 });
  assert.equal(issues[0]!.body, old);
  assert.equal(issues[3]!.title, 'D: title of D');
  assert.match(issues[3]!.body, /## Blocked by\n- #3\n- #1\n/); // the line reads this text, so it names all of them
  assert.deepEqual(links.get(4), [3]);
  assert.deepEqual(await alignIssues(gh, whole(CHAIN), LINE, quick), { texts: 0, added: 0, removed: 0 });
});

test('a text that differs only in its last line of thanks is left alone, so its counted tries stay', async () => {
  const { gh, issues } = made({ A: [] });
  const body = `${toBody(whole({ A: [] })[0]!, [])}\n---\n_Generated by [Claude Code](https://claude.ai/code)_\n`.replace(/\n/g, '\r\n');
  Object.assign(issues[0]!, { title: 'A: title of A', body });
  assert.equal((await alignIssues(gh, whole({ A: [] }), LINE, quick)).texts, 0);
  assert.equal(issues[0]!.body, body);
});

test('a run does not start when GitHub did not take the links', async () => {
  const { gh } = made(CHAIN);
  gh.addBlocker = async () => {};
  await assert.rejects(alignIssues(gh, whole(CHAIN), LINE, quick), /B \(#2\): missing A/);
});

test('an issue GitHub shows without links is not asked for them', async () => {
  const { gh, issues } = made(CHAIN);
  for (const i of issues) i.blockers = 0;
  gh.listBlockers = async () => assert.fail('asked');
  assert.equal((await setLinks(gh, waits(CHAIN), LINE, quick)).added, 3);
});
