import assert from 'node:assert/strict';
import { answered } from './answer.js';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { App } from '../src/app.js';
import { TESTS, verdictLines } from '../src/check.js';
import type { Net } from '../src/model.js';
import { git as gitIn } from '../src/product.js';
import { HttpError } from '../src/github.js';
import { land, named, PAUSED, SHAKY, type World } from '../src/round/land.js';
import { Size } from '../src/round/size.js';
import { units } from '../src/round/together.js';
import { closeRound, codeAll, latest, lostRound, openRound, takeOver, part, report, reviewAll, soundStart, testAll, testGroup, type Batch } from '../src/round/round.js';
import { readCounters, stateOf } from '../src/state.js';
import { machinesAnswered } from '../src/index.js';
import { listsNamed, distance, keepBest, PASSED, pullTests, testsOf, type Start } from '../src/stations.js';
import { readTicket, renderTicket, type Ticket } from '../src/ticket/format.js';
import { fakeServer } from './fake-server.js';
import { config } from './helpers.js';

const names = ['a', 'b', 'c', 'd'];
const design = { modules: [{ name: 'home', paths: ['src', 'ops/proof/home'], mayImport: [] }], uses: { table: [], tool: [], package: [], key: [], format: [] }, storedData: ['src/stored.mjs'], generated: [] };
const proof = (n: string, word = 'new') => `import { word } from '../../../src/${n}.mjs';\nconst ok = word === '${word}';\nconsole.log(\`\${ok ? 'ok' : 'FAILED'} S-N-1 the word\\n\${ok ? '' : \`  found \${word}\\n\`}1 cases, \${ok ? 0 : 1} failed\`);\nprocess.exit(ok ? 0 : 1);\n`;
const ticket = (n: string, over: Partial<Ticket> = {}): string => renderTicket({
  goal: `The word of ${n} is new.`, module: 'home', feature: 'Word', requirements: ['FR-001'], change: [`src/${n}.mjs`], create: [`ops/proof/home/${n}.mjs`], startedBy: [], remove: [], divide: [], read: [], uses: [],
  scenarios: [{ id: 'S-N-1', given: 'the product', when: 'the word is read', then: 'it is new', examples: [{ input: 'word', result: 'new' }] }], severity: 'none', blockedBy: [], ...over,
});
const files = (over: object = {}, commands: object = {}) => ({
  ...Object.fromEntries(names.flatMap((n) => [[`src/${n}.mjs`, `export const word = 'old';\n`], [`.assembly/proof/ops/proof/home/${n}.mjs`, proof(n)]])),
  'src/stored.mjs': 'export const s = 1;\n',
  '.assembly/config.json': JSON.stringify({ ...config, commands: { test: 'true', preview: 'true', e2e: 'true', ...commands }, pullRequest: { labels: ['merge:check'], checks: ['check'], workflows: ['check'] }, live: { paths: ['src/**'], deploy: 'check', pages: [{ url: 'https://example.org', text: 'x' }] }, ...over }),
  '.assembly/design.json': JSON.stringify(design), '.assembly/context.md': 'A small product.\n', '.assembly/01_SRS.md': '- `FR-001`: The page says the word.\n',
});

type Server = ReturnType<typeof fakeServer>;
let run = 0;
const appOf = (s: Server): App => ({ gh: s.gh, call: s.call, actions: s.call, owner: 'o', accounts: { owner: 'rutkala', agents: [] }, login: 'line[bot]', switches: { paused: false, stopped: false }, run: `https://example.org/run/${++run}` });
const checkout = (s: Server, ref = 'origin/main') => {
  const folder = join(mkdtempSync(join(tmpdir(), 'job-')), 'product');
  execFileSync('git', ['clone', '-q', s.folder, folder]);
  gitIn(folder, 'checkout', '-q', '--detach', ref);
  return folder;
};
const travel = (b: Batch) => JSON.parse(JSON.stringify(b)) as Batch;

/** A model that writes the text named for a file; it answers every question about that file with the next one of its list. */
function modelOf(answers: Record<string, (string | 429)[]>): Net {
  return { key: 'k', wait: async () => {}, fetch: (async (_: string, init: RequestInit) => {
    const asked = String(init.body);
    const n = Object.keys(answers).find((x) => asked.includes(`The word of ${x} is new.`))!;
    const a = answers[n]!.shift();
    if (a === undefined) throw new Error(`asked once too often about ${n}`);
    if (a === 429) return new Response('limit per day', { status: 429 });
    return Response.json({ usage: { total_tokens: 100 }, steps: [{ type: 'model_output', content: [{ text: answered({ [`src/${n}.mjs`]: `export const word = '${a}';\n` }) }] }] });
  }) as unknown as typeof fetch };
}

/** The jobs of one round as round.yml orders them. */
async function round(s: Server, wanted: number[], net: Net, limited = false) {
  const { batch, held } = await openRound(appOf(s), checkout(s), wanted);
  if (!batch.starts.length) return { held, written: [], left: [] };
  const workers = 2;
  const split = async (work: (folder: string, b: Batch) => Promise<Batch>, b: Batch) => latest([b, ...(await Promise.all([0, 1].map((w) => work(checkout(s, b.base), part(travel(b), w, workers)))))].map(travel));
  let b = await split(reviewAll, travel(batch));
  for (let i = 0; i < 6; i++) {
    const { batch: coded, quota } = await codeAll(checkout(s, b.base), b, net, 0, i === 5);
    assert.ok(!quota || limited);
    b = coded.starts.some((x) => x.answer && x.result === 'reviewed') ? await split((folder, some) => testAll(folder, some, travel(coded)), coded) : coded;
  }
  b = testGroup(checkout(s, b.base), b);
  return { held, ...(await closeRound(appOf(s), checkout(s), travel(b))) };
}

/** While a pull request waits for its checks, the pretend GitHub runs them. */
function world(s: Server, live: () => string[] = () => []): World & { tested: string[] } {
  const tested: string[] = [];
  return {
    tested, minutes: 5, pages: async () => live(),
    wait: async () => {
      for (const p of s.pulls.filter((x) => x.open && !x.ref.startsWith('main-check/') && !s.lineTests.has(s.sha(x.ref)))) {
        const bodies = [...p.body.matchAll(/^Closes #(\d+)$/gm)].map((m) => s.issues[Number(m[1]) - 1]!.body);
        const found = pullTests(checkout(s, s.sha(p.ref)), bodies, p.ref.includes('back'), TESTS);
        const red = found.find((r) => r.result === 'failed');
        tested.push(`${p.title}: ${red ? red.name : 'green'}`);
        s.lineTests.set(s.sha(p.ref), red ? 'failure' : 'success');
        s.checks.set(s.sha(p.ref), 'success');
        if (red || found.some((r) => r.shaky)) s.logs.push(found.map((r) => `${r === red ? `${r.log}\n` : ''}${verdictLines(r)}`).join('\n'));
      }
      s.checks.set(s.sha('main'), 'success'); // the deploy
    },
  };
}
const states = (s: Server) => s.issues.map((i) => stateOf(i.labels));
const word = (s: Server, n: string) => /'(.*)'/.exec(s.git('show', `main:src/${n}.mjs`))![1];

const patch = (before: string, after: string) => `--- a/src/words.md\n+++ b/src/words.md\n@@ -1,1 +1,1 @@\n-${before}\n+${after}\n`;

test('S-PLN-012 two issues that change the same check and the same document each take their own prepared text', async () => {
  const body = (id: string, over: Partial<Ticket>) => `<!-- task-id: ${id} -->\n${ticket('a', { change: ['src/a.mjs', 'src/words.md'], ...over })}`;
  const s = fakeServer({
    ...files(), 'src/words.md': 'one\n', '.assembly/proof/src/words.md.patch': patch('one', 'two'),
    '.assembly/proof/src/words.md.patch.N-002': patch('two', 'three'), '.assembly/proof/ops/proof/home/a.mjs.N-002': proof('a', 'newer'),
  }, [{ title: 'N-001: a', body: body('N-001', {}) }, { title: 'N-002: a again', body: body('N-002', { change: ['src/a.mjs', 'src/words.md', 'ops/proof/home/a.mjs'], create: [], blockedBy: [1], scenarios: [{ id: 'S-N-1', given: 'the product', when: 'the word is read', then: 'it is newer', examples: [{ input: 'word', result: 'newer' }] }] }) }]);
  assert.deepEqual((await round(s, [1, 2], modelOf({ a: ['new'] }))).written, [1]);
  assert.deepEqual((await round(s, [1, 2], modelOf({ a: ['newer'] }))).written, [2]);
  const w = world(s);
  assert.deepEqual((await land(appOf(s), checkout(s), w)).live.sort(), [1, 2]);
  assert.deepEqual([word(s, 'a'), s.git('show', 'main:src/words.md')], ['newer', 'three']);
  assert.doesNotMatch(s.git('ls-tree', '-r', '--name-only', 'main', '.assembly/proof'), /words|a\.mjs/);
});

test('the architect wrote the lines of a list of steps: the coder reads them, a script adds them, and two issues do not lose each other', async () => {
  const file = 'src/steps.yaml';
  const body = (id: string, word: string, over: Partial<Ticket> = {}) => `<!-- task-id: ${id} -->\n${ticket(word, { change: [`src/${word}.mjs`, file], ...over })}`;
  const s = fakeServer({
    ...files(), [file]: 'old: x:main\n', [`.assembly/proof/${file}.lines.N-001`]: 'a: a:main\n', [`.assembly/proof/${file}.lines.N-002`]: 'b: b:main\n',
  }, [{ title: 'N-001: a', body: body('N-001', 'a') }, { title: 'N-002: b', body: body('N-002', 'b') }]);
  assert.deepEqual((await round(s, [1, 2], modelOf({ a: ['new'], b: ['new'] }))).written, [1, 2]);
  assert.deepEqual((await land(appOf(s), checkout(s), world(s))).live.sort(), [1, 2]);
  assert.equal(s.git('show', `main:${file}`), 'old: x:main\na: a:main\nb: b:main');
  assert.doesNotMatch(s.git('ls-tree', '-r', '--name-only', 'main', '.assembly/proof'), /steps/);
});

test('an issue without a file for the coder goes to the architect after its first failure', async () => {
  // Only the prepared text changes, and the check asks for a word that nobody writes.
  const body = `<!-- task-id: N-001 -->\n${ticket('a', { change: ['src/words.md'] })}`;
  const s = fakeServer({ ...files(), 'src/words.md': 'one\n', '.assembly/proof/src/words.md.patch': patch('one', 'two') }, [{ title: 'N-001: a', body }]);
  assert.deepEqual((await round(s, [1], modelOf({}))).left, [1]);
  assert.equal(stateOf(s.issues[0]!.labels), 'for-architect');
  assert.match(s.comments.map((c) => JSON.stringify(c)).join(), /No coder writes a file of this issue/);
});

test('S-PLN-013 a merge of others that only brings waiting texts does not make a tested group begin anew', async () => {
  for (const [path, tested] of [['.assembly/proof/ops/proof/home/z.mjs', 1], ['src/z.mjs', 2]] as const) {
    const s = fakeServer(files(), [{ title: 'N-001: a', body: ticket('a') }]);
    await round(s, [1], modelOf({ a: ['new'] }));
    const w = world(s);
    let merged = false;
    const meanwhile = async (ms: number) => {
      await w.wait(ms);
      if (merged) return;
      merged = true;
      const blob = s.git('rev-parse', 'main:src/a.mjs');
      const { sha } = await s.call<{ sha: string }>('POST', '/git/trees', { base_tree: 'main', tree: [{ path, mode: '100644', type: 'blob', sha: blob }] });
      s.git('update-ref', 'refs/heads/main', s.git('commit-tree', sha, '-p', 'main', '-m', 'of others'));
    };
    assert.deepEqual((await land(appOf(s), checkout(s), { ...w, wait: meanwhile })).live, [1]);
    assert.equal(w.tested.length, tested, path);
    assert.deepEqual([word(s, 'a'), s.git('ls-tree', '--name-only', 'main', path)], ['new', path]);
  }
});

test('S-PLN-001 a round writes several issues side by side, and they go live as one group', async () => {
  const s = fakeServer(files(), [{ title: 'N-001: a', body: ticket('a') }, { title: 'N-002: b', body: ticket('b') }, { title: 'N-003: c after b', body: ticket('c', { blockedBy: [2] }) }, { title: 'N-004: b again', body: ticket('b') }]);
  const first = await round(s, [1, 2, 3], modelOf({ a: ['new'], b: ['wrong', 'new'], c: ['new'] }));
  assert.deepEqual(first.written.sort(), [1, 2, 3]); // c is written as soon as b has passed
  assert.deepEqual(states(s), ['written', 'written', 'written', 'inbox']);
  assert.equal(word(s, 'a'), 'old');
  // A part of the backlog that is finished leaves alone what another part has written.
  assert.deepEqual((await report(appOf(s), checkout(s), [])).open, []);
  const w = world(s);
  const done = await land(appOf(s), checkout(s), w);
  assert.deepEqual(done.live.sort(), [1, 2, 3]);
  assert.equal(w.tested.length, 1);
  assert.deepEqual([word(s, 'a'), word(s, 'b'), word(s, 'c')], ['new', 'new', 'new']);
  assert.deepEqual(states(s), ['live', 'live', 'live', 'inbox']);
  assert.equal(s.git('ls-tree', '-r', '--name-only', 'main', '.assembly/proof').split('\n').length, 1);
  const counters = readCounters(await s.gh.listComments(2), 'line[bot]');
  assert.deepEqual([counters.requests, counters.fixTries, counters.outcome], [2, 1, 'live']);
  assert.deepEqual((await report(appOf(s), checkout(s), [1, 2, 3, 4])).open.map((o) => o.issue), [4]);
});

test('S-PLN-020 a round is written while the one before goes live, and nothing of either is lost', async () => {
  const s = fakeServer(files(), names.map((n, i) => ({ title: `N-00${i + 1}: ${n}`, body: ticket(n, n === 'd' ? { blockedBy: [2] } : {}) })));
  await round(s, [1, 2], modelOf({ a: ['new'], b: ['new'] }));
  const w = world(s);
  let second: { written: number[] } | undefined;
  // The second round begins and saves its answers while the first one waits for its checks.
  const done = await land(appOf(s), checkout(s), { ...w, wait: async (ms) => { second ??= await round(s, [1, 2, 3, 4], modelOf({ c: ['new'], d: ['new'] })); await w.wait(ms); } });
  assert.deepEqual(second!.written, [3, 4]);
  assert.deepEqual(done.live.sort(), [1, 2, 3, 4]); // what was saved meanwhile goes live in the same job
  assert.deepEqual(names.map((n) => word(s, n)), ['new', 'new', 'new', 'new']);
  assert.deepEqual(states(s), ['live', 'live', 'live', 'live']);
});

test('S-PLN-021 an answer that stands on something the landing sent back is kept and not saved as written', async () => {
  const s = fakeServer(files(), names.map((n, i) => ({ title: `N-00${i + 1}: ${n}`, body: ticket(n, n === 'd' ? { blockedBy: [2] } : {}) })));
  await round(s, [2], modelOf({ b: ['new'] }));
  // The round is open when b goes live, breaks the page and comes back.
  const { batch } = await openRound(appOf(s), checkout(s), [1, 2, 3, 4]);
  assert.deepEqual(batch.starts.map((x) => x.issue).sort(), [1, 3, 4]);
  const done = await land(appOf(s), checkout(s), world(s, () => (word(s, 'b') === 'new' ? ['the page is empty'] : [])));
  assert.deepEqual(done.back, [2]);
  let b = await reviewAll(checkout(s, batch.base), travel(batch));
  b = (await codeAll(checkout(s, b.base), b, modelOf({ a: ['new'], c: ['new'], d: ['new'] }), 0, true)).batch;
  b = testGroup(checkout(s, b.base), await testAll(checkout(s, b.base), b));
  const closed = await closeRound(appOf(s), checkout(s), travel(b));
  assert.deepEqual([closed.written.sort(), closed.left], [[1, 3], [4]]);
  assert.deepEqual(states(s), ['written', 'working', 'written', 'working']);
  assert.deepEqual((await land(appOf(s), checkout(s), world(s))).live.sort(), [1, 3]);
});

test('S-PLN-002 one bad issue in a group is found by halving, the others go live without it', async () => {
  // The product's unit tests run only for the group, and they refuse the new word of c.
  const s = fakeServer(files({}, { test: "! grep -q \"'new'\" src/c.mjs" }), names.map((n, i) => ({ title: `N-00${i + 1}: ${n}`, body: ticket(n) })));
  const said: string[] = [];
  const log = console.log;
  console.log = (line: string) => void said.push(line);
  const done = await round(s, [1, 2, 3, 4], modelOf({ a: ['new'], b: ['new'], c: ['new'], d: ['new'] })).finally(() => { console.log = log; });
  assert.deepEqual([done.written.sort(), done.left], [[1, 2, 4], [3]]);
  // While it is halved only the test that failed is asked; what is left over passes every test once more.
  assert.deepEqual(said.flatMap((l) => /^(\d) issues together, (.*): (\w+)/.exec(l)?.slice(1).join(' ') ?? []), [
    // Red twice before it is halved; c is blamed because it is red twice with it and green without it.
    '4 files, rules, unit, scenarios, accessibility, keys red', '4 unit red', '2 unit green', '3 unit red', '3 unit red', '2 unit green', '3 unit green', '3 files, rules, unit, scenarios, accessibility, keys green']);
  assert.equal(stateOf(s.issues[2]!.labels), 'working');
  // The next round gets the text that failed and what broke.
  const again = await openRound(appOf(s), checkout(s), [1, 2, 3, 4]);
  assert.deepEqual(again.batch.starts.map((x) => x.issue), [3]);
  assert.match(again.batch.starts[0]!.last!.files[0]![1], /'new'/);
  assert.equal(again.batch.starts[0]!.counters.tries, 1);
});

test('S-PLN-003 a group that breaks the live product comes back whole, and only the issue that broke it stays out', async () => {
  const s = fakeServer(files({ group: 4 }), names.map((n, i) => ({ title: `N-00${i + 1}: ${n}`, body: ticket(n) })));
  await round(s, [1, 2, 3, 4], modelOf({ a: ['new'], b: ['new'], c: ['new'], d: ['new'] }));
  const done = await land(appOf(s), checkout(s), world(s, () => (word(s, 'b') === 'new' ? ['the page is empty'] : [])));
  assert.deepEqual([done.live.sort(), done.back], [[1, 3, 4], [2]]);
  assert.deepEqual([word(s, 'a'), word(s, 'b'), word(s, 'c'), word(s, 'd')], ['new', 'old', 'new', 'new']);
  assert.deepEqual(states(s), ['live', 'working', 'live', 'live']);
  assert.equal(s.issues[1]!.closed, false);
  assert.ok((await s.gh.listComments(2)).some((c) => c.body.includes('the page is empty')));
});

test('S-PLN-004 a used up limit stops the coder, and the answers it has are not asked again', async () => {
  const s = fakeServer(files(), names.map((n, i) => ({ title: `N-00${i + 1}: ${n}`, body: ticket(n) })));
  const { batch } = await openRound(appOf(s), checkout(s), [1, 2, 3, 4]);
  const reviewed = await reviewAll(checkout(s), batch);
  const net = modelOf({ a: ['new'], b: [429, 429, 'new'], c: ['new', 'new'], d: ['new', 'new'] });
  const one = await codeAll(checkout(s), reviewed, net, 0);
  delete net.spent; // the next job asks again
  assert.equal(one.quota, true);
  assert.ok(one.batch.starts[0]!.answer);
  const two = await codeAll(checkout(s), travel(one.batch), net, 0);
  assert.equal(two.quota, false);
  assert.ok(two.batch.starts.every((x) => x.answer));
  assert.deepEqual(two.batch.starts.map((x) => x.counters.requests), [1, 1, 1, 1]);
});

test('a repair that breaks more than it mends is not the one that is repaired next', () => {
  assert.equal(distance('[scenarios]\nx.py\nFAILED S-1 a\nFAILED S-2 b'), 2);
  assert.equal(distance('[rules]\na.py, line 3: C901: too complex\n\n[scenarios]\nx.py\nFAILED S-1 a'), 1.5);
  assert.ok(distance('[scenarios]\nx.py did not run to its end:\n') > 40);
  const near = { files: [['a', 'near']] as [string, string][], failed: '[scenarios]\nFAILED S-1 a' };
  const worse = keepBest(near, '[scenarios]\nFAILED S-1 a\nFAILED S-2 b', [['a', 'far']]);
  assert.deepEqual(worse.files, near.files);
  assert.match(worse.failed, /^\[scenarios\]\nFAILED S-1 a\n\nThe answer after it was worse/);
  assert.equal(keepBest(worse, 'cut off', []).failed, '[scenarios]\nFAILED S-1 a\n\nThe answer after it could not be used: cut off');
  assert.deepEqual(keepBest(worse, '[scenarios]\nFAILED S-2 b', [['a', 'same']]).files, [['a', 'same']]);
});

test('the agent starts only when the quick models have nothing more to do, or at the last try', async () => {
  const s = fakeServer(files(), names.map((n, i) => ({ title: `N-00${i + 1}: ${n}`, body: ticket(n) })));
  const { batch } = await openRound(appOf(s), checkout(s), [1, 2]);
  const reviewed = await reviewAll(checkout(s), batch);
  const hard = { ...reviewed, starts: reviewed.starts.map((x) => (x.issue === 1 ? { ...x, counters: { ...x.counters, level: 2 as const } } : x)) };
  const asked = async (b: typeof hard, last: boolean) => {
    const seen = new Set<number>();
    const net = modelOf({ a: ['new', 'new', 'new'], b: ['new'] });
    const fetch = net.fetch;
    net.fetch = (url, init) => {
      const n = ['a', 'b'].findIndex((x) => String(init?.body).includes(`The word of ${x} is new.`));
      if (n >= 0) seen.add(n + 1);
      return fetch(url, init);
    };
    await codeAll(checkout(s), travel(b) as typeof hard, net, 0, last);
    return [...seen].sort();
  };
  assert.deepEqual(await asked(hard, false), [2]);
  assert.deepEqual(await asked(hard, true), [1, 2]);
  assert.deepEqual(await asked({ ...hard, starts: hard.starts.slice(0, 1) }, false), [1]);
});

test('a used up limit of the agent holds back only its own issues, and the last try is kept for the next run', async () => {
  const s = fakeServer(files(), names.map((n, i) => ({ title: `N-00${i + 1}: ${n}`, body: ticket(n) })));
  const net = modelOf({ a: ['new'], b: ['bad', 'worse', 'bad', 'worse', 'bad', 'wrong'], c: ['new'], d: ['bad', 'new'] });
  const done = await round(s, [1, 2, 3, 4], net);
  assert.deepEqual([done.written.sort(), done.left], [[1, 3, 4], [2]]);
  assert.equal(stateOf(s.issues[1]!.labels), 'working');
  const kept = () => s.comments.filter((c) => c.issue === 2 && c.body.includes('goes on with it')).length;
  assert.equal(kept(), 1);
  const next = await openRound(appOf(s), checkout(s), [2]);
  assert.match(next.batch.starts[0]!.last!.files[0]![1], /wrong/);
  const { level, second } = next.batch.starts[0]!.counters;
  assert.deepEqual([level, second], [1, true]); // the quick models try once more before the agent does
  await round(s, [2], modelOf({ b: [429, 429, 429, 429, 429, 429] }), true);
  assert.equal(stateOf(s.issues[1]!.labels), 'waiting-quota');
  assert.equal(kept(), 1);
});

test('S-PLN-005 stored data and settings: no cheap model changes a setting, and stored data waits for a copy', async () => {
  const s = fakeServer({ ...files({ releaseFiles: ['src/a.mjs'] }), '.assembly/design.json': JSON.stringify({ ...design, storedData: ['src/b.mjs'] }) }, names.map((n, i) => ({ title: `N-00${i + 1}: ${n}`, body: ticket(n, n === 'd' ? { blockedBy: [2] } : {}) })));
  const done = await round(s, [1, 2, 3, 4], modelOf({ a: ['new'], c: ['new'], d: ['new'] }));
  assert.match(done.held[0]!.why, /touches stored data/);
  assert.deepEqual([done.written.sort(), done.left], [[3], [1]]);
  assert.match(done.held[1]!.why, /it waits for #2/);
  assert.equal(stateOf(s.issues[0]!.labels), 'for-architect');
  const landed = await land(appOf(s), checkout(s), world(s));
  assert.deepEqual([landed.live, landed.waits], [[3], []]);
});

test('while nobody has the product, stored data lands on its tests alone, and a release ends that', async () => {
  const { '.assembly/config.json': text, ...rest } = files() as Record<string, string>;
  const { live: _, ...own } = JSON.parse(text!) as Record<string, unknown>;
  const s = fakeServer({ ...rest, '.assembly/config.json': JSON.stringify({ ...own, released: false }), '.assembly/design.json': JSON.stringify({ ...design, storedData: ['src/b.mjs'] }) }, [{ title: 'N-001: b', body: ticket('b') }]);
  assert.deepEqual((await round(s, [1], modelOf({ b: ['new'] }))).written, [1]);
  s.releases.push({ draft: false, tag_name: 'v1' });
  await assert.rejects(land(appOf(s), checkout(s), world(s)), /there is a release/);
  s.releases.length = 0;
  assert.deepEqual((await land(appOf(s), checkout(s), world(s))).live, [1]);
});

const stored = { workflow: 'ops.yml', inputs: { script: 'copy', args: '<action> --name <name>' }, build: { workflow: 'pipeline.yml', inputs: { run: 'build' } } };
const storing = (own: object = stored, storedData = ['src/b.mjs']) => fakeServer({ ...files({ stored: own }), '.assembly/design.json': JSON.stringify({ ...design, storedData }) }, names.map((n, i) => ({ title: `N-00${i + 1}: ${n}`, body: ticket(n, n === 'd' ? { blockedBy: [2] } : {}) })));
const all = () => modelOf({ a: ['new'], b: ['new'], c: ['new'], d: ['new'] });
const flowsOf = (s: Server) => s.flows.map((f) => f.replace(/ --name run-\d+-(\d+)/, ' $1'));

test('S-PLN-006 stored tables are marked before the merge, built and checked after it, and what stores nothing goes first', async () => {
  const s = storing();
  assert.deepEqual((await round(s, [1, 2, 3, 4], all())).left, []);
  const w = world(s);
  const landed = await land(appOf(s), checkout(s), w);
  assert.deepEqual([landed.live, landed.waits], [[1, 3, 2, 4], []]);
  assert.equal(w.tested.length, 2);
  assert.deepEqual(flowsOf(s), ['ops.yml copy save 2', 'pipeline.yml build', 'ops.yml copy check 2', 'ops.yml copy end 2']);
});

test('S-PLN-007 a loss in the stored tables brings code and tables back, and the issue that made it is found', async () => {
  const s = storing();
  await round(s, [1, 2, 3, 4], all());
  s.flowRed.is = (f) => f.includes(' check ') && word(s, 'b') === 'new';
  s.logs.push('silver.rates: the table is gone');
  const first = await land(appOf(s), checkout(s), world(s));
  assert.deepEqual([first.live, first.back, first.waits.map((w) => w.why)], [[1, 3], [], ['the stored tables are built once in a round', 'the stored tables are built once in a round']]);
  const landed = await land(appOf(s), checkout(s), world(s));
  assert.deepEqual([landed.live, landed.back, landed.waits.map((w) => w.issue)], [[], [2], [4]]);
  assert.deepEqual([word(s, 'b'), word(s, 'd')], ['old', 'old']);
  assert.deepEqual(flowsOf(s), [2, 1].flatMap((n) => [`ops.yml copy save ${n}`, 'pipeline.yml build', `ops.yml copy check ${n}`, `ops.yml copy restore ${n}`, `ops.yml copy end ${n}`]));
  assert.ok((await s.gh.listComments(2)).some((c) => c.body.includes('silver.rates: the table is gone')));
  assert.match(s.git('for-each-ref', 'refs/line/stored-limit'), /stored-limit\/1$/);
});

/** A job that GitHub ends in the middle: this part of the world stops it once. */
const cutAt = (w: World, where: 'wait' | 'pages'): World => {
  let cut = false;
  const stop = async <T>(go: () => Promise<T>): Promise<T> => {
    if (cut) return go();
    cut = true;
    throw new Error('cut off');
  };
  return where === 'wait' ? { ...w, wait: (ms) => stop(() => w.wait(ms)) } : { ...w, pages: (live) => stop(() => w.pages(live)) };
};

test('the stop button lets a landing finish its group, takes no further one and ends the run', async () => {
  const s = fakeServer(files({ group: 1 }), [{ title: 'N-001: a', body: ticket('a') }, { title: 'N-002: b', body: ticket('b') }]);
  await round(s, [1, 2], modelOf({ a: ['new'], b: ['new'] }));
  const w = world(s);
  const ended: string[] = [];
  const a: App = { ...appOf(s), actions: (async (method: string, path: string, body?: unknown) => {
    if (path.endsWith('/cancel')) return void ended.push(path);
    return path === '/actions/workflows/build.yml' ? { state: w.tested.length ? 'disabled_manually' : 'active' } : s.call(method, path, body);
  }) as App['actions'] };
  await assert.rejects(land(a, checkout(s), w), /stop button/);
  assert.deepEqual(states(s), ['live', 'written']);
  assert.deepEqual(ended, [`/actions/runs/${a.run.split('/').at(-1)}/cancel`]);
});

test('a landing that was cut off before or after its merge is finished by the next one', async () => {
  for (const where of ['wait', 'pages'] as const) {
    const s = fakeServer(files(), [{ title: 'N-001: a', body: ticket('a') }, { title: 'N-002: b', body: ticket('b') }]);
    await round(s, [1, 2], modelOf({ a: ['new'], b: ['new'] }));
    await assert.rejects(land(appOf(s), checkout(s), cutAt(world(s), where)), /cut off/);
    assert.deepEqual([word(s, 'a'), states(s)], [where === 'wait' ? 'old' : 'new', ['written', 'written']]);
    const w = world(s);
    assert.deepEqual((await land(appOf(s), checkout(s), w)).live.sort(), [1, 2]);
    assert.deepEqual([states(s), word(s, 'b'), w.tested.length], [['live', 'live'], 'new', where === 'wait' ? 1 : 0]);
    assert.equal(s.pulls.filter((p) => p.open).length, 0);
    assert.equal(s.git('for-each-ref', 'refs/line/landing'), '');
  }
});

test('a landing that was cut off after its merge and turns out broken goes back, and the issue that broke it is found', async () => {
  const s = fakeServer(files(), [{ title: 'N-001: a', body: ticket('a') }, { title: 'N-002: b', body: ticket('b') }]);
  await round(s, [1, 2], modelOf({ a: ['new'], b: ['new'] }));
  const broken = () => (word(s, 'b') === 'new' ? ['the page is empty'] : []);
  await assert.rejects(land(appOf(s), checkout(s), cutAt(world(s, broken), 'pages')), /cut off/);
  const done = await land(appOf(s), checkout(s), world(s, broken));
  assert.deepEqual([done.live, done.back, word(s, 'a'), word(s, 'b')], [[1], [2], 'new', 'old']);
});

test('what a cut-off round had finished passes in the next one without a question to the coder', async () => {
  const s = fakeServer(files(), [{ title: 'N-001: a', body: ticket('a') }, { title: 'N-002: b', body: ticket('b') }]);
  const { batch } = await openRound(appOf(s), checkout(s), [1, 2]);
  const { batch: coded } = await codeAll(checkout(s, batch.base), await reviewAll(checkout(s, batch.base), travel(batch)), modelOf({ a: ['new'], b: ['wrong'] }), 0, false);
  const tested = await testAll(checkout(s, batch.base), travel(coded));
  assert.deepEqual(await takeOver(appOf(s), checkout(s), travel(tested)), [1]);
  assert.deepEqual((await round(s, [1, 2], modelOf({ b: ['new'] }))).written.sort(), [1, 2]);
  assert.deepEqual(await takeOver(appOf(s), checkout(s), travel(tested)), [], 'what is written already stays as it is');
  assert.deepEqual(states(s), ['written', 'written']);
});

test('a trial takes only the first issues, and the others say why they wait', async () => {
  const s = fakeServer(files(), [{ title: 'N-001: a', body: ticket('a') }, { title: 'N-002: b', body: ticket('b') }, { title: 'N-003: c', body: ticket('c') }]);
  const { batch, held } = await openRound(appOf(s), checkout(s), [1, 2, 3], 2);
  assert.deepEqual([batch.starts.map((x) => x.issue), held], [[1, 2], [{ issue: 3, why: 'the round is full' }]]);
});

test('only the last run that chose issues can have a cut-off round', async () => {
  const job = (name: string, conclusion: string | null = 'success') => ({ name, conclusion });
  const lost = (jobs: Record<number, ReturnType<typeof job>[]>) => lostRound({
    run: 'https://example.org/run/50',
    actions: async (_: string, path: string) => (path.includes('/workflows/') ? { workflow_runs: Object.keys(jobs).map((id) => ({ id: Number(id), status: 'completed' })) }
      : path.includes('/jobs') ? { jobs: jobs[Number(path.split('/')[3])] } : { workflow_id: 3 }),
  } as unknown as App);
  const cut = [job('Round 1 / Choose'), job('Round 1 / Try 1 / Write'), job('Round 1 / Save'), job('Round 2 / Choose'), job('Round 2 / Try 1 / Write'), job('Round 2 / Try 2 / Write', 'cancelled'), job('Round 2 / Save', 'skipped')];
  const whole = [job('Round 1 / Choose'), job('Round 1 / Try 1 / Write'), job('Round 1 / Save')];
  assert.deepEqual(await lost({ 40: cut, 30: whole }), { run: 40, round: '02' });
  assert.equal(await lost({ 40: whole, 30: cut }), undefined);
  assert.deepEqual(await lost({ 40: [job('Round 1 / Choose', 'failure')], 30: cut }), { run: 30, round: '02' });
  assert.equal(await lost({ 40: [job('Round 1 / Choose'), job('Round 1 / Try 1 / Write', 'skipped'), job('Round 1 / Save', 'skipped')], 30: cut, 60: cut }), undefined);
});

test('S-PLN-010 while another issue that stores something can still be written, a few of them do not start a long build', async () => {
  const s = storing();
  await round(s, [2], modelOf({ b: ['new'] }));
  const sparing = async (issues?: number[]) => land(appOf(s), checkout(s), { ...world(s), sparing: true, ...(issues ? { issues } : {}) });
  // The first two store nothing, and the fourth only stands on the one that is written.
  assert.deepEqual((await sparing()).live, [2]);

  const t = fakeServer({ ...files({ stored }), '.assembly/design.json': JSON.stringify({ ...design, storedData: ['src/b.mjs', 'src/c.mjs', 'src/d.mjs'] }) }, names.map((n, i) => ({ title: `N-00${i + 1}: ${n}`, body: ticket(n, n === 'd' ? { blockedBy: [3] } : {}) })));
  await round(t, [1, 2], modelOf({ a: ['new'], b: ['new'] }));
  const go = async (issues: number[]) => land(appOf(t), checkout(t), { ...world(t), sparing: true, issues });
  const first = await go([1, 2, 3]);
  assert.deepEqual([first.live, first.waits.map((w) => w.issue), flowsOf(t)], [[1], [2], []]);
  assert.match(first.waits[0]!.why, /built when 40 issues need it, no other issue of the run can join/);
  // The third waits for the architect, and the fourth waits for the third, so nothing more can come.
  t.issues[2]!.labels = ['line:for-architect'];
  assert.deepEqual((await go([1, 2, 3, 4])).live, [2]);
  // What only another run can write holds up nobody.
  t.issues[2]!.labels = ['line:inbox'];
  await round(t, [3], modelOf({ c: ['new'] }));
  assert.deepEqual((await go([1, 2, 3])).live, [3]);
});

test('S-LND-009 a product whose build is quick builds for whatever is ready, more than once in a job', async () => {
  const s = storing({ ...stored, minutes: 20 }, ['src/b.mjs', 'src/c.mjs']);
  await round(s, [1, 2, 3, 4], all());
  s.git('update-ref', 'refs/line/stored-limit/1', 'main');
  s.issues.push({ ...s.issues[1]!, number: 5, title: 'N-005: b again', labels: ['line:inbox'] }); // it stores something and is still to be written
  const landed = await land(appOf(s), checkout(s), { ...world(s), sparing: true, left: () => 140 });
  assert.deepEqual([landed.live, landed.waits], [[1, 2, 4, 3], []]); // the fourth only waited for the second
  assert.equal(flowsOf(s).filter((f) => f === 'pipeline.yml build').length, 2);
});

test('S-LND-010 the limit of a red group with stored tables grows again with every group that goes live, and then goes away', async () => {
  const s = storing(stored, ['src/b.mjs', 'src/c.mjs']);
  await round(s, [1, 2, 3, 4], all());
  for (const n of [1, 2, 3]) s.git('update-ref', `refs/line/stored-limit/${n}`, 'main'); // as an earlier version left them
  const marks = () => s.git('for-each-ref', '--format=%(refname:lstrip=3)', 'refs/line/stored-limit').split('\n').filter(Boolean);
  assert.deepEqual([(await land(appOf(s), checkout(s), world(s))).live, marks()], [[1, 2, 4], ['2']]);
  s.git('update-ref', '-d', 'refs/line/stored-limit/2');
  s.git('update-ref', 'refs/line/stored-limit/20', 'main');
  assert.deepEqual([(await land(appOf(s), checkout(s), world(s))).live, marks()], [[3], []]);
});

test('S-PLN-018 a check corrected on the main branch after the answer was written keeps the answer, and its group is tested with the new check', async () => {
  const correct = async (s: Server, text: string) => {
    const place = '.assembly/proof/ops/proof/home/a.mjs';
    const { sha } = await s.call<{ sha: string }>('POST', '/git/trees', { base_tree: 'main', tree: [{ path: place, mode: '100644', type: 'blob', content: text }] });
    s.git('update-ref', 'refs/heads/main', s.git('commit-tree', sha, '-p', 'main', '-m', 'the check is corrected'));
  };
  const s = fakeServer(files(), [{ title: 'N-001: a', body: ticket('a') }, { title: 'N-002: b', body: ticket('b') }]);
  await round(s, [1], modelOf({ a: ['new'] }));
  await correct(s, `${proof('a')}// corrected\n`);
  assert.deepEqual((await round(s, [1, 2], modelOf({ b: ['new'] }))).written, [2]); // the first one is not asked again
  assert.deepEqual((await land(appOf(s), checkout(s), world(s))).live.sort(), [1, 2]);
  assert.match(s.git('show', 'main:ops/proof/home/a.mjs'), /corrected$/);
  assert.doesNotMatch(s.git('ls-tree', '-r', '--name-only', 'main', '.assembly/proof'), /a\.mjs/);
  // An answer the new check refuses does not go live.
  const t = fakeServer(files(), [{ title: 'N-001: a', body: ticket('a') }]);
  await round(t, [1], modelOf({ a: ['new'] }));
  await correct(t, proof('a', 'newest'));
  assert.deepEqual((await land(appOf(t), checkout(t), world(t))).back, [1]);
});

test('S-PLN-019 a round does not ask the coder when the product breaks its own rules before anything is written', async () => {
  const s = fakeServer(files({}, { lint: 'grep -q old src/b.mjs || { echo "b is broken"; exit 1; }' }), [{ title: 'N-001: a', body: ticket('a') }]);
  const { batch } = await openRound(appOf(s), checkout(s), [1]);
  soundStart(checkout(s, batch.base), batch);
  const t = fakeServer({ ...files({}, { lint: 'echo "b is broken"; exit 1' }), '.assembly/solved/N-002/src/b.mjs': 'x\n' }, [{ title: 'N-001: a', body: ticket('a') }, { title: 'N-002: b', body: `<!-- task-id: N-002 -->\n${ticket('b')}` }]);
  const both = (await openRound(appOf(t), checkout(t), [1, 2])).batch;
  assert.throws(() => soundStart(checkout(t, both.base), both), /breaks its own rules[^]*b is broken/);
  soundStart(checkout(t, both.base), { ...both, starts: both.starts.filter((x) => x.issue === 2) }); // a ready answer may be the repair
});

test('S-PLN-017 the stored tables are marked only when the tests of the group are green, and not when the job is almost over', async () => {
  const s = storing();
  await round(s, [1, 2, 3, 4], all());
  const w = world(s);
  const order: string[] = [];
  const wait = w.wait;
  w.wait = async (ms) => { await wait(ms); order.push(`${w.tested.length} ${flowsOf(s).length}`); };
  const short = await land(appOf(s), checkout(s), { ...w, left: () => 199 });
  assert.deepEqual([short.live, short.waits.map((x) => x.issue), flowsOf(s)], [[1, 3], [2, 4], []]);
  assert.match(short.waits[0]!.why, /time of this job is too short/);
  const landed = await land(appOf(s), checkout(s), { ...w, left: () => 200 });
  assert.deepEqual(landed.live, [2, 4]);
  assert.ok(order.includes('2 0'), `tested before the copy: ${order.join(', ')}`);
});

test('a failed build that names a table sends back only the issue that wrote it', () => {
  const unit = (issue: number, ...files: string[]) => [{ issue, commit: '', files }];
  const parts = [unit(1, 'warehouse/models/silver/nbp/nbp_rates.sql'), unit(2, 'warehouse/models/gold/fact_price.sql', 'ops/proof/facts/price.py'), unit(3, 'warehouse/macros/rules/row_rule.sql')];
  const back = (fault: string) => named(parts, fault).map((u) => u[0]!.issue);
  assert.deepEqual(back('Runtime Error in model nbp_rates (models/silver/nbp/nbp_rates.sql)\n  double: PL, 2024'), [1]);
  assert.deepEqual(back('gold.fact_price: the table is gone'), [2]);
  assert.deepEqual(back('Runtime Error in model other_table: row_rule'), []);
});

test('S-PLN-008 when the tables cannot be marked, nothing is merged and the issues wait', async () => {
  const s = storing();
  await round(s, [1, 2, 3, 4], all());
  s.flowRed.is = (f) => f.includes(' save ');
  const landed = await land(appOf(s), checkout(s), world(s));
  assert.deepEqual([landed.live, landed.back, landed.waits.map((w) => w.issue)], [[1, 3], [], [2, 4]]);
  assert.match(landed.waits[0]!.why, /could not be marked, so nothing was changed/);
  assert.equal(word(s, 'b'), 'old');
});

test('S-PLN-009 when the tables cannot be brought back, the line stops and says so', async () => {
  const s = storing();
  await round(s, [1, 2, 3, 4], all());
  s.flowRed.is = (f) => / (check|restore) /.test(f);
  await assert.rejects(land(appOf(s), checkout(s), world(s)), /stored tables could not be brought back/);
  assert.ok(s.issues.some((i) => i.labels.includes('stops the line')));
});

test('issues that need each other stay together, and every other one stands after what it needs', () => {
  const needs: Record<number, number[]> = { 1: [3], 2: [1, 4], 3: [], 4: [2] };
  assert.deepEqual(units([1, 2, 3, 4].map((issue) => ({ issue, commit: '', files: [] })), (n) => needs[n]!).map((u) => u.map((w) => w.issue)), [[3], [1], [2, 4]]);
});

test('S-COD-005 what Claude wrote at level 3 is tested and lands like any answer, and no model is asked', async () => {
  const list = names.map((n, i) => ({ title: `N-00${i + 1}: ${n}`, body: `<!-- task-id: N-00${i + 1} -->\n${ticket(n)}` }));
  const s = fakeServer({ ...files(), '.assembly/solved/N-002/src/b.mjs': `export const word = 'new';\n` }, list);
  s.issues[1]!.labels = ['for-architect'];
  const done = await round(s, [1, 2], modelOf({ a: ['new'] }));
  assert.deepEqual([done.written.sort(), done.left], [[1, 2], []]);

  // A shared test program is changed by the architect only, and these files are the architect's.
  const own = fakeServer({ ...files({ testPaths: ['src/b.mjs'] }), '.assembly/solved/N-002/src/b.mjs': `export const word = 'new';\n` }, list);
  own.issues[1]!.labels = ['for-architect'];
  assert.deepEqual((await round(own, [2], modelOf({}))).written, [2]);
  const models = fakeServer(files({ testPaths: ['src/b.mjs'] }), list);
  assert.deepEqual((await round(models, [2], modelOf({ b: ['new'] }))).written, []);
});

test('a program that checks share is never run as a finished check, and a list comes with an answer that is ready', async () => {
  const body = `<!-- task-id: N-002 -->\n${ticket('b', { create: ['ops/proof/home/b.mjs', 'src/words.yaml', 'src/more.mjs'], startedBy: ['N-003'] })}`;
  const next = `<!-- task-id: N-003 -->\n${ticket('c', { change: ['src/more.mjs', 'src/c.mjs'], blockedBy: [2] })}`;
  const s = fakeServer({ ...files(),
    'ops/proof/worlds/shared.mjs': `// src/a.mjs, src/b.mjs and src/c.mjs\nthrow new Error('it is no check');\n`, '.assembly/proof/src/words.yaml': 'word: new\n',
    '.assembly/solved/N-002/src/b.mjs': `export const word = 'new';\n`, '.assembly/solved/N-003/src/c.mjs': `export const word = 'new';\n`, '.assembly/solved/N-002/src/more.mjs': 'export const m = 1;\n', '.assembly/solved/N-003/src/more.mjs': 'export const m = 2;\n' }, [{ title: 'N-001: a', body: ticket('a') }, { title: 'N-002: b', body }, { title: 'N-003: c', body: next }]);
  const done = await round(s, [1, 2, 3], modelOf({ a: ['new'] }));
  assert.deepEqual([done.written.sort(), done.left], [[1, 2, 3], []]); // N-003 changes a file that N-002 makes
});

test('an answer with much more than the check asks goes back to the coder, and to the architect only after its last try', async () => {
  const more = `new';\nexport const more = (a) => {\n  if (a > 1) return 1;\n  if (a < -9) return 2;\n  if (a === 0) return 3;\n  return a >= 1 && a <= 1 ? 4 : 5;\n};\nexport const x = '`;
  const s = fakeServer(files(), [{ title: 'N-001: a', body: ticket('a') }]);
  const answers = { a: [more, 'new'] };
  assert.deepEqual([(await round(s, [1], modelOf(answers))).written, answers.a], [[1], []]);
});

test('S-COD-005 an answer that Claude corrected after it was written does not go live, the next round takes the new one', async () => {
  const place = '.assembly/solved/N-001/src/a.mjs';
  const answer = (note: string) => `export const word = 'new'; // ${note}\n`;
  const s = fakeServer({ ...files(), [place]: answer('first'), 'second.mjs': answer('second') }, [{ title: 'N-001: a', body: `<!-- task-id: N-001 -->\n${ticket('a')}` }]);
  assert.deepEqual((await round(s, [1], modelOf({}))).written, [1]);
  const blob = s.git('rev-parse', 'main:second.mjs');
  const { sha } = await s.call<{ sha: string }>('POST', '/git/trees', { base_tree: 'main', tree: [{ path: place, mode: '100644', type: 'blob', sha: blob }] });
  s.git('update-ref', 'refs/heads/main', s.git('commit-tree', sha, '-p', 'main', '-m', 'corrected'));
  const early = await land(appOf(s), checkout(s), world(s));
  assert.deepEqual([early.live, early.waits.map((w) => w.issue)], [[], [1]]);
  assert.match(early.waits[0]!.why, /corrected his answer/);
  assert.deepEqual((await round(s, [1], modelOf({}))).written, [1]);
  assert.deepEqual((await land(appOf(s), checkout(s), world(s))).live, [1]);
  assert.equal(s.git('show', 'main:src/a.mjs'), answer('second').trim());
});

test('a ready answer keeps what others changed in its file meanwhile, and stops where both changed the same place', async () => {
  const place = '.assembly/solved/N-001/src/a.mjs';
  const text = (word: string, first = 'first', last = 'last') => `// ${first}\n// 1\n// 2\n// 3\nexport const word = '${word}';\n// 4\n// 5\n// 6\n// ${last}\n`;
  const start = () => fakeServer({ ...files(), 'src/a.mjs': text('old'), [place]: text('new'), 'x.mjs': text('old', 'newer'), 'y.mjs': text('other'), 'z.mjs': text('new', 'first', 'corrected') }, [{ title: 'N-001: a', body: `<!-- task-id: N-001 -->\n${ticket('a')}` }]);
  const put = async (s: Server, path: string, from: string) => {
    const { sha } = await s.call<{ sha: string }>('POST', '/git/trees', { base_tree: 'main', tree: [{ path, mode: '100644', type: 'blob', sha: s.git('rev-parse', `main:${from}`) }] });
    s.git('update-ref', 'refs/heads/main', s.git('commit-tree', sha, '-p', 'main', '-m', 'N-009: another issue'));
  };
  const s = start();
  await put(s, 'src/a.mjs', 'x.mjs');
  assert.deepEqual((await round(s, [1], modelOf({}))).written, [1]);
  assert.deepEqual((await land(appOf(s), checkout(s), world(s))).live, [1], 'it differs from the ready answer, and that is no correction');
  assert.equal(s.git('show', 'main:src/a.mjs'), text('new', 'newer').trim());
  const again = start();
  await put(again, 'src/a.mjs', 'x.mjs');
  await round(again, [1], modelOf({}));
  await put(again, place, 'z.mjs');
  assert.match((await land(appOf(again), checkout(again), world(again))).waits[0]!.why, /corrected his answer/);
  const both = start();
  await put(both, 'src/a.mjs', 'y.mjs');
  const done = await round(both, [1], modelOf({}));
  assert.deepEqual([done.written, states(both)], [[], ['for-architect']]);
  assert.match((await both.gh.listComments(1)).map((c) => c.body).join(), /src\/a\.mjs was changed at the same place .* by: N-009: another issue/);
});

test('the coder sees the columns of the lists that a check names', () => {
  const s = fakeServer({ ...files(), 'lists/kpi/_shared.csv': 'kpi_key,name_en\n', 'lists/kpi/nbp.csv': 'kpi_key,name_en\nrate,Rate\n', 'seeds/age.csv': 'age_key,sort\n_T,1\n', 'seeds/sex.csv': 'sex_key\n' }, []);
  assert.deepEqual(listsNamed(checkout(s), ['lists({"kpi": []}) for nbp, and age.csv']), ['--- lists/kpi/_shared.csv\nkpi_key,name_en\n', '--- seeds/age.csv\nage_key,sort\n_T,1']);
});

test('S-COD-005 answers of Claude that build on each other pass in one round, and a wrong one goes back without a model', async () => {
  const solved = (n: string, id: string, text = `export const word = 'new';\n`) => ({ [`.assembly/solved/${id}/src/${n}.mjs`]: text });
  const list = names.map((n, i) => ({ title: `N-00${i + 1}: ${n}`, body: `<!-- task-id: N-00${i + 1} -->\n${ticket(n, { blockedBy: n === 'b' ? [1] : n === 'c' ? [2] : [] })}` }));
  const grown = (n: string) => `export { word } from './${n}.mjs';\n`; // new only on top of what it needs
  const s = fakeServer({ ...files(), ...solved('a', 'N-001'), ...solved('b', 'N-002', grown('a')), ...solved('c', 'N-003', grown('b')), ...solved('d', 'N-004', `export const word = 'wrong';\n`) }, list);
  const done = await round(s, [1, 2, 3, 4], modelOf({}));
  assert.deepEqual([done.held, done.written.sort(), done.left], [[], [1, 2, 3], [4]]);
  assert.equal(stateOf(s.issues[3]!.labels), 'for-architect');

  // One that stands on the answer of a model waits until that one has passed.
  const waits = fakeServer({ ...files(), ...solved('b', 'N-002', grown('a')) }, list);
  assert.deepEqual((await openRound(appOf(waits), checkout(waits), [1, 2])).batch.starts.map((x) => [x.issue, x.needs, x.under]), [[1, undefined, undefined], [2, [1], undefined]]);
});

test('an answer kept from an earlier round is tested on top of the ready answers it builds on', async () => {
  const list = ['a', 'b'].map((n, i) => ({ title: `N-00${i + 1}: ${n}`, body: `<!-- task-id: N-00${i + 1} -->\n${ticket(n, { blockedBy: n === 'b' ? [1] : [] })}` }));
  const grown = `export { word } from './a.mjs';\n`; // new only on top of what it needs
  const s = fakeServer({ ...files(), '.assembly/solved/N-001/src/a.mjs': `export const word = 'new';\n`, '.assembly/solved/N-002/src/b.mjs': grown }, list);
  const { batch } = await openRound(appOf(s), checkout(s), [1, 2]);
  const kept = batch.starts.map((x): Start => ({ ...x, result: 'reviewed', ...(x.issue === 2 ? { last: { files: [['src/b.mjs', grown]], failed: PASSED } } : {}) }));
  const asked = await codeAll(checkout(s), { ...batch, starts: kept }, modelOf({}));
  assert.deepEqual((await testAll(checkout(s), asked.batch)).starts.map((x) => [x.issue, x.result]), [[1, 'passed'], [2, 'passed']]);
});

test('a test that failed for a download runs once more, any other failure stands', () => {
  const s = fakeServer(files(), []);
  const none = { task: 'N-001', change: [], create: [], remove: [] } as unknown as Parameters<typeof testsOf>[2];
  const asked: string[][] = [];
  const answer = (log: string): Parameters<typeof testsOf>[4] => (_, names = []) => {
    asked.push([...names]);
    return names.map((name) => (name === 'scenarios' && asked.length === 1 ? { name, result: 'failed', log } : { name, result: 'passed', log: '' })) as ReturnType<NonNullable<Parameters<typeof testsOf>[4]>>;
  };
  const folder = checkout(s);
  assert.deepEqual(testsOf(folder, 'HEAD', none, ['rules', 'scenarios'], answer('(ERROR Could not establish connection)')).map((r) => r.result), ['passed', 'passed']);
  assert.deepEqual(asked.splice(0), [['rules', 'scenarios'], ['scenarios']]);
  assert.deepEqual(testsOf(folder, 'HEAD', none, ['rules', 'scenarios'], answer('HeadObject operation: Could not connect to server')).map((r) => r.result), ['passed', 'passed']); // the store beside the test (OPER-012, 29 Dec 2026)
  asked.length = 0;
  assert.deepEqual(testsOf(folder, 'HEAD', none, ['rules', 'scenarios'], answer('expected 1, found 2')).map((r) => r.result), ['passed', 'failed']);
});

test('S-PLN-014 an issue is started when what it needs has passed, in the same round and on top of it', async () => {
  const both = `import { word as a } from '../../../src/a.mjs';\n${proof('b').replace("word === 'new'", "word === 'new' && a === 'new'")}`;
  const list = [ticket('d'), ticket('b', { blockedBy: [3] }), ticket('a')].map((body, i) => ({ title: `N-00${i + 1}: x`, body }));
  const s = fakeServer({ ...files(), '.assembly/proof/ops/proof/home/b.mjs': both }, list);
  const { batch } = await openRound(appOf(s), checkout(s), [1, 2, 3]);
  assert.deepEqual(batch.starts.map((x) => [x.issue, x.needs]), [[3, undefined], [1, undefined], [2, [3]]]); // the one that holds up others goes first
  // The second issue is asked for once: not before the second try of the first one passed.
  const done = await round(s, [1, 2, 3], modelOf({ a: ['wrong', 'new'], b: ['new'], d: ['new'] }));
  assert.deepEqual([done.written.sort(), done.left], [[1, 2, 3], []]);
});

test('every free issue gets a place, before those that wait, and one that changes the same file follows the other', async () => {
  // 1 holds up 2 and 3, which wait. 4 waits for nothing, and changes the file of 1.
  const list = [ticket('a'), ticket('b', { blockedBy: [1] }), ticket('c', { blockedBy: [2] }), ticket('a')].map((body, i) => ({ title: `N-00${i + 1}: x`, body }));
  const s = fakeServer(files(), list);
  const { batch, held } = await openRound(appOf(s), checkout(s), [1, 2, 3, 4]);
  assert.deepEqual(batch.starts.map((x) => [x.issue, x.needs]), [[1, undefined], [4, [1]], [2, [1]], [3, [1, 2]]]);
  assert.deepEqual(held, []);
});

test('what has to be tested is shared out evenly among the workers', () => {
  const start = (issue: number, answer?: string) => ({ issue, result: answer ? 'reviewed' : 'open', answer }) as unknown as Start;
  const b: Batch = { base: 'x', starts: [start(1, 'x'), start(2), start(3, 'x'), start(4), start(5, 'x'), start(6)] };
  assert.deepEqual([0, 1, 2].map((w) => part(b, w, 3).starts.map((x) => x.issue)), [[1, 2], [3, 4], [5, 6]]);
});

test('S-PLN-015 an issue never started keeps its tries, and one that waits for no issue of the round is held', async () => {
  const s = fakeServer(files(), [{ title: 'N-001: a', body: ticket('a') }, { title: 'N-002: b', body: ticket('b', { blockedBy: [1] }) }]);
  assert.match((await openRound(appOf(s), checkout(s), [2])).held[0]!.why, /it waits for #1/);
  assert.deepEqual((await round(s, [1, 2], modelOf({ a: ['1', '2', '3', '4', '5', '6'], b: [] }))).left, [1, 2]);
  assert.equal(readCounters(await s.gh.listComments(2), 'line[bot]').fixTries, 0);
});

test('S-PLN-016 an answer that passed on top of one that broke the group is kept and tested again without a model', async () => {
  const s = fakeServer(files({}, { test: "! grep -q broken src/a.mjs" }), [{ title: 'N-001: a', body: ticket('a') }, { title: 'N-002: b', body: ticket('b', { blockedBy: [1] }) }]);
  const breaks = `new'; export const x = 'broken`;
  assert.deepEqual((await round(s, [1, 2], modelOf({ a: [breaks], b: ['new'] }))).written, []);
  assert.deepEqual((await round(s, [1, 2], modelOf({ a: ['new'], b: [] }))).written.sort(), [1, 2]);
});

test('the layout of an answer is made by the product\'s own command, that of Claude\'s stays', async () => {
  const s = fakeServer(files({}, { form: `for f in $CHANGED_FILES; do sed -i 's/  */ /g' "$f"; done` }), [{ title: 'N-001: a', body: ticket('a') }]);
  const done = await round(s, [1], { ...modelOf({ a: [`new';   export const y = '1`] }) });
  assert.deepEqual(done.written, [1]);
  assert.match(s.git('show', 'line/build:src/a.mjs'), /'new'; export/);
});

test('a query that lost a template mark in the product\'s own layout keeps the text of the coder', async () => {
  const s = fakeServer(files({}, { form: `for f in $CHANGED_FILES; do sed -i 's/ }}//; s/select  /select /' "$f"; done` }), ['{{ b }}', '1'].map((c, i) => ({ title: `N-00${i + 1}: ${names[i]}`, body: ticket(names[i]!, { create: [`src/${names[i]}.sql`, `ops/proof/home/${names[i]}.mjs`], goal: `The word of ${c} is new.` }) })));
  const net: Net = { key: 'k', wait: async () => {}, fetch: (async (_: string, init: RequestInit) => {
    const [n, c] = String(init.body).includes('The word of 1 is new.') ? ['b', '1'] : ['a', '{{ b }}'];
    return Response.json({ usage: { total_tokens: 100 }, steps: [{ type: 'model_output', content: [{ text: answered({ [`src/${n}.mjs`]: `export const word = 'new';\n`, [`src/${n}.sql`]: `select  ${c}\n` }) }] }] });
  }) as unknown as typeof fetch };
  assert.deepEqual((await round(s, [1, 2], net)).written.sort(), [1, 2]);
  assert.deepEqual([s.git('show', 'line/build:src/a.sql'), s.git('show', 'line/build:src/b.sql')].map((t) => t.trim()), ['select  {{ b }}', 'select 1']);
});

test('a later part of a divided issue whose work an earlier one did is finished without an answer', async () => {
  const part = (n: string, k: number, over: Partial<Ticket> = {}) => ticket(n, { goal: `The word of ${n} is new. This is part ${k} of 2.`, ...over });
  const second = { change: ['src/a.mjs'], create: ['ops/proof/home/b.mjs'], blockedBy: [1] };
  const list = [{ title: 'N-001: a', body: part('a', 1) }, { title: 'N-002: a', body: part('b', 2, second) }];
  const same = { '.assembly/proof/ops/proof/home/b.mjs': proof('a') };
  const net = (texts: string[]): Net => ({ key: 'k', wait: async () => {}, fetch: (async () => Response.json({ usage: { total_tokens: 100 }, steps: [{ type: 'model_output', content: [{ text: texts.shift() ?? assert.fail('asked once too often') }] }] })) as unknown as typeof fetch });
  // In the same round the coder says that there is nothing to change, and the check decides.
  const s = fakeServer({ ...files(), ...same }, list);
  assert.deepEqual((await round(s, [1, 2], net([answered({ 'src/a.mjs': `export const word = 'new';\n` }), '@@@ end\n']))).written, [1, 2]);
  // In a later round a script sees it, and nobody is asked.
  const later = fakeServer({ ...files(), ...same, 'src/a.mjs': `export const word = 'new';\n` }, [{ title: 'N-001: a', body: part('b', 2, { ...second, blockedBy: [] }) }]);
  assert.deepEqual((await round(later, [1], net([]))).written, [1]);
  // When the check fails, the next try hears which case is missing.
  const open = fakeServer({ ...files(), ...same }, [{ title: 'N-001: a', body: part('b', 2, { ...second, blockedBy: [] }) }]);
  assert.deepEqual((await round(open, [1], net(['@@@ end\n', answered({ 'src/a.mjs': `export const word = 'new';\n` })]))).written, [1]);
});

test('an issue whose check was corrected is a new question for the next round, also when it waits for the architect', async () => {
  const s = fakeServer(files({ coder: { model: 'claude-haiku-5-5', dollars: 10 } }), [{ title: 'N-001: a', body: ticket('a') }]);
  const paid: Net = { key: '', wait: async () => {}, fetch: (async () => assert.fail('a free model was asked')) as unknown as typeof fetch, claude: { model: 'claude-haiku-5-5', used: { requests: 0, input: 0, output: 0, dollars: 0 }, ready: async () => {}, ask: async () => ({ text: answered({ 'src/a.mjs': `export const word = 'wrong';\n` }), requests: 1, tokens: 10 }) } };
  await round(s, [1], paid);
  assert.equal(stateOf(s.issues[0]!.labels), 'for-architect');
  assert.match((await openRound(appOf(s), checkout(s), [1])).held[0]!.why, /for-architect/);
  const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: s.folder, input: proof('a', 'newer'), encoding: 'utf8' }).trim();
  const index = { cwd: s.folder, encoding: 'utf8' as const, env: { ...process.env, GIT_INDEX_FILE: join(mkdtempSync(join(tmpdir(), 'index-')), 'index') } };
  execFileSync('git', ['read-tree', 'main'], index);
  execFileSync('git', ['update-index', '--cacheinfo', `100644,${blob},.assembly/proof/ops/proof/home/a.mjs`], index);
  s.git('update-ref', 'refs/heads/main', s.git('commit-tree', execFileSync('git', ['write-tree'], index).trim(), '-p', 'main', '-m', 'the check is corrected'));
  const [start] = (await openRound(appOf(s), checkout(s), [1])).batch.starts;
  assert.deepEqual([start!.counters.level, start!.counters.tries, start!.counters.fixTries, start!.last, start!.failures], [1, 0, 3, undefined, []]);
});

test('a paid coder starts with fresh tries, once', async () => {
  const s = fakeServer(files({ coder: { model: 'claude-haiku-5-5', dollars: 10 } }), [{ title: 'N-001: a', body: ticket('a') }]);
  const a = 1;
  const asked: string[] = [];
  const paid: Net = { key: '', wait: async () => {}, fetch: (async () => assert.fail('a free model was asked')) as unknown as typeof fetch, claude: { model: 'claude-haiku-5-5', used: { requests: 0, input: 0, output: 0, dollars: 0 }, ready: async () => {}, ask: async (_, effort) => {
    asked.push(effort);
    if (asked.length === 2) return { text: '', requests: 1, tokens: 10 }; // it only thought
    return { text: answered({ 'src/a.mjs': `export const word = '${asked.length < 2 ? 'wrong' : 'new'}';\n` }), requests: 1, tokens: 10 };
  } } };
  const opened = (await openRound(appOf(s), checkout(s), [a])).batch;
  const { coder, level, tries } = opened.starts[0]!.counters;
  assert.deepEqual([coder, level, tries], ['claude-haiku-5-5', 1, 0]);
  assert.deepEqual((await round(s, [a], paid)).written, [a]);
  assert.deepEqual(asked, ['medium', 'medium', 'low']);
});

test('a test machine that GitHub took away does not end the round, a try without any result does', () => {
  // Machine 1 of 16 got a shutdown signal, and the whole round would have ended with the answers of the others (29 Dec 2026).
  const test = readFileSync('.github/workflows/round-try.yml', 'utf8').split('\n  test:\n')[1]!;
  assert.match(test, /continue-on-error: true/);
  const first = ['round-1-0-a', 'round-1-0-b-0', 'round-1-1-a'];
  assert.equal(machinesAnswered(['round-1-0-a'], 1), true);
  assert.equal(machinesAnswered([...first, 'round-1-1-b-1'], 2), true);
  assert.equal(machinesAnswered(first, 2), false);
});

test('every job of a round that runs the rules of the product has the tool for the rules of Python', () => {
  // The rules at the start of a round ran in a job without it, and the round ended red before a coder was asked (29 Dec 2026).
  for (const file of ['round.yml', 'round-try.yml']) {
    const jobs = readFileSync(join('.github/workflows', file), 'utf8').split(/\n(?= {2}[\w-]+:\n)/);
    const running = jobs.filter((job) => /index\.js round-(review|test|group)\b/.test(job));
    assert.ok(running.length > 0, file);
    for (const job of running) assert.match(job, /pip install -q ruff==[\d.]+[\s\S]*index\.js round-(review|test|group)/, `${file}: ${job.split('\n')[0]}`);
  }
});

/** A round up to the tests of every answer alone; the joint test comes next. */
async function answeredAlone(s: Server, wanted: number[], net: Net): Promise<Batch> {
  const { batch } = await openRound(appOf(s), checkout(s), wanted);
  const { batch: coded } = await codeAll(checkout(s, batch.base), await reviewAll(checkout(s, batch.base), travel(batch)), net, 0, false);
  return testAll(checkout(s, batch.base), travel(coded));
}
const four = names.map((n, i) => ({ title: `N-00${i + 1}: ${n}`, body: ticket(n) }));
const allNew = () => modelOf({ a: ['new'], b: ['new'], c: ['new'], d: ['new'] });
const nobody = () => modelOf({});

test('S-PLN-022 when the time of the joint test is over, what passed together is saved and the rest is tested in the next round without a model', async () => {
  const s = fakeServer(files(), four);
  const b = await answeredAlone(s, [1, 2, 3, 4], allNew());
  let minutes = 300;
  const saved: Batch[] = [];
  const done = testGroup(checkout(s, b.base), b, () => minutes, (x) => { saved.push(travel(x)); minutes = 5; }, 2);
  assert.deepEqual(done, saved[0], 'a job that ends in the middle leaves the same behind');
  assert.deepEqual((await closeRound(appOf(s), checkout(s), travel(done))).written, [1, 2]);
  assert.deepEqual(states(s), ['written', 'written', 'working', 'working']);
  assert.deepEqual(await Promise.all([3, 4].map(async (n) => readCounters(await s.gh.listComments(n), 'line[bot]').tries)), [0, 0], 'no try is counted');
  assert.deepEqual((await round(s, [1, 2, 3, 4], nobody())).written.sort(), [3, 4]);
});

test('S-PLN-022 without the result of the joint test nothing counts as finished', async () => {
  const s = fakeServer(files(), four.slice(0, 2));
  const b = await answeredAlone(s, [1, 2], allNew());
  assert.deepEqual((await closeRound(appOf(s), checkout(s), travel(b))).written, []);
  assert.deepEqual((await round(s, [1, 2], nobody())).written.sort(), [1, 2]);
});

test('S-PLN-023 checks that disturb each other blame no issue', async () => {
  // The command is red the first time it runs, without any change of the product.
  const mark = join(mkdtempSync(join(tmpdir(), 'mark-')), 'ran');
  const once = fakeServer(files({}, { test: `test -e ${mark} || { touch ${mark}; exit 1; }` }), four);
  assert.deepEqual((await round(once, [1, 2, 3, 4], allNew())).written.sort(), [1, 2, 3, 4]);
  // Red without any issue too: the answers are kept, and no try is counted.
  const s = fakeServer(files({}, { test: 'false' }), four.slice(0, 2));
  assert.deepEqual((await round(s, [1, 2], allNew())).written, []);
  assert.deepEqual(states(s), ['working', 'working']);
  assert.deepEqual(await Promise.all([1, 2].map(async (n) => readCounters(await s.gh.listComments(n), 'line[bot]').tries)), [0, 0]);
});

test('S-PLN-024 answers that an earlier version saved untested do not go live, and the next round tests them without a model', async () => {
  const s = fakeServer(files(), four);
  assert.deepEqual((await round(s, [1, 2], modelOf({ a: ['new'], b: ['new'] }))).written, [1, 2]);
  const folder = checkout(s, 'origin/line/build');
  gitIn(folder, '-c', 'user.name=x', '-c', 'user.email=x@example.org', 'filter-branch', '-f', '--msg-filter', 'grep -v Line-Together', 'origin/main..HEAD');
  gitIn(folder, 'push', '-q', '--force', 'origin', 'HEAD:refs/heads/line/build');
  const before = await land(appOf(s), checkout(s), world(s));
  assert.deepEqual([before.live, before.waits.map((x) => x.why)], [[], Array(2).fill('it was saved without a test together with the others, the round does that first')]);
  // With `first` only these are taken, so the run costs nothing.
  const { batch, held } = await openRound(appOf(s), checkout(s), [1, 2, 3, 4], 2);
  assert.deepEqual(batch.starts.map((x) => x.issue), [1, 2], JSON.stringify(held));
  assert.deepEqual((await round(s, [1, 2, 3, 4], modelOf({ c: ['new'], d: ['new'] }))).written.sort(), [1, 2, 3, 4]);
  assert.deepEqual((await land(appOf(s), checkout(s), world(s))).live.sort(), [1, 2, 3, 4]);
});

test('S-PLN-023 an issue alone in its pull request goes back only when it is red twice, and checks that do not end blame nobody', async () => {
  const s = fakeServer(files(), four.slice(0, 1));
  await round(s, [1], allNew());
  const w = world(s);
  let first = true;
  const shaky = async (ms: number) => {
    await w.wait(ms);
    if (first) {
      for (const p of s.pulls.filter((x) => x.open)) s.lineTests.set(s.sha(p.ref), 'failure');
      // Real checks take minutes. Within one second Git would give the second try the same commit, and so the same red check.
      await new Promise((next) => setTimeout(next, 1100));
    }
    first = false;
  };
  s.logs.push('red once');
  assert.deepEqual((await land(appOf(s), checkout(s), { ...w, wait: shaky })).live, [1]);
  const slow = fakeServer(files(), four.slice(0, 1));
  await round(slow, [1], allNew());
  const done = await land(appOf(slow), checkout(slow), { ...world(slow), wait: async () => {} });
  assert.deepEqual([done.live, done.back, states(slow)], [[], [], ['written']]);
  assert.match(done.waits[0]!.why, /did not end in 5 minutes/);
});

const tries = async (s: Server, numbers: number[]) => Promise.all(numbers.map(async (n) => readCounters(await s.gh.listComments(n), 'line[bot]').tries));
const titled = (s: Server, title: string) => s.issues.filter((i) => i.title === title);
const onMain = (s: Server, path: string) => s.git('update-ref', 'refs/heads/main', s.git('commit-tree', putOn(s, path), '-p', 'main', '-m', 'repaired'));
const putOn = (s: Server, path: string) => {
  const folder = checkout(s);
  execFileSync('bash', ['-c', `echo repaired > ${path}`], { cwd: folder });
  gitIn(folder, 'add', '-A');
  const tree = gitIn(folder, 'write-tree');
  gitIn(folder, '-c', 'user.name=x', '-c', 'user.email=x@example.org', 'push', '-q', 'origin', `${gitIn(folder, '-c', 'user.name=x', '-c', 'user.email=x@example.org', 'commit-tree', tree, '-m', 'x')}:refs/tmp/tree`);
  return tree;
};

test('S-LND-003 a browser test that is red on the main branch too blames no issue; the landing waits for its repair and goes on', async () => {
  // The joint test sees that it is red without any answer and goes on without it, so the landing is the one that waits.
  const s = fakeServer(files({}, { e2e: 'test -e src/repaired.txt' }), four);
  await round(s, [1, 2, 3, 4], allNew());
  const w = world(s);
  let rests = 0;
  const done = await land(appOf(s), checkout(s), { ...w, wait: async (ms) => {
    if (ms === 180_000 && ++rests === 2) onMain(s, 'src/repaired.txt');
    await w.wait(ms);
  } });
  assert.deepEqual([done.live.sort(), done.back], [[1, 2, 3, 4], []]);
  assert.equal(w.tested.length, 2, 'no halving: once red, once green after the repair');
  assert.equal(rests, 2, 'it goes on as soon as the main branch changed');
  assert.deepEqual(await tries(s, [1, 2, 3, 4]), [0, 0, 0, 0]);
  const [told] = titled(s, PAUSED);
  assert.match(told!.body, /accessibility/);
  assert.equal(told!.closed, true, 'closed by the line when something went live again');
});

test('S-LND-004 when nobody repairs the test the landing asks again a few times, ends, and everything stays written', async () => {
  const s = fakeServer(files({}, { e2e: 'false' }), four.slice(0, 2));
  await round(s, [1, 2], allNew());
  const w = world(s);
  const { live, back, waits } = await land(appOf(s), checkout(s), { ...w, wait: async (ms) => { if (ms === 180_000) await new Promise((next) => setTimeout(next, 60)); await w.wait(ms); } });
  assert.deepEqual([live, back, waits.map((x) => x.issue)], [[], [], [1, 2]]);
  assert.match(waits[0]!.why, /red on the main branch too/);
  assert.deepEqual([states(s).slice(0, 2), await tries(s, [1, 2])], [['written', 'written'], [0, 0]]);
  assert.equal(titled(s, PAUSED).length, 1);
  assert.notEqual(titled(s, PAUSED)[0]!.closed, true);
  // A second later, or Git would give the second landing the same commit, which has its result already.
  await new Promise((next) => setTimeout(next, 1100));
  // A job without time for it does not wait at all.
  const short = world(s);
  await land(appOf(s), checkout(s), { ...short, left: () => 136 });
  assert.equal(short.tested.length, 1);
  assert.equal(titled(s, PAUSED).length, 1, 'the same issue is used again');
});

test('S-LND-005 an issue that really broke a browser test goes back after one pull request alone, with one try counted', async () => {
  // Green in the joint test: what makes it red comes to these machines only later.
  const later = join(mkdtempSync(join(tmpdir(), 'later-')), 'here');
  const s = fakeServer(files({}, { e2e: `! test -e ${later} || ! grep -q "'new'" src/c.mjs` }), four);
  await round(s, [1, 2, 3, 4], allNew());
  writeFileSync(later, '');
  const w = world(s);
  const done = await land(appOf(s), checkout(s), w);
  assert.deepEqual([done.live.sort(), done.back], [[1, 2, 4], [3]]);
  assert.deepEqual(await tries(s, [1, 2, 3, 4]), [0, 0, 1, 0]);
  assert.equal(w.tested.filter((t) => t.startsWith(`${four[2]!.title}:`)).length, 1);
  assert.equal(titled(s, PAUSED).length, 0);
});

/** The product's own check on GitHub: red for what `is` names, by the text of the commit and by how often it ran there. */
function ownCheck(s: Server, w: World, is: (commit: string, ref: string, times: number) => boolean): World & { asked: string[] } {
  const times = new Map<string, number>();
  const asked: string[] = [];
  let id = 1000;
  return { ...w, asked, wait: async (ms) => {
    await w.wait(ms);
    for (const p of s.pulls.filter((x) => x.open)) {
      const at = s.sha(p.ref);
      if (times.has(at) && !s.repeat.delete(at)) { if (s.checks.has(at)) s.checks.set(at, last.get(at)!); continue; }
      times.set(at, (times.get(at) ?? 0) + 1);
      asked.push(p.ref.replace(/\d+-|\/[0-9a-f]{7}$/g, ''));
      s.checkIds.set(at, ++id);
      last.set(at, is(at, p.ref, times.get(at)!) ? 'failure' : 'success');
      s.checks.set(at, last.get(at)!);
    }
  } };
}
const last = new Map<string, string>();
const says = (s: Server, commit: string, n: string) => s.git('show', `${commit}:src/${n}.mjs`).includes("'new'");

test("S-LND-006 the product's own check is repeated and asked on the main branch before an issue is blamed", async () => {
  // Red once, without a reason.
  const once = fakeServer(files(), four.slice(0, 1));
  await round(once, [1], allNew());
  const first = await land(appOf(once), checkout(once), ownCheck(once, world(once), (_, __, n) => n === 1));
  assert.deepEqual([first.live, first.back, once.reruns.length], [[1], [], 1]);
  assert.match(titled(once, SHAKY)[0]!.body, /check/);
  // Really broken by b: the main branch is green.
  const s = fakeServer(files(), four.slice(0, 2));
  await round(s, [1, 2], allNew());
  const w = ownCheck(s, world(s), (at) => says(s, at, 'b'));
  const done = await land(appOf(s), checkout(s), w);
  assert.deepEqual([done.live, done.back, await tries(s, [1, 2])], [[1], [2], [0, 1]]);
  assert.ok(w.asked.includes('main-check'));
  assert.equal(s.pulls.filter((p) => p.open).length, 0);
  assert.equal(s.git('for-each-ref', 'refs/heads/main-check'), '');
  assert.equal(word(s, 'b'), 'old');
});

test("S-LND-007 the product's own check that is red on the main branch too blames nobody", async () => {
  const s = fakeServer(files(), four.slice(0, 2));
  await round(s, [1, 2], allNew());
  let repaired = false;
  const w = ownCheck(s, world(s), () => !repaired);
  const done = await land(appOf(s), checkout(s), { ...w, wait: async (ms) => { if (ms === 180_000 && !repaired) { repaired = true; onMain(s, 'src/repaired.txt'); } await w.wait(ms); } });
  assert.deepEqual([done.live.sort(), done.back, await tries(s, [1, 2])], [[1, 2], [], [0, 0]]);
  assert.match(titled(s, PAUSED)[0]!.body, /\[check\]/);
});

test('S-LND-008 an answer of GitHub that got lost after the merge does not end the landing', async () => {
  for (const merged of [true, false]) {
    const s = fakeServer(files(), four.slice(0, 1));
    await round(s, [1], allNew());
    let lost = false;
    const a = appOf(s);
    const call = (async (method: string, path: string, body?: unknown) => {
      if (method !== 'PUT' || !path.endsWith('/merge') || lost) return s.call(method, path, body);
      lost = true;
      if (merged) await s.call(method, path, body);
      throw new HttpError(502, 'bad gateway');
    }) as App['call'];
    assert.deepEqual((await land({ ...a, call }, checkout(s), world(s))).live, [1]);
    assert.equal(word(s, 'a'), 'new');
  }
});

/** Issue 1 makes a word that only issue 2 uses, and the product's own test refuses a word nobody uses. The third is on its own. */
const pair = (over: object = {}, broken = "! grep -q new src/a.mjs || grep -q new src/b.mjs") => fakeServer(files(over, { test: `(${broken}) || { echo 'src/a.mjs is used by nobody'; exit 1; }` }), [
  { title: 'N-001: a', body: ticket('a') }, { title: 'N-002: b', body: ticket('b', { blockedBy: [1], landsWith: [1] }) }, { title: 'N-003: c', body: ticket('c') }]);

test('S-PLN-026 two issues that only pass together are tested as one and go live as one', async () => {
  const s = pair({ group: 1 }); // also where a group holds one issue
  // The second one needs two rounds. Until then the first one is kept: nobody is blamed, and the third goes on.
  const first = await round(s, [1, 2, 3], modelOf({ a: ['new'], b: ['wrong', 'wrong', 'wrong', 'wrong', 'wrong', 'wrong'], c: ['new'] }));
  assert.deepEqual([first.written, stateOf(s.issues[0]!.labels)], [[3], 'working']);
  assert.ok((await s.gh.listComments(1)).some((c) => /goes live as one with #2/.test(c.body)));
  assert.equal(readCounters(await s.gh.listComments(1), 'line[bot]').fixTries, 0);
  assert.deepEqual((await land(appOf(s), checkout(s), world(s))).live, [3]);
  s.issues[1]!.labels = ['line:inbox'];
  s.issues[1]!.body = s.issues[1]!.body.replace('it is new', 'it is really new'); // the architect corrected it, so it gets new tries
  const second = await round(s, [1, 2, 3], modelOf({ b: ['new'] })); // the first one is not asked again
  assert.deepEqual(second.written, [1, 2]);
  const w = world(s);
  assert.deepEqual([(await land(appOf(s), checkout(s), w)).live, w.tested.length], [[1, 2], 1]);
});

test('S-PLN-027 of a red group the issues that go live as one are found together, and both are written again', async () => {
  const s = pair({}, "! grep -q new src/b.mjs");
  const done = await round(s, [1, 2, 3], modelOf({ a: ['new'], b: ['new'], c: ['new'] }));
  assert.deepEqual([done.written, done.left.sort()], [[3], [1, 2]]);
  for (const n of [1, 2]) {
    const comments = await s.gh.listComments(n);
    assert.equal(readCounters(comments, 'line[bot]').fixTries, 1);
    assert.ok(comments.some((c) => /#1 with #2, which go live as one/.test(c.body)));
  }
});

test('S-PLN-028 when one of two that go live as one leaves the branch, the other is tested again without a model', async () => {
  const s = pair();
  await round(s, [1, 2, 3], modelOf({ a: ['new'], b: ['new'], c: ['new'] }));
  assert.deepEqual(states(s), ['written', 'written', 'written']);
  // A person takes the second one back while it waits.
  const folder = checkout(s);
  gitIn(folder, 'fetch', '-q', 'origin');
  const { keep, writtenOn } = await import('../src/round/branch.js');
  keep(folder, (w) => w.issue !== 2);
  await s.gh.setLabels(2, ['line:working']);
  const waits = await land(appOf(s), checkout(s), world(s));
  assert.deepEqual([waits.live, waits.waits.map((w) => w.why)], [[3], ['needs #2']]);
  const { batch } = await openRound(appOf(s), checkout(s), [1, 2, 3]);
  assert.deepEqual(batch.starts.map((x) => [x.issue, x.with]), [[1, [2]], [2, [1]]]);
  assert.deepEqual(writtenOn(checkout(s)), []);
  assert.deepEqual((await round(s, [1, 2, 3], modelOf({ b: ['new'] }))).written, [1, 2]);
});

test('S-PLN-029 when the last step refuses one of two that go live as one, the other is kept and not saved as written', async () => {
  const s = pair({ releaseFiles: ['src/b.mjs'] }); // a setting: no cheap model may change it
  const done = await round(s, [1, 2, 3], modelOf({ a: ['new'], b: ['new'], c: ['new'] }));
  assert.deepEqual([done.written, states(s)], [[3], ['working', 'for-architect', 'written']]);
  const { batch } = await openRound(appOf(s), checkout(s), [1, 2, 3]);
  assert.match(batch.starts[0]!.last!.failed, /refused, so it has to pass once more/);
  assert.deepEqual((await land(appOf(s), checkout(s), world(s))).live, [3]);
});

test('S-PLN-031 the joint test runs the browser tests, so an issue that breaks one never gets to the landing', async () => {
  const s = fakeServer(files({}, { e2e: '! grep -q new src/c.mjs' }), four);
  const done = await round(s, [1, 2, 3, 4], allNew());
  assert.deepEqual([done.written, done.left], [[1, 2, 4], [3]]);
  assert.ok((await s.gh.listComments(3)).some((c) => /\[accessibility\]/.test(c.body)));
  const w = world(s);
  assert.deepEqual([(await land(appOf(s), checkout(s), w)).live, w.tested.length], [[1, 2, 4], 1]);
});

test('S-PLN-032 browser tests that are red without any answer blame nobody, and the other tests still decide', async () => {
  const s = fakeServer(files({}, { e2e: 'false', test: '! grep -q new src/c.mjs' }), four);
  const done = await round(s, [1, 2, 3, 4], allNew());
  assert.deepEqual([done.written, done.left], [[1, 2, 4], [3]]);
});

test('S-LND-011 a red group halves the size and a green one doubles it, and its fault is looked for only in the group itself', () => {
  /** Lands these issues one after the other; gives every group that was asked. */
  const run = (size: Size, wrong: number[], count = 16) => {
    let left = Array.from({ length: count }, (_, i) => ({ issue: i + 1 }));
    const groups: string[] = [];
    while (left.length) {
      const group = size.choose(left.map((x) => [x]), () => []).flat().map((x) => x.issue);
      const red = group.some((n) => wrong.includes(n));
      groups.push(`${group.length}${red ? '!' : ''}`);
      if (red && group.length > 1) size.red(group);
      else if (red) size.found();
      else size.green(group);
      if (!red || group.length === 1) left = left.filter((x) => !group.includes(x.issue));
    }
    return groups.join(' ');
  };
  assert.equal(run(new Size(20, 20), []), '16');
  assert.equal(run(new Size(20, 20), [16]), '16! 8 4 2 1 1!');
  assert.equal(run(new Size(20, 20), [1]), '16! 8! 4! 2! 1! 8 7');
  assert.equal(run(new Size(20, 20), [1, 9]), '16! 8! 4! 2! 1! 8! 4 2 1 1! 4 3');
  assert.equal(run(new Size(1, Infinity), [], 10), '1 2 4 3');
  // A knot is never cut, and a search ends when something new stands before it.
  const size = new Size(20, 20);
  size.red([1, 2, 3, 4]);
  assert.deepEqual(size.choose([[{ issue: 1 }, { issue: 2 }, { issue: 3 }], [{ issue: 4 }], [{ issue: 5 }]], () => []).flat().map((x) => x.issue), [1, 2, 3]);
  assert.equal(size.next, 2);
  assert.deepEqual(size.choose([[{ issue: 9 }], [{ issue: 4 }]], (n) => (n === 4 ? [9] : [])).flat().map((x) => x.issue), [9, 4]);
  assert.equal(size.looking, false);
});

test('S-PLN-030 an issue text without partners stays word for word, and one with partners is read back', () => {
  assert.doesNotMatch(ticket('a'), /Lands with/);
  const { ticket: t, faults } = readTicket(ticket('b', { landsWith: [1] }));
  assert.deepEqual([t.landsWith, faults], [[1], []]);
  assert.match(readTicket(ticket('b', { landsWith: [1] }).replace(/(## Lands with\n- )#1/, '$1one')).faults.join(), /F-12 bad issue to go live with/);
});
