import assert from 'node:assert/strict';
import test from 'node:test';
import { TESTS } from '../src/check.js';
import { HttpError, type Call } from '../src/github.js';
import { checkLive, deploys, deployState, pageFaults } from '../src/live/check.js';
import { undo, UndoConflict } from '../src/live/undo.js';
import { afterDecline, gate, ownersWord, type GateFacts } from '../src/merge/gate.js';
import { nextStep, type Update } from '../src/merge/updates.js';
import { pickNext } from '../src/scheduler.js';
import { emptyCounters } from '../src/state.js';

const passed = (): Map<string, string> => new Map(TESTS.map((t) => [t, 'success']));
const facts = (over: Partial<GateFacts> = {}): GateFacts => ({ tests: passed(), checks: { wanted: ['check'], found: new Map([['check', 'success']]) }, behind: 0, reasons: [], stopped: false, ...over });

test('S-MRG-102-1 every test passed: it merges', () => assert.deepEqual(gate(facts()), { do: 'merge' }));

test('S-MRG-102-2 a missing or skipped test: nothing merges', () => {
  for (const name of TESTS) {
    const missing = passed();
    missing.delete(name);
    assert.equal(gate(facts({ tests: missing })).do, 'wait', name);
    assert.equal(gate(facts({ tests: passed().set(name, 'skipped') })).do, 'wait', name);
    assert.equal(gate(facts({ tests: passed().set(name, 'failure') })).do, 'back to the coder', name);
  }
  for (const found of [new Map(), new Map([['check', null]]), new Map([['check', 'neutral']])]) assert.equal(gate(facts({ checks: { wanted: ['check'], found } })).do, 'wait');
});

test('a red check the settings do not name stops the merge, and so does a workflow that still runs (zohelo-data 4011)', () => {
  const found = (more: [string, string | null][]) => new Map<string, string | null>([['check', 'success'], ...more]);
  assert.deepEqual(gate(facts({ checks: { wanted: ['check'], found: found([['check-portal', 'failure']]) } })), { do: 'back to the coder', why: 'failed: check-portal' });
  assert.equal(gate(facts({ checks: { wanted: ['check'], found: found([['check-portal', 'timed_out']]) } })).do, 'back to the coder');
  assert.deepEqual(gate(facts({ checks: { wanted: ['check'], found: found([]), running: ['Dev'] } })), { do: 'wait', why: 'still running: Dev' });
  assert.equal(gate(facts({ checks: { wanted: ['check'], found: found([['check-portal', 'skipped'], ['line / reading', 'failure']]) } })).do, 'merge');
  assert.deepEqual(nextStep(update({ found: found([['check-portal', 'failure']]) }), ['check']), { do: 'leave', why: 'its check failed' });
  assert.equal(nextStep(update({ found: found([]), running: ['Dev'] }), ['check']).do, 'leave');
});

test('S-MRG-102-3 and S-DAT-003 a sensitive change asks the owner; his approval of this version merges it', () => {
  const reasons = ['stored data format: a.sql'];
  assert.deepEqual(gate(facts({ reasons })), { do: 'ask the owner', why: 'stored data format: a.sql' });
  assert.equal(gate(facts({ reasons, owner: 'approved' })).do, 'merge');
  assert.equal(gate(facts({ reasons, owner: 'approved', tests: new Map() })).do, 'wait', 'an approval replaces no test');
  const review = (state: string, commit_id: string, login = 'Rutkala') => ({ user: { login }, state, commit_id, body: 'no' });
  assert.equal(ownersWord([review('APPROVED', 'old')], 'rutkala', ['new']).word, undefined);
  assert.equal(ownersWord([review('APPROVED', 'new', 'stranger')], 'rutkala', ['new']).word, undefined);
  assert.deepEqual(ownersWord([review('APPROVED', 'new'), review('CHANGES_REQUESTED', 'new')], 'rutkala', ['new']), { word: 'declined', text: 'no' });
});

test('S-MRG-102-4 the second decline goes to the architect', () => {
  assert.equal(gate(facts({ owner: 'declined' })).do, 'back to the coder');
  assert.equal(afterDecline(emptyCounters()).state, 'working');
  assert.equal(afterDecline({ ...emptyCounters(), rejections: 1 }).state, 'for-architect');
});

test('S-MRG-102-5 a newer main branch means testing again', () => assert.equal(gate(facts({ behind: 1 })).do, 'test again'));

test('S-LIV-001-4 a stopped line merges nothing', () => assert.equal(gate(facts({ stopped: true })).do, 'wait'));

const update = (over: Partial<Update> = {}): Update => ({ author: 'dependabot[bot]', files: ['web/package.json', 'web/package-lock.json'], behind: 0, conflict: false, labels: [], found: new Map([['check', 'success']]), ...over });

test('a library update merges when the check of the product passed, and only then', () => {
  const step = (over: Partial<Update> = {}) => nextStep(update(over), ['check']).do;
  assert.equal(step(), 'merge');
  assert.equal(step({ found: new Map() }), 'start the check');
  assert.equal(step({ found: new Map([['check', null]]) }), 'leave');
  assert.equal(step({ found: new Map([['check', 'failure']]) }), 'leave');
  assert.equal(step({ behind: 3 }), 'bring up to date');
  assert.equal(step({ files: ['.github/workflows/a.yml'] }), 'leave');
  assert.equal(step({ author: 'someone' }), 'leave');
  assert.equal(nextStep(update(), []).do, 'leave');
});

const live = { paths: ['web/**'], deploy: 'Pages', pages: [{ url: 'https://a.example', text: 'Hello' }, { url: 'https://b.example', text: 'Data' }] };
const site = (pages: Record<string, [number, string]>) => (async (url: string) => new Response(pages[url]![1], { status: pages[url]![0] })) as unknown as typeof fetch;
const now = async () => undefined;

test('S-LIV-001-1 the deploy ended and every main page opens', async () => {
  const pages = () => pageFaults(live, site({ 'https://a.example': [200, 'Hello'], 'https://b.example': [200, 'Data'] }), now);
  const states = ['running', 'success'] as const;
  let i = 0;
  assert.deepEqual(await checkLive(live, async () => states[i++]!, pages, now), { live: true, faults: [] });
  assert.equal(deploys([{ path: 'web/a.ts', status: 'modified' }], live), true);
  assert.equal(deploys([{ path: 'ops/a.py', status: 'modified' }], live), false);
});

test('S-LIV-001-2 a failed deploy, or one that never ends, is a fault', async () => {
  const none = async () => [];
  assert.match((await checkLive(live, async () => 'failure', none, now)).faults.join(), /the deploy failed: Pages/);
  assert.match((await checkLive(live, async () => 'running', none, now)).faults.join(), /did not end/);
  assert.equal(deployState([{ name: 'Pages', status: 'completed', conclusion: 'failure' }], 'Pages'), 'failure');
  assert.equal(deployState([], 'Pages'), 'running');
});

test('S-LIV-001-3 a page that does not open or lacks its text is named', async () => {
  const faults = await pageFaults(live, site({ 'https://a.example': [500, ''], 'https://b.example': [200, 'x'] }), now);
  assert.deepEqual(faults, ['https://a.example answers 500', 'https://b.example opens, but does not show "Data"']);
});

/** History: `parent`, then the merge that changed a.ts, made b.ts and moved a check; `later` files changed after it. */
function repo(later: Record<string, string> = {}) {
  const trees: Record<string, Record<string, string>> = { parent: { 'a.ts': 'a1', '.assembly/proof/p': 'p1' }, merge: { 'a.ts': 'a2', 'b.ts': 'b1', p: 'p1' } };
  trees['main'] = { ...trees['merge'], ...later };
  let tree: unknown;
  const call: Call = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const reply = (): unknown => {
      if (path.startsWith('/commits/merge')) return { sha: 'merge', parents: [{ sha: 'parent' }], files: [{ filename: 'a.ts' }, { filename: 'b.ts' }, { filename: 'p', previous_filename: '.assembly/proof/p' }] };
      if (path === '/git/ref/heads/main') return { object: { sha: 'main' } };
      const at = /^\/git\/trees\/(\w+)\?/.exec(path)?.[1];
      if (at) return { truncated: false, tree: Object.entries(trees[at]!).map(([p, sha]) => ({ path: p, sha, mode: '100644', type: 'blob' })) };
      if (path === '/git/commits/main') return { tree: { sha: 't' } };
      if (path === '/git/trees') tree = (body as { tree: unknown }).tree;
      if (method === 'PATCH') throw new HttpError(422, 'none');
      if (path.startsWith('/pulls?')) return [];
      return { sha: 's', number: 12, html_url: 'u' };
    };
    return reply() as T;
  };
  return { call, tree: () => tree };
}

test('S-LIV-002-1 and S-REL-102-1 the undo brings back every file of the merge, also the waiting check', async () => {
  const r = repo({ 'c.ts': 'c1' });
  assert.equal((await undo(r.call, 'o', 7, 'merge', [], 'a page is broken')).number, 12);
  assert.deepEqual((r.tree() as { path: string; sha: string | null }[]).map((t) => [t.path, t.sha]), [['a.ts', 'a1'], ['b.ts', null], ['p', null], ['.assembly/proof/p', 'p1']]);
});

test('S-LIV-002-2 an undo over a later change stops, and then no ticket starts', async () => {
  await assert.rejects(undo(repo({ 'a.ts': 'a3' }).call, 'o', 7, 'merge', [], 'x'), (e: Error) => e instanceof UndoConflict && /a\.ts/.test(e.message));
  const q = { severity: 'none', blockedBy: [], files: [] } as const;
  assert.deepEqual(pickNext([{ ...q, number: 1, state: 'waiting-owner', blockedBy: [], files: [], halts: true }, { ...q, number: 2, state: 'ready', blockedBy: [], files: [] }], { paused: false, stopped: false }), []);
});
