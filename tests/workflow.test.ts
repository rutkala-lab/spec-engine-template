import assert from 'node:assert/strict';
import { answered } from './answer.js';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { afterLive, corrected, finish, lookAtPulls, logTail, lostLiveCheck, mergeOf, pick, undoTicket, type App } from '../src/app.js';
import { TESTS } from '../src/check.js';
import type { Net } from '../src/model.js';
import { git as gitIn } from '../src/product.js';
import { HALT, stateOf, readCounters } from '../src/state.js';
import { applyStep, codeStep, notReady, review, pullTests, reworkStep, testStep, type Start } from '../src/stations.js';
import { renderTicket, type Ticket } from '../src/ticket/format.js';
import { lineWorkflow } from '../src/setup.js';
import { fakeServer } from './fake-server.js';
import { config } from './helpers.js';

const design = { modules: [{ name: 'home', paths: ['src', 'ops/proof/home'], mayImport: [] }], uses: { table: [], tool: [], package: [], key: [], format: [] }, storedData: ['src/stored.mjs'], generated: [] };
const proof = "import { word } from '../../../src/a.mjs';\nconst ok = word === 'new';\nconsole.log(`${ok ? 'ok' : 'FAILED'} S-N-1 the word\\n${ok ? '' : `  found ${word}\\n`}1 cases, ${ok ? 0 : 1} failed`);\nprocess.exit(ok ? 0 : 1);\n";
const LIST = `// S-N-1 word new\nimport { readFileSync } from 'node:fs';\nconst ok = readFileSync('src/old.csv', 'utf8').includes('new');\nconsole.log((ok ? 'ok' : 'FAILED') + ' S-N-1 the list says new');\nconsole.log('1 cases, ' + (ok ? 0 : 1) + ' failed');\nprocess.exitCode = ok ? 0 : 1;\n`;
const files = {
  'src/a.mjs': "export const word = 'old';\n", 'src/b.mjs': "export const other = 'b';\n", 'src/stored.mjs': 'export const s = 1;\n',
  '.assembly/config.json': JSON.stringify({ ...config, commands: { test: 'true', preview: 'true', e2e: 'true' }, pullRequest: { labels: ['merge:check'], checks: ['check'], workflows: ['check'] } }),
  '.assembly/design.json': JSON.stringify(design), '.assembly/context.md': 'A small product.\n', '.assembly/01_SRS.md': '- `FR-001`: The page says the word.\n',
  '.assembly/proof/ops/proof/home/n.mjs': proof,
};
const ticket: Ticket = {
  goal: 'The page says the new word.', module: 'home', feature: 'Word', requirements: ['FR-001'], change: ['src/a.mjs'], create: ['ops/proof/home/n.mjs'], startedBy: [], remove: [], divide: [], read: [], uses: [],
  scenarios: [{ id: 'S-N-1', given: 'the product', when: 'the word is read', then: 'it is new', examples: [{ input: 'word', result: 'new' }] }], severity: 'none', blockedBy: [],
};
const good = renderTicket(ticket);
const answerOf = (word: string) => ({ 'src/a.mjs': `export const word = '${word}';\n` });

/** A model that gives these answers one after the other; 429 stands for a used up limit. */
function fakeModel(answers: (object | 429)[]) {
  const asked: string[] = [];
  const net: Net = { key: 'k', wait: async () => {}, fetch: (async (_: string, init: RequestInit) => {
    asked.push(String(init.body));
    const a = answers.shift();
    if (a === undefined) throw new Error('the model was asked once too often');
    if (a === 429) return new Response('limit per day', { status: 429 });
    return Response.json({ usage: { total_tokens: 100 }, steps: [{ type: 'model_output', content: [{ text: 'issue' in a ? JSON.stringify(a) : answered(a as Record<string, string>) }] }] });
  }) as unknown as typeof fetch };
  return { net, asked };
}

type Server = ReturnType<typeof fakeServer>;
let run = 0;
const appOf = (s: Server, stopped = false): App => ({ gh: s.gh, call: s.call, actions: s.call, owner: 'o', accounts: { owner: 'rutkala', agents: [] }, login: 'line[bot]', switches: { paused: false, stopped }, run: `https://example.org/run/${++run}` });
const checkout = (s: Server, ref: string) => {
  const folder = join(mkdtempSync(join(tmpdir(), 'job-')), 'product');
  execFileSync('git', ['clone', '-q', s.folder, folder]);
  gitIn(folder, 'fetch', '-q', 'origin', '+refs/heads/*:refs/remotes/origin/*');
  gitIn(folder, 'checkout', '-q', '--detach', ref);
  return folder;
};
const travel = (s: Start) => JSON.parse(JSON.stringify(s)) as Start; // every job gets the start as a file

/** One start, with the same conditions between the jobs as in line.yml. */
async function start(s: Server, net: Net, wanted?: number): Promise<Start | undefined> {
  const app = appOf(s);
  let state = await pick(app, wanted);
  if (!state) return undefined;
  state = travel(review(checkout(s, state.base), state));
  if (state.result === 'open' && state.counters.reworks !== 2) state = travel(await reworkStep(checkout(s, state.base), state, net));
  for (let i = 0; i < 5 && state.result === 'reviewed'; i++) {
    state = travel(await codeStep(checkout(s, state.base), state, net));
    if (state.answer) {
      const folder = checkout(s, state.base);
      state = travel(applyStep(folder, state));
      if (state.files && state.result !== 'for-architect') state = travel(testStep(folder, state));
    }
  }
  await finish(app, state, state.issue);
  return state;
}

/** The test job of the newest pull request, and the product's own check. */
function testPull(s: Server, check = 'success', n?: number): string {
  const pull = s.pulls.filter((p) => p.open && (!n || p.ref === `line/${n}`)).at(-1)!;
  const head = s.sha(pull.ref);
  const folder = checkout(s, head);
  const number = Number(/\d+$/.exec(pull.ref)![0]);
  const results = pullTests(folder, s.issues.find((i) => i.number === number)!.body, pull.ref.includes('undo'), TESTS);
  s.steps.set(head, TESTS.map((name) => ({ name, conclusion: results.find((r) => r.name === name)?.result === 'failed' ? 'failure' : 'success' })));
  s.checks.set(head, check);
  return results.map((r) => `${r.name} ${r.result} ${r.log}`).join('\n');
}
const state = (s: Server, n = 1) => stateOf(s.issues[n - 1]!.labels);
const counters = async (s: Server, n = 1) => readCounters(await s.gh.listComments(n), 'line[bot]');

test('S-RUN-101-1 and -2 an issue with one rework and one failed try goes live, and it links every start', async () => {
  const s = fakeServer(files, [{ title: 'N-001: New word', body: good.replace('home', 'house') }]);
  const model = fakeModel([{ issue: good }, answerOf('other'), answerOf('new')]);
  await start(s, model.net);
  assert.equal(state(s), 'working');
  assert.deepEqual(s.starts.splice(0), ['1']);
  assert.equal(s.issues[0]!.body, good);
  assert.equal((await start(s, model.net, 1))!.result, 'passed');
  assert.match(model.asked[2]!, /found other/); // the second try sees why the first one failed
  assert.equal(await start(s, model.net), undefined); // the hourly run leaves a ticket in tests alone
  const log = testPull(s);
  assert.ok(!log.includes('failed '), log);
  const merged = await lookAtPulls(appOf(s), () => undefined);
  assert.equal(state(s), 'merged');
  assert.equal(s.git('show', 'main:src/a.mjs'), "export const word = 'new';");
  assert.equal(s.git('ls-tree', '-r', '--name-only', 'main', '.assembly/proof'), '');
  assert.deepEqual(await lostLiveCheck(appOf(s)), merged);
  await afterLive(appOf(s), merged!, []);
  assert.equal(state(s), 'live');
  assert.equal(await lostLiveCheck(appOf(s)), undefined);
  assert.deepEqual(s.starts, ['']); // the next one begins at once
  const c = await counters(s);
  assert.deepEqual([c.runs!.length, c.reworks, c.fixTries, c.tokens, c.outcome], [2, 1, 1, 300, 'live']);
  assert.match((await s.gh.listComments(1))[0]!.body, /Starts: \[1\]\(https.*\), \[2\]\(https/);
});

test('a finished list of facts moves into the product, and the coder only sees its first rows', async () => {
  const rows = Array.from({ length: 40 }, (_, i) => `c${i},name ${i}`).join('\n');
  const list = `code,name\n${rows}\n`;
  const lists = { ...files, 'src/old.csv': 'code,name\n', '.assembly/proof/src/codes.csv': list, '.assembly/proof/src/old.csv': list };
  const s = fakeServer(lists, [{ title: 'N-001: New word', body: renderTicket({ ...ticket, create: ['src/codes.csv', ...ticket.create] }) }]);
  const model = fakeModel([{ ...answerOf('new') }]);
  assert.equal((await start(s, model.net))!.result, 'passed');
  assert.match(model.asked[0]!, /c4,name 4\\n\[40 rows in all\]/);
  assert.ok(!model.asked[0]!.includes('c5,name 5'));
  const log = testPull(s);
  assert.ok(!log.includes('failed '), log);
  await lookAtPulls(appOf(s), () => undefined);
  assert.equal(`${s.git('show', 'main:src/codes.csv')}\n`, list);
  assert.equal(s.git('ls-tree', '-r', '--name-only', 'main', '.assembly/proof'), '.assembly/proof/src/old.csv');
});

test('an issue whose files are all finished lists asks no model', async () => {
  const body = renderTicket({ ...ticket, change: ['src/old.csv'], create: ['ops/proof/home/n.mjs'] });
  const s = fakeServer({ ...files, 'src/old.csv': 'code,name\n', '.assembly/proof/src/old.csv': 'code,name\nnew,x\n', '.assembly/proof/ops/proof/home/n.mjs': LIST }, [{ title: 'N-001: New list', body }]);
  assert.equal((await start(s, fakeModel([]).net))!.result, 'passed');
  const log = testPull(s);
  assert.ok(!log.includes('failed '), log);
});

test('while one run builds the whole backlog, nothing starts by itself, only an issue a person names', async () => {
  const s = fakeServer({ ...files, '.assembly/config.json': files['.assembly/config.json'].replace('{', '{"oneRun":true,') }, [{ title: 'N-001: New word', body: good }]);
  assert.equal(await pick(appOf(s)), undefined);
  assert.deepEqual([s.starts, state(s)], [[], 'inbox']);
  assert.equal((await start(s, fakeModel([answerOf('new')]).net, 1))!.result, 'passed');
});

test('several issues at once: each gets its own run, and they merge one after the other', async () => {
  const many = { ...files, '.assembly/config.json': files['.assembly/config.json'].replace('{', '{"atOnce":3,') };
  const second = renderTicket({ ...ticket, change: ['src/b.mjs'], create: ['ops/proof/home/m.mjs'] });
  const s = fakeServer({ ...many, '.assembly/proof/ops/proof/home/m.mjs': proof.replaceAll('word }', 'other }').replaceAll('a.mjs', 'b.mjs').replaceAll('word =', 'other =').replaceAll('word ===', 'other ===').replaceAll('${word}', '${other}') },
    [{ title: 'N-001: New word', body: good }, { title: 'N-002: The same file', body: good }, { title: 'N-003: Another file', body: second }]);
  assert.equal(await pick(appOf(s)), undefined); // it only hands out the work
  assert.deepEqual([s.starts.splice(0), state(s, 1), state(s, 2), state(s, 3)], [['1', '3'], 'working', 'inbox', 'working']);
  await start(s, fakeModel([answerOf('new')]).net, 1);
  await start(s, fakeModel([{ 'src/b.mjs': "export const other = 'new';\n" }]).net, 3);
  assert.equal(await pick(appOf(s), 1), undefined); // ordered twice
  await pick(appOf(s));
  assert.deepEqual(s.starts, []);
  testPull(s, 'success', 1);
  testPull(s, 'success', 3);
  assert.equal((await lookAtPulls(appOf(s), () => undefined))!.issue, 1);
  assert.deepEqual([s.starts.splice(0), state(s, 1), state(s, 3)], [[''], 'merged', 'working']);
  testPull(s, 'success', 3); // it took in the first change by itself
  assert.equal((await lookAtPulls(appOf(s), () => undefined))!.issue, 3);
  assert.equal(s.git('show', 'main:src/a.mjs') + s.git('show', 'main:src/b.mjs'), "export const word = 'new';export const other = 'new';");
});

test('a failed live check brings the version before back, and the coder starts again with the reason', async () => {
  const s = fakeServer(files, [{ title: 'N-001: New word', body: good }]);
  await start(s, fakeModel([answerOf('new')]).net);
  testPull(s);
  const merged = await lookAtPulls(appOf(s), () => undefined);
  assert.deepEqual(s.starts.splice(0), ['']); // what waited for it may start as soon as it is merged
  await afterLive(appOf(s), merged!, ['https://example.org/ answers 500']);
  assert.equal(state(s), 'working');
  assert.deepEqual(s.starts, []); // it waits for the undo
  assert.equal(await pick(appOf(s)), undefined);
  testPull(s);
  const undone = await lookAtPulls(appOf(s), () => undefined);
  assert.equal(undone!.undone, true);
  assert.equal(s.git('show', 'main:src/a.mjs'), "export const word = 'old';");
  assert.equal(s.git('show', 'main:.assembly/proof/ops/proof/home/n.mjs'), proof.trim());
  await afterLive(appOf(s), undone!, []);
  assert.deepEqual([s.starts.splice(0), s.closed], [['1'], []]);
  const model = fakeModel([answerOf('new')]);
  await start(s, model.net, 1);
  assert.match(model.asked[0]!, /answers 500/);
});

test('an undo that does not repair the live product stops the line and calls the owner', async () => {
  const s = fakeServer(files, [{ title: 'N-001: New word', body: good, labels: ['line:working'] }, { title: 'N-002: x', body: good }]);
  await afterLive(appOf(s), { issue: 1, merge: 'x', undone: true }, ['the page is gone']);
  assert.ok(s.issues[0]!.labels.includes(HALT));
  assert.match(s.comments.at(-1)!.body, /@rutkala .*the page is gone/);
  assert.equal(await pick(appOf(s), 1), undefined);
  assert.equal(await pick(appOf(s)), undefined);
});

test('a change the owner has to see waits for the word on exactly this version', async () => {
  const strict = { ...files, '.assembly/config.json': files['.assembly/config.json'].replace('"releaseFiles":["deploy/**"]', '"releaseFiles":["src/a.mjs"]') };
  const s = fakeServer(strict, [{ title: 'N-001: New word', body: good }]);
  await start(s, fakeModel([answerOf('new')]).net);
  testPull(s);
  await lookAtPulls(appOf(s), () => undefined);
  await lookAtPulls(appOf(s), () => undefined);
  assert.equal(state(s), 'waiting-owner');
  assert.equal(s.comments.filter((c) => c.body.includes('release settings: src/a.mjs')).length, 1);
  const review = (word: string) => s.pulls[0]!.reviews.push({ user: { login: 'rutkala' }, state: word, commit_id: s.sha('line/1'), body: 'a shorter word' });
  review('CHANGES_REQUESTED');
  await lookAtPulls(appOf(s), () => undefined);
  assert.deepEqual([state(s), (await counters(s)).rejections, s.starts.splice(0)], ['working', 1, ['1']]);
  const model = fakeModel([answerOf('new')]);
  await start(s, model.net, 1);
  assert.match(model.asked[0]!, /a shorter word/);
  testPull(s);
  await lookAtPulls(appOf(s), () => undefined);
  assert.equal(state(s), 'waiting-owner');
  // Somebody changes the main branch after the owner's word: the tests run again, and the word stays good.
  review('APPROVED');
  s.git('commit', '-q', '--allow-empty', '-m', 'other');
  assert.equal(await lookAtPulls(appOf(s), () => undefined), undefined);
  assert.notEqual(s.pulls[0]!.reviews.at(-1)!.commit_id, s.sha('line/1'));
  testPull(s);
  assert.equal((await lookAtPulls(appOf(s), () => undefined))!.issue, 1);
  assert.equal(state(s), 'merged');
});

test('S-REL-102-1 the owner\'s undo brings the version before back and the issue waits for the owner', async () => {
  const s = fakeServer(files, [{ title: 'N-001: New word', body: good }, { title: 'N-002: Store', body: renderTicket({ ...ticket, change: ['src/stored.mjs'] }) }]);
  await start(s, fakeModel([answerOf('new')]).net);
  testPull(s);
  await afterLive(appOf(s), (await lookAtPulls(appOf(s), () => undefined))!, []);
  await undoTicket(appOf(s), s.issues[0]!, await mergeOf(appOf(s), 1), 'Undo was started by hand: https://example.org/run', false);
  assert.equal(state(s), 'waiting-owner');
  testPull(s);
  await afterLive(appOf(s), (await lookAtPulls(appOf(s), () => undefined))!, []);
  assert.equal(s.git('show', 'main:src/a.mjs'), "export const word = 'old';");
  assert.equal(state(s), 'waiting-owner');
  s.issues[1]!.labels = ['line:live'];
  await undoTicket(appOf(s), s.issues[1]!, s.pulls[0]!.merge!, 'x', false);
  assert.ok(s.comments.some((c) => c.issue === 2 && /stored data stays/.test(c.body))); // S-REL-102-4
  await assert.rejects(mergeOf(appOf(s), 9), /nothing to undo/); // S-REL-102-3
});

test('a failure of the product\'s own check is counted once and goes to the next try with its log', async () => {
  const s = fakeServer(files, [{ title: 'N-001: New word', body: good }]);
  await start(s, fakeModel([answerOf('new')]).net);
  testPull(s, 'failure');
  s.logs.push('2027-01-01T00:00:00.0000000Z \u001b[31mbad unit\u001b[0m\n2027-01-01T00:00:00.0000000Z ##[error]Process completed with exit code 1.\n2027-01-01T00:00:00.0000000Z Post job cleanup.');
  await lookAtPulls(appOf(s), () => undefined);
  await lookAtPulls(appOf(s), () => undefined);
  assert.deepEqual([(await counters(s)).fixTries, s.starts], [1, ['1']]);
  const model = fakeModel([answerOf('new')]);
  await start(s, model.net); // also without its own start, which may be lost
  assert.match(model.asked[0]!, /\[check\]\\nbad unit/);
});

test('five failed tries go to the architect with every failure, and a correction starts again once', async () => {
  const s = fakeServer(files, [{ title: 'N-001: New word', body: good }]);
  const model = fakeModel([answerOf('x1'), answerOf('x2'), answerOf('x3')]);
  await assert.rejects(start(s, model.net), /too often/); // three tries of the script, then the agent
  s.issues[0]!.labels = ['for-architect'];
  await corrected(appOf(s), 1);
  assert.deepEqual([state(s), (await counters(s)).corrections], ['inbox', 1]);
  s.issues[0]!.labels = ['for-architect'];
  await corrected(appOf(s), 1);
  assert.equal(state(s), 'waiting-owner');
});

test('S-CTL-101-1 to -3 a used up limit waits without a word to the owner and goes on by itself', async () => {
  const s = fakeServer(files, [{ title: 'N-001: New word', body: good }, { title: 'N-002: x', body: good }]);
  await start(s, fakeModel([429, 429]).net);
  assert.equal(state(s), 'waiting-quota');
  await start(s, fakeModel([429, 429]).net);
  assert.equal(state(s), 'waiting-quota');
  assert.ok(!s.comments.some((c) => c.body.includes('@rutkala')));
  assert.equal(await pick(appOf(s, true)), undefined);
  assert.equal((await start(s, fakeModel([answerOf('new')]).net))!.issue, 1); // the waiting one goes first
  assert.equal((await counters(s)).fixTries, 0);
});

test('a named ticket still waits for the one before it', async () => {
  const s = fakeServer(files, [{ title: 'N-001: New word', body: good }, { title: 'N-002: x', body: renderTicket({ ...ticket, blockedBy: [1] }) }]);
  await assert.rejects(pick(appOf(s), 2), /#2 cannot start: it waits for #1/);
});

test('a run that breaks is tried once more, and then the architect gets it', async () => {
  const s = fakeServer(files, [{ title: 'N-001: New word', body: good }]);
  await pick(appOf(s));
  await finish(appOf(s), undefined, 1);
  assert.equal(state(s), 'working');
  assert.equal((await pick(appOf(s)))!.issue, 1);
  await finish(appOf(s), undefined, 1);
  assert.equal(state(s), 'for-architect');
});

test('tests that never ran are started again and are no fault of the change', async () => {
  const s = fakeServer(files, [{ title: 'N-001: New word', body: good }]);
  await start(s, fakeModel([answerOf('new')]).net);
  s.steps.set(s.sha('line/1'), TESTS.map((name) => ({ name, conclusion: 'skipped' })));
  assert.equal(await lookAtPulls(appOf(s), () => undefined), undefined);
  assert.deepEqual([s.reruns.length, (await counters(s)).fixTries], [1, 0]);
  s.attempt.n = 3;
  await lookAtPulls(appOf(s), () => undefined);
  assert.deepEqual([state(s), s.reruns.length, (await counters(s)).fixTries], ['for-architect', 1, 0]);
});

test('an issue waits for its scenario check, and one with stored data for the comparison of its tables', () => {
  const has = (p: string) => p === '.assembly/proof/ops/proof/home/n.mjs';
  assert.equal(notReady(good, has, design.storedData, config), undefined);
  assert.match(notReady(good, () => false, [], config)!, /not written yet/);
  const stored = renderTicket({ ...ticket, change: ['src/stored.mjs'] });
  assert.match(notReady(stored, has, design.storedData, config)!, /stored data/);
  const data = { ...config, kind: 'data' as const, data: { storeEnv: { A: 'b' }, sourcePaths: ['src/<source>.mjs'], deletingPaths: [], allowedWorkflows: [] } };
  assert.match(notReady(good, has, [], data)!, /no throwaway store/);
  const able = { ...data, commands: { ...config.commands, data: 'true', tables: 'true' } };
  assert.equal(notReady(stored, has, design.storedData, able), undefined);
});

test('the log of a job is cut at its first error', () => {
  assert.equal(logTail('2027-01-01T00:00:00.1Z a\n2027-01-01T00:00:00.1Z ##[error]b\n2027-01-01T00:00:00.1Z c'), 'a\n##[error]b');
  assert.equal(logTail('##[group]Run x\nenv:\n##[endgroup]\nok   one\nFAIL two\n  line 3 is too long\n##[error]code 1'), 'FAIL two\n  line 3 is too long\n##[error]code 1');
});

/** The jobs of a workflow file with their text. The files hold no other line with two spaces and a name. */
function jobsOf(text: string): Map<string, string> {
  const parts = text.slice(text.indexOf('\njobs:\n') + 7).split(/^ {2}([\w-]+):\n/m);
  return new Map(parts.slice(1).flatMap((name, i, all) => (i % 2 ? [] : [[name, all[i + 1]!] as [string, string]])));
}

test('S-RUN-101-3 no job that runs product code holds a key', () => {
  const all = [...jobsOf(readFileSync('.github/workflows/line.yml', 'utf8')), ...jobsOf(readFileSync('.github/workflows/try.yml', 'utf8'))];
  const runs = /index\.js (review|test|install|pr-test|apply)\b/;
  const holds = /\$\{\{ secrets\.|\*app\b|\*as-app|\*key/;
  const product = all.filter(([, text]) => runs.test(text)).map(([name]) => name);
  assert.deepEqual(product, ['review', 'tests', 'test']);
  assert.deepEqual(all.filter(([, text]) => holds.test(text)).map(([name]) => name), ['pick', 'rework', 'try1', 'try2', 'try3', 'try4', 'try5', 'finish', 'reading', 'gate', 'after-live', 'button', 'code']);
  assert.ok(!all.some(([, text]) => runs.test(text) && holds.test(text)));
  // The gate reads the results by these names.
  const steps = [...jobsOf(readFileSync('.github/workflows/line.yml', 'utf8')).get('tests')!.matchAll(/- name: (\w+)\n.*pr-test (\w+)/g)];
  assert.deepEqual(steps.map((m) => m[1]), [...TESTS]);
  assert.ok(steps.every((m) => m[1] === m[2]));
});

test('S-RUN-101-4 one run at a time for each issue, and every action is pinned to a commit', () => {
  const product = lineWorkflow('a'.repeat(40), ['Dev · check']);
  assert.match(product, /concurrency:\n {2}group: line-\$\{\{ github\.event_name == 'schedule' && 'start-' \|\| github\.event_name == 'workflow_dispatch' && format\('\{0\}-\{1\}', inputs\.do, inputs\.ticket\)/);
  assert.match(product, /cancel-in-progress: false/);
  assert.match(product, /workflows: \['Dev · check'\]/);
  assert.throws(() => lineWorkflow('a'.repeat(40), ["x']\njobs:"]), /not a name/);
  const text = ['line', 'try'].map((f) => readFileSync(`.github/workflows/${f}.yml`, 'utf8')).join() + product;
  for (const [, used] of text.matchAll(/uses: (?!\.\/)(\S+)/g)) assert.match(used!, /@[0-9a-f]{40}$/);
});
