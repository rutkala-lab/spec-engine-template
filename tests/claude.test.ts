import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { answered } from './answer.js';
import { claude, mostFor, signOf } from '../src/claude.js';
import { code } from '../src/coder.js';
import { ModelError, QuotaError, type Net } from '../src/model.js';
import { askedIn, isOpen, mayPay, moneyText, neverPaid, ofOldRound, setAside, settle, spentBefore, standsThere, writeSpent } from '../src/round/spent.js';
import { emptyCounters, renderCounters } from '../src/state.js';
import type { Ticket } from '../src/ticket/format.js';

const sign = signOf('fdrl_1 org svac_1 wrkspc_1')!;
const github = { url: 'https://github.example/token?v=1', token: 'run' };

/** GitHub and Claude in one: every proof is good once, and `answers` are the replies to the questions. */
function world(answers: { status?: number; body?: object; parts?: string }[]) {
  let proofs = 0;
  const seen: string[] = [];
  const asked: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    if (url.startsWith('https://github.example')) return Response.json({ value: `proof-${++proofs}` });
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    asked.push({ url, headers: init.headers as Record<string, string>, body });
    if (url.endsWith('/v1/oauth/token')) {
      if (seen.includes(String(body['assertion']))) return new Response('jti_reused', { status: 401 });
      seen.push(String(body['assertion']));
      return Response.json({ access_token: `access-${seen.length}`, expires_in: 600 });
    }
    const a = answers.shift();
    if (!a) throw new Error('asked once too often');
    return a.parts ? new Response(a.parts) : Response.json(a.body ?? {}, { status: a.status ?? 200 });
  }) as unknown as typeof fetch;
  return { fetchFn, asked, seen };
}
const said = (text: string, input = 1000, output = 500, stop = 'end_turn') => ({ parts: [
  { type: 'message_start', message: { usage: { input_tokens: input, output_tokens: 1 } } },
  { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'x' } },
  ...(text.match(/[^]{1,7}/g) ?? []).map((t) => ({ type: 'content_block_delta', delta: { type: 'text_delta', text: t } })),
  { type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: output } }, { type: 'message_stop' },
].map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('') });

test('a run signs in once for several questions, again when the access ends, and never with the same proof', async () => {
  const w = world([said('a'), said('b'), said('c'), { status: 401 }, said('d')]);
  let now = 0;
  const c = claude('claude-haiku-5-5', sign, github, 1, w.fetchFn, async () => {}, () => now);
  assert.deepEqual((await Promise.all([c.ask('1', 'medium'), c.ask('2', 'medium')])).map((r) => r.text).sort(), ['a', 'b']);
  assert.equal(w.seen.length, 1);
  now = 500_000;
  assert.equal((await c.ask('3', 'high')).text, 'c');
  assert.equal((await c.ask('4', 'high')).text, 'd'); // refused once, so it signs in again
  assert.deepEqual(w.seen, ['proof-1', 'proof-2', 'proof-3']);
  assert.deepEqual(w.asked[0]!.body, { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: 'proof-1', federation_rule_id: 'fdrl_1', organization_id: 'org', service_account_id: 'svac_1', workspace_id: 'wrkspc_1' });
  assert.equal(w.asked[1]!.headers['authorization'], 'Bearer access-1');
  assert.deepEqual([c.used.requests, c.used.input, c.used.output, c.used.dollars.toFixed(5)], [4, 4000, 2000, '0.00140']);
});

test('a job stops at its limit of dollars, a busy Claude is asked again, and a model without a price is refused', async () => {
  const w = world([{ status: 529 }, said('a', 1000, 4_000_000)]);
  const c = claude('claude-haiku-5-5', sign, github, 1, w.fetchFn, async () => {});
  await c.ask('1', 'medium');
  await assert.rejects(c.ask('2', 'medium'), QuotaError);
  assert.throws(() => claude('claude-unknown', sign, github, 1), /no price/);
  assert.equal(signOf('   '), undefined);
  assert.equal(signOf('a b c'), undefined);
});

test('the paid coder makes every try, and no free model is asked when it cannot', async () => {
  const ticket = { goal: 'g', module: 'm', feature: 'f', requirements: [], change: ['a.py'], create: [], startedBy: [], remove: [], divide: [], read: [], uses: [], scenarios: [], severity: 'none', blockedBy: [] } as Ticket;
  const work = { ticket, context: '', given: [], files: new Map([['a.py', 'x = 1\n']]) };
  const w = world([said(answered({ 'a.py': 'x = 2\n' })), { status: 400, body: { error: { message: 'Your credit balance is too low' } } }]);
  const net: Net = { key: '', wait: async () => {}, claude: claude('claude-haiku-5-5', sign, github, 1, w.fetchFn, async () => {}), fetch: (async () => assert.fail('a free model was asked')) as unknown as typeof fetch };
  assert.deepEqual([...(await code(work, 0, net)).files!], [['a.py', 'x = 2\n']]);
  await assert.rejects(code(work, 1, net), QuotaError);
});

test('a coder that only thinks is asked once more to think little, and then the architect gets its thoughts', async () => {
  const ticket = { goal: 'g', module: 'm', feature: 'f', requirements: [], change: ['a.py'], create: [], startedBy: [], remove: [], divide: [], read: [], uses: [], scenarios: [], severity: 'none', blockedBy: [] } as Ticket;
  const work = { ticket, context: '', given: [], files: new Map([['a.py', 'x = 1\n']]) };
  const empty = said('', 1000, 64_000, 'max_tokens');
  const w = world([empty, said(answered({ 'a.py': 'x = 2\n' })), empty, empty]);
  const net: Net = { key: '', wait: async () => {}, claude: claude('claude-haiku-5-5', sign, github, 1, w.fetchFn, async () => {}), fetch: (async () => assert.fail('a free model was asked')) as unknown as typeof fetch };
  const first = await code(work, 0, net);
  assert.deepEqual([first.long, first.files?.get('a.py'), first.requests], [true, 'x = 2\n', 2]);
  assert.match((await code(work, 1, net, 1, true)).cannotDo ?? '', /wrote nothing.*ended with: x$/);
  const efforts = w.asked.flatMap((x) => (x.body['output_config'] ? [(x.body['output_config'] as { effort: string }).effort] : []));
  assert.deepEqual(efforts, ['medium', 'low', 'low', 'low']);
});

test('an answer that is cut off in the middle is asked again at once, and a fault is repaired with medium effort', async () => {
  const ticket = { goal: 'g', module: 'm', feature: 'f', requirements: [], change: ['a.py'], create: [], startedBy: [], remove: [], divide: [], read: [], uses: [], scenarios: [], severity: 'none', blockedBy: [] } as Ticket;
  const work = { ticket, context: '', given: [], files: new Map([['a.py', 'x = 1\n']]) };
  const w = world([said('@@@ a.py\nx = ', 1000, 64_000, 'max_tokens'), said(answered({ 'a.py': 'x = 2\n' })), said(answered({ 'a.py': 'x = 3\n' }))]);
  const net: Net = { key: '', wait: async () => {}, claude: claude('claude-haiku-5-5', sign, github, 1, w.fetchFn, async () => {}), fetch: (async () => assert.fail('a free model was asked')) as unknown as typeof fetch };
  const first = await code(work, 0, net);
  assert.deepEqual([first.long, first.files?.get('a.py'), first.requests], [true, 'x = 2\n', 2]);
  assert.equal((await code(work, 1, net)).files?.get('a.py'), 'x = 3\n');
  const efforts = w.asked.flatMap((x) => (x.body['output_config'] ? [(x.body['output_config'] as { effort: string }).effort] : []));
  assert.deepEqual(efforts, ['medium', 'low', 'medium']);
});

test('a refused sign-in stops the job before any issue, and its answer is not repeated', async () => {
  const c = claude('claude-haiku-5-5', sign, github, 1, (async (url: string) => (url.startsWith(github.url) ? Response.json({ value: 'proof' }) : new Response('proof', { status: 401 }))) as unknown as typeof fetch);
  await assert.rejects(c.ready(), (e: Error) => /HTTP 401/.test(e.message) && !(e instanceof QuotaError) && !/proof/.test(e.message));
});

const HAIKU = 'claude-haiku-5-5';
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('all workers at once never pass the limit, and each waits for what the others give back', async () => {
  // 40 questions that could cost 0.0323 each and really cost 0.0025: together they fit, their highest cost does not.
  const most = mostFor(HAIKU, 'x');
  const limit = 0.12;
  let [out, highest, paid] = [0, 0, 0];
  const w = world(Array.from({ length: 40 }, () => said('a', 5000, 4000)));
  const slow = (async (url: string, init: RequestInit) => {
    if (!url.endsWith('/v1/messages')) return w.fetchFn(url, init);
    highest = Math.max(highest, ++out * most + paid);
    await new Promise((r) => setTimeout(r, 1));
    const res = await w.fetchFn(url, init);
    out--;
    paid += 0.0025;
    return res;
  }) as unknown as typeof fetch;
  const seen: number[] = [];
  const c = claude(HAIKU, sign, github, limit, slow, async () => {}, undefined, (d) => seen.push(d));
  const work = Array.from({ length: 40 }, (_, i) => String(i));
  const ends: string[] = [];
  await Promise.all(Array.from({ length: 12 }, async () => {
    for (let q = work.shift(); q; q = work.shift()) await c.ask('x', 'medium').then(() => ends.push('answer'), (e: unknown) => ends.push(e instanceof QuotaError ? 'limit' : String(e)));
  }));
  assert.ok(highest <= limit, `${highest}`);
  assert.ok(Math.max(...seen) <= limit + 1e-9 && c.used.dollars <= limit);
  assert.ok(limit - c.used.dollars < most, 'it goes on until the next question no longer fits');
  assert.deepEqual(new Set(ends), new Set(['answer', 'limit']));
  near(c.used.dollars, ends.filter((e) => e === 'answer').length * 0.0025);
});

test('an answer that breaks off counts with the most it can have cost, one that was refused at the door with nothing', async () => {
  const cut = said('a');
  const w = world([
    { parts: cut.parts.slice(0, cut.parts.indexOf('event: message_delta')) }, // the line ends without a fault
    { parts: 'event: error\ndata: {"type":"error","error":{"message":"overloaded"}}\n\n' },
    { status: 400 }, { status: 529 }, { status: 503 }, { status: 500 }, said('b'),
  ]);
  const kept: number[] = [];
  const c = claude(HAIKU, sign, github, 1, w.fetchFn, async () => {}, undefined, (d) => kept.push(d));
  await assert.rejects(c.ask('1', 'medium'), (e: Error) => e instanceof ModelError && /its end is missing/.test(e.message));
  const first = (1000 * 0.1 + 64_000 * 0.5) / 1e6; // its question was counted by Claude, its answer was not
  near(c.used.dollars, first);
  await assert.rejects(c.ask('1', 'medium'), /broke off: overloaded/);
  near(c.used.dollars, first + mostFor(HAIKU, '1'));
  await assert.rejects(c.ask('1', 'medium'), /HTTP 400/);
  near(c.used.dollars, first + mostFor(HAIKU, '1'));
  assert.equal((await c.ask('1', 'medium')).text, 'b'); // busy twice, then a fault of the server whose cost nobody knows
  near(c.used.dollars, first + 2 * mostFor(HAIKU, '1') + 0.00035);
  near(kept.at(-1)!, c.used.dollars);
  const lost = claude(HAIKU, sign, github, 1, (async (url: string, init: RequestInit) => (url.endsWith('/v1/messages') ? Promise.reject(new Error('timed out')) : w.fetchFn(url, init))) as unknown as typeof fetch);
  await assert.rejects(lost.ask('1', 'medium'), /no answer: timed out/);
  near(lost.used.dollars, mostFor(HAIKU, '1'));
});

test('the highest cost of a question counts every byte as a token, with the higher price of a long one', () => {
  near(mostFor(HAIKU, 'x'.repeat(9000)), (10_000 * 0.1 + 64_000 * 0.5) / 1e6);
  near(mostFor(HAIKU, 'x'.repeat(300_000)), (301_000 * 0.5 + 64_000 * 2.5) / 1e6);
  near(mostFor(HAIKU, '\u017c'.repeat(100)), (1200 * 0.1 + 64_000 * 0.5) / 1e6);
});

test('a question that does not fit into what is left is not asked, and what is set aside is told before it goes out', async () => {
  const w = world([]);
  await assert.rejects(claude(HAIKU, sign, github, 0.03, w.fetchFn).ask('1', 'medium'), QuotaError);
  assert.equal(w.asked.length, 0);
  let kept = 0;
  const c = claude(HAIKU, sign, github, 1, (async (url: string, init: RequestInit) => {
    if (!url.endsWith('/v1/messages')) return w.fetchFn(url, init);
    near(kept, mostFor(HAIKU, '1')); // a job that is stopped now leaves this number behind
    throw new Error('stopped');
  }) as unknown as typeof fetch, async () => {}, undefined, (d) => { kept = d; });
  await assert.rejects(c.ask('1', 'medium'), /stopped/);
});

/** A job that asks, as GitHub shows it: `paid` undefined means that its machine was lost, `may` undefined that it never asked. */
const write = (round: number, mark: number, may?: string, paid?: string, attempt = 1, started = `${round}${mark}${attempt}`) => ({
  name: `Round ${round} / Try ${mark} / Write`, run_attempt: attempt, started_at: started,
  steps: [
    { name: `May pay at most ${may ?? ''} dollars`, status: 'completed', conclusion: may ? 'success' : 'skipped' },
    { name: 'Ask the coder', status: paid ? 'completed' : 'in_progress', conclusion: paid ? 'cancelled' : null },
    { name: `Paid ${paid ?? ''} dollars`, status: paid ? 'completed' : 'pending', conclusion: paid ? 'success' : null },
  ],
});

/** A product whose rounds are on the list, and GitHub's answers about its runs. */
function product() {
  const at = mkdtempSync(join(tmpdir(), 'spent-'));
  execFileSync('git', ['init', '-q', '--bare', join(at, 'server')]);
  execFileSync('git', ['clone', '-q', join(at, 'server'), join(at, 'a')], { stdio: 'ignore' });
  const runs: Record<number, object[]> = {};
  const actions = (async (_: string, path: string) => {
    const [, id] = /runs\/(\d+)\/jobs\?filter=all/.exec(path)!;
    if (!runs[Number(id)]) throw Object.assign(new Error('gone'), { status: 404 });
    return { jobs: runs[Number(id)] };
  }) as unknown as Parameters<typeof settle>[0];
  return { at, repo: join(at, 'a'), runs, actions };
}

test('every start of a job counts, a lost one with all it was allowed, and one that GitHub shows twice only once', async () => {
  assert.deepEqual([moneyText(0.80001), moneyText(15), moneyText(0.1 + 0.2)], ['0.8001', '15.0000', '0.3000']);
  const { runs, actions, at } = product();
  runs[1] = [
    write(3, 1, '15.0000', '0.2500'), write(3, 1, '15.0000', '0.2500', 2, '311'), // carried over into the second start of the run
    write(3, 2, '14.7500', '0.5000'), write(3, 2, '14.2500', '1.0000', 2),
    write(4, 1, '13.2500'), write(5, 1), { name: 'Round 3 / Save' },
  ];
  assert.deepEqual([...(await askedIn(actions, 1))], [[3, 1.75], [4, 13.25], [5, 0]]);
  mkdirSync(join(at, 'in', 'round-03-2-a'), { recursive: true }); // a round of a version before
  writeFileSync(join(at, 'in', 'round-03-2-a', 'spent.json'), JSON.stringify({ dollars: 0.5 }));
  assert.equal(ofOldRound(join(at, 'in')), 0.5);
});

test('nothing is asked before GitHub shows what the job may pay', async () => {
  const { runs, actions } = product();
  let waited = 0;
  const shown = { ...write(1, 1, '15.0000'), steps: [{ name: 'May pay at most 15.0000 dollars', status: 'in_progress', conclusion: null }] };
  runs[1] = [];
  await standsThere(actions, 1, 1, '15.0000', async () => { if (++waited === 2) runs[1] = [shown]; });
  assert.equal(waited, 2);
  await assert.rejects(standsThere(actions, 1, 2, '15.0000', async () => {}), /nothing is asked/);
  await assert.rejects(standsThere(actions, 1, 1, '14.0000', async () => {}), /nothing is asked/);
});

test('what a round cost stays in the repository, and takes the place of what was set aside', () => {
  const { repo } = product();
  assert.equal(spentBefore(repo), 0);
  assert.equal(setAside(repo, '7/01', 15), 15);
  assert.equal(isOpen(repo, '7/01'), true);
  assert.equal(writeSpent(repo, '7/01', 0.5), 0.5);
  assert.equal(isOpen(repo, '7/01'), false);
  writeSpent(repo, '7/01', 0.75);
  assert.equal(writeSpent(repo, '7/01', 0.1), 0.75, 'what was counted once never becomes less');
  assert.equal(setAside(repo, '7/02', 15), 15, 'the rest of the limit, not all of it again');
  assert.equal(writeSpent(repo, '7/02', 1), 1.75);
});

test('restarts after cancelled and lost jobs share one limit', async () => {
  const { repo, runs, actions } = product();
  const limit = 15;
  // Cancelled in try 2: the job still said what it used.
  setAside(repo, '1/01', limit);
  runs[1] = [write(1, 1, '15.0000', '2.0000'), write(1, 2, '13.0000', '3.0000')];
  assert.match((await settle(actions, repo))[0]!, /Round 1 of run 1 .*\$5\.00/);
  assert.equal(spentBefore(repo), 5);
  assert.deepEqual(await settle(actions, repo), []);
  // Stopped before it asked: nothing.
  setAside(repo, '2/01', limit);
  assert.equal(spentBefore(repo, '2/01'), 5, 'a round does not count against itself');
  runs[2] = [write(1, 1)];
  await settle(actions, repo);
  assert.equal(spentBefore(repo), 5);
  // The machine of round 2 was lost: all this job was allowed counts, and nothing is left for any later run.
  setAside(repo, '3/02', limit);
  runs[3] = [write(1, 1, '10.0000', '1.0000'), write(2, 1, '10.0000')];
  await settle(actions, repo);
  assert.equal(spentBefore(repo), limit);
  assert.equal(setAside(repo, '4/01', limit), limit);
});

test('a job may pay what all other rounds and its own earlier jobs left, and an old run that is started again asks nothing', async () => {
  const { repo, runs, actions } = product();
  setAside(repo, '1/01', 15);
  runs[1] = [];
  assert.equal(await mayPay(actions, repo, 1, '01', 15), 15);
  runs[1] = [write(1, 1, '15.0000', '5.0000')];
  assert.equal(await mayPay(actions, repo, 1, '01', 15), 10);
  assert.equal(await mayPay(actions, repo, 1, '01', 3), 0, 'the owner lowered the limit');
  await settle(actions, repo); // a second run begins
  setAside(repo, '2/01', 15);
  runs[2] = [];
  assert.equal(await mayPay(actions, repo, 2, '01', 15), 10);
  await assert.rejects(mayPay(actions, repo, 1, '01', 15), /start a new run/);
});

test('a round that was started again, crashed and was deleted does not lose what its first start paid', async () => {
  const { repo, runs, actions } = product();
  setAside(repo, '1/01', 2);
  writeSpent(repo, '1/01', 0.5); // it came to its end
  setAside(repo, '1/01', 2); // the whole run is started again
  await settle(actions, repo); // GitHub no longer knows it
  assert.equal(spentBefore(repo), 2);
  // GitHub still knows it, but shows less than was counted.
  setAside(repo, '2/01', 5);
  writeSpent(repo, '2/01', 1);
  setAside(repo, '2/01', 5);
  runs[2] = [write(1, 1, '3.0000', '0.2000')];
  await settle(actions, repo);
  assert.equal(spentBefore(repo), 3);
});

test('a list that is gone stops the line once anything was paid, and means nothing at a real first start', async () => {
  const { repo, runs, actions } = product();
  const comments: { body: string; user: { login: string }; html_url: string }[] = [];
  const call = (async (_: string, path: string) => (path.endsWith('page=1') ? comments : [])) as unknown as Parameters<typeof settle>[0];
  const github = (async (method: string, path: string) => {
    if (path === '/actions/runs/5') return { workflow_id: 3 };
    if (path.startsWith('/actions/workflows/3/runs')) return { workflow_runs: Object.keys(runs).map((id) => ({ id: Number(id) })) };
    return actions(method, path);
  }) as unknown as typeof actions;
  const check = () => neverPaid(call, github, repo, 'line[bot]', 5);
  runs[5] = [write(1, 1)];
  runs[4] = [write(1, 1, '15.0000', '0.0000')]; // it signed in and asked nothing
  const free = renderCounters({ ...emptyCounters(), requests: 3 });
  comments.push({ body: free, user: { login: 'line[bot]' }, html_url: 'https://x/1' }, { body: renderCounters({ ...emptyCounters(), coder: HAIKU }), user: { login: 'somebody' }, html_url: 'https://x/2' });
  await check(); // a first start, also after a time with the free models
  runs[4] = [write(1, 1, '15.0000', '0.2000')];
  await assert.rejects(check(), /is gone, but run 4 counts with \$0\.20.*runbook/);
  runs[4] = [];
  comments.push({ body: renderCounters({ ...emptyCounters(), coder: HAIKU }), user: { login: 'line[bot]' }, html_url: 'https://x/3' });
  await assert.rejects(check(), /is gone, but an issue was worked on by it: https:\/\/x\/3/);
  setAside(repo, '5/01', 15);
  await check(); // the list is there
});

test('a run that GitHub has forgotten counts with all that was set aside, and a silent GitHub starts nothing', async () => {
  const { repo, actions } = product();
  setAside(repo, '9/01', 15);
  assert.match((await settle(actions, repo))[0]!, /can no longer be seen.*\$15\.00/);
  assert.equal(spentBefore(repo), 15);
  const silent = product();
  setAside(silent.repo, '9/01', 15);
  await assert.rejects(settle((async () => { throw Object.assign(new Error('bad gateway'), { status: 502 }); }) as unknown as typeof actions, silent.repo), /bad gateway/);
  assert.equal(isOpen(silent.repo, '9/01'), true);
});

test('the job that asks names a step after what it may pay before the first question, and one after what it paid also after a stop', () => {
  const steps = readFileSync('.github/workflows/round-try.yml', 'utf8').split('\n  test:\n')[0]!.split(/\n {6}- /);
  const at = (what: RegExp) => steps.findIndex((s) => what.test(s));
  const [hold, held, ask, cost, paid] = [at(/index\.js round-hold/), at(/^name: May pay at most \$\{\{ steps\.hold\.outputs\.dollars \}\} dollars\n[^]*index\.js round-held/), at(/index\.js round-code/), at(/out\/paid\/dollars\.txt/), at(/^name: Paid \$\{\{ steps\.paid\.outputs\.dollars \}\} dollars\n/)];
  assert.ok(0 < hold && hold < held && held < ask && ask < cost && cost < paid, [hold, held, ask, cost, paid].join(' '));
  for (const s of [steps[cost]!, steps[paid]!]) assert.match(s, /if: always\(\) &&/);
  assert.ok(!steps.slice(hold, ask).join('').includes('continue-on-error'));
});

test('a finished answer without its last line is whole, one that was cut is not', async () => {
  const text = '@@@ a.py\nx = 2';
  const w = world([said(text), said(text, 10, 10, 'max_tokens')]);
  const c = claude('claude-haiku-5-5', sign, github, 1, w.fetchFn, async () => {});
  assert.equal((await c.ask('1', 'medium')).text, `${text}\n@@@ end\n`);
  assert.equal((await c.ask('2', 'medium')).text, text);
});
