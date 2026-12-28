import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { answered } from './answer.js';
import { claude, signOf } from '../src/claude.js';
import { code } from '../src/coder.js';
import { QuotaError, type Net } from '../src/model.js';
import { ofRound, spentBefore, sum, writeSpent } from '../src/round/spent.js';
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

test('what a round cost stays in the repository and counts once', () => {
  const at = mkdtempSync(join(tmpdir(), 'spent-'));
  execFileSync('git', ['init', '-q', '--bare', join(at, 'server')]);
  execFileSync('git', ['clone', '-q', join(at, 'server'), join(at, 'a')], { stdio: 'ignore' });
  assert.equal(spentBefore(join(at, 'a')), 0);
  writeSpent(join(at, 'a'), '7/01', 0.5);
  writeSpent(join(at, 'a'), '7/01', 0.75);
  assert.equal(writeSpent(join(at, 'a'), '7/02', 1), 1.75);
  for (const [name, dollars] of [['round-03-1-a', 0.25], ['round-03-2-a', 0.5]] as const) {
    mkdirSync(join(at, 'in', name), { recursive: true });
    writeFileSync(join(at, 'in', name, 'spent.json'), JSON.stringify({ dollars }));
  }
  const { round, tries } = ofRound(join(at, 'in'));
  assert.deepEqual([round, sum(tries.values())], ['03', 0.75]);
});

test('a finished answer without its last line is whole, one that was cut is not', async () => {
  const text = '@@@ a.py\nx = 2';
  const w = world([said(text), said(text, 10, 10, 'max_tokens')]);
  const c = claude('claude-haiku-5-5', sign, github, 1, w.fetchFn, async () => {});
  assert.equal((await c.ask('1', 'medium')).text, `${text}\n@@@ end\n`);
  assert.equal((await c.ask('2', 'medium')).text, text);
});
