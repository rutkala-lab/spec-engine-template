import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { RateLimited } from '../src/github.js';
import { main } from '../src/index.js';
import { importBacklog, type BacklogTicket } from '../src/import.js';
import { parseTicket } from '../src/ticket/format.js';
import { fakeGitHub } from './helpers.js';

const many = (n: number): BacklogTicket[] =>
  Array.from({ length: n }, (_, i) => ({
    ticket_id: `T-${i}`, title: 't', objective: 'o', release: 1, module: 'm', feature: 'f', uses: ['package: zod'], read: ['b.ts'], requirements: ['FR-001'], depends_on: i ? [`T-${i - 1}`] : [],
    target_files: ['a.ts', 'new.ts'], new_files: ['new.ts'], started_by: ['a.ts'], remove: [], divide: [], acceptance_criteria_gherkin: [{ id: 'S', given: 'g', when: 'w', then: 't', examples: [{ input: 'i', result: 'r' }] }],
  }));

test('S-IN-004-1 a second import creates nothing', async () => {
  const { gh, issues } = fakeGitHub();
  await importBacklog(gh, many(3), 'line[bot]');
  const again = await importBacklog(gh, many(3), 'line[bot]');
  assert.equal(again.created.length, 0);
  assert.equal(issues.length, 3);
});

test('S-IN-004-2 more than 60 new tickets continue in a later run', async () => {
  const { gh } = fakeGitHub();
  const first = await importBacklog(gh, many(70), 'line[bot]');
  assert.equal(first.created.length, 60);
  assert.equal(first.remaining.length, 10);
  const second = await importBacklog(gh, many(70), 'line[bot]');
  assert.equal(second.created.length, 10);
  assert.equal(second.remaining.length, 0);
});

test('import waits the time GitHub asks for', async () => {
  const { gh } = fakeGitHub();
  const create = gh.createIssue;
  let first = true;
  gh.createIssue = async (...args) => {
    if (first) { first = false; throw new RateLimited(7); }
    return create(...args);
  };
  const waited: number[] = [];
  await importBacklog(gh, many(1), 'line[bot]', async (s) => void waited.push(s));
  assert.deepEqual(waited, [7]);
});

test('an imported issue gets the type the organisation asks for', async () => {
  const { gh } = fakeGitHub();
  const types: (string | undefined)[] = [];
  const create = gh.createIssue;
  gh.createIssue = async (...args) => { types.push(args[3]); return create(...args); };
  await importBacklog(gh, many(1), 'line[bot]', undefined, 'Task');
  assert.deepEqual(types, ['Task']);
});

test('S-FMT-001-3 the issue of a backlog ticket holds its module, uses, read and examples', async () => {
  const { gh, issues } = fakeGitHub();
  await importBacklog(gh, many(1), 'line[bot]');
  const t = parseTicket(issues[0]!.body);
  assert.equal(t.module, 'm');
  assert.deepEqual(t.uses, [{ kind: 'package', name: 'zod' }]);
  assert.deepEqual(t.read, ['b.ts']);
  assert.deepEqual([t.change, t.create], [['a.ts'], ['new.ts']]);
  assert.deepEqual(t.scenarios[0]!.examples, [{ input: 'i', result: 'r' }]);
});

test('one bad ticket stops the import before any issue exists', async () => {
  for (const missing of ['title', 'release', 'module', 'feature', 'uses', 'read', 'new_files', 'started_by', 'remove', 'divide']) {
    const { gh, issues } = fakeGitHub();
    const tickets = many(3);
    delete (tickets[2] as unknown as Record<string, unknown>)[missing];
    await assert.rejects(importBacklog(gh, tickets, 'line[bot]'), new RegExp(`T-2.*${missing}`, 'i'));
    assert.equal(issues.length, 0);
  }
});

// Written before tickets had a module and examples, and built by hand, so those parts are filled in here.
test("the line's own backlog is in dependency order and imports", async () => {
  const { tickets } = JSON.parse(readFileSync('.spec-engine/changes/assembly-line/03_BACKLOG.json', 'utf8')) as { tickets: BacklogTicket[] };
  const { gh } = fakeGitHub();
  const filled = tickets.map((t) => ({
    ...t, release: 1, module: 'line', feature: 'f', uses: [], read: [], new_files: [], started_by: [], remove: [], divide: [],
    acceptance_criteria_gherkin: t.acceptance_criteria_gherkin.map((s) => ({ ...s, examples: [{ input: 'i', result: 'r' }] })),
  }));
  const result = await importBacklog(gh, filled, 'line[bot]');
  assert.equal(result.created.length, Math.min(tickets.length, 60));
});

test('the import runs in a repository that has no settings of the line yet', async (t) => {
  const file = join(mkdtempSync(join(tmpdir(), 'import-')), 'backlog.json');
  writeFileSync(file, JSON.stringify({ tickets: many(2) }));
  const env = { GITHUB_REPOSITORY: 'o/r', APP_TOKEN: 'x', APP_LOGIN: 'line[bot]', LINE_ACCOUNTS: 'agents.json', GITHUB_OUTPUT: '' };
  const before = { ...process.env };
  Object.assign(process.env, env);
  t.after(() => { process.env = before; });
  const posted: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: { method: string }) => {
    if (init.method === 'POST') posted.push(url);
    return new Response(JSON.stringify(init.method === 'POST' ? { number: posted.length } : []));
  });
  await main(['import', file]);
  assert.deepEqual(posted, Array(2).fill('https://api.github.com/repos/o/r/issues'));
});
