import assert from 'node:assert/strict';
import test from 'node:test';
import { HttpError, type Call } from '../src/github.js';
import { publish, refused, type Change } from '../src/publish.js';
import type { Ticket } from '../src/ticket/format.js';

const ticket = { change: ['src/a.py'], create: ['src/b.py', 'ops/proof/a/b.py'], remove: ['src/old'] } as unknown as Ticket;
const change = (over: Partial<Change> = {}): Change => ({
  issue: 7, title: 'A-001: t', ticket, base: 'base', files: new Map([['src/a.py', 'a = 2\n'], ['src/b.py', 'b = 1\n']]), proofs: ['ops/proof/a/b.py'], labels: ['merge:check'], run: 'https://example.org/run', ...over,
});

function fakeRepo() {
  const calls: { method: string; path: string; body?: any }[] = [];
  const state = { branch: false, pull: false };
  const call: Call = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    calls.push({ method, path, body });
    const reply = (): unknown => {
      if (path.startsWith('/git/trees/')) return { truncated: false, tree: [['src/a.py', '100755', 's1'], ['.assembly/proof/ops/proof/a/b.py', '100644', 's2'], ['src/old/x.py', '100644', 's3'], ['src/older.py', '100644', 's4']].map(([p, mode, sha]) => ({ path: p, mode, sha, type: 'blob' })) };
      if (path === '/git/commits/base') return { tree: { sha: 'tree of base' } };
      if (path === '/git/trees') return { sha: 'tree' };
      if (path === '/git/commits') return { sha: `commit${calls.length}` };
      if (method === 'PATCH' && path.startsWith('/git/refs') && !state.branch) throw new HttpError(422, 'no such reference');
      if (path === '/git/refs') state.branch = true;
      if (method === 'GET' && path.startsWith('/pulls')) return state.pull ? [{ number: 9, html_url: 'u' }] : [];
      if (path === '/pulls') { state.pull = true; return { number: 9, html_url: 'u' }; }
      return {};
    };
    return reply() as T;
  };
  return { call, calls };
}

test('S-COD-004-1 one pull request opens and the product\'s check starts', async () => {
  const { call, calls } = fakeRepo();
  assert.equal((await publish(call, 'o', change())).number, 9);
  assert.equal(calls.find((c) => c.path === '/git/trees')!.body.base_tree, 'tree of base');
  assert.deepEqual(calls.find((c) => c.path === '/git/trees')!.body.tree, [
    { path: 'src/a.py', mode: '100755', type: 'blob', content: 'a = 2\n' },
    { path: 'src/b.py', mode: '100644', type: 'blob', content: 'b = 1\n' },
    { path: 'ops/proof/a/b.py', mode: '100644', type: 'blob', sha: 's2' },
    { path: '.assembly/proof/ops/proof/a/b.py', mode: '100644', type: 'blob', sha: null },
    { path: 'src/old/x.py', mode: '100644', type: 'blob', sha: null },
  ]);
  assert.match(calls.find((c) => c.method === 'POST' && c.path === '/pulls')!.body.body, /^Closes #7/);
  assert.deepEqual(calls.at(-1), { method: 'POST', path: '/issues/9/labels', body: { labels: ['merge:check'] } });
});

test('S-COD-004-2 a second try updates the same pull request and starts the check again', async () => {
  const { call, calls } = fakeRepo();
  await publish(call, 'o', change());
  const from = calls.length;
  await publish(call, 'o', change());
  const second = calls.slice(from).map((c) => `${c.method} ${c.path}`);
  assert.ok(!second.includes('POST /pulls') && !second.includes('POST /git/refs'));
  assert.deepEqual(second.slice(-2), ['DELETE /issues/9/labels/merge%3Acheck', 'POST /issues/9/labels']);
});

test('S-COD-004-3 a workflow, a file nobody named and a check from the answer are refused before any call', async () => {
  const { call, calls } = fakeRepo();
  await assert.rejects(publish(call, 'o', change({ files: new Map([['.github/workflows/x.yml', 'x']]) })), /never writes \.github/);
  assert.equal(calls.length, 0);
  const named = { ...ticket, change: ['.github/workflows/x.yml'] } as Ticket;
  assert.equal(refused({ ticket: named, files: new Map([['.github/workflows/x.yml', 'x']]), proofs: [] }).length, 1);
  assert.deepEqual(refused(change({ files: new Map([['src/x.py', 'x']]) })), ['the issue does not name src/x.py']);
  assert.deepEqual(refused(change({ files: new Map([['ops/proof/a/b.py', 'x']]) })), ['a scenario check came with the answer: ops/proof/a/b.py']);
});

test('a check that is not on the main branch stops the publisher', async () => {
  await assert.rejects(publish(fakeRepo().call, 'o', change({ ticket: { ...ticket, create: ['ops/proof/a/c.py', 'src/b.py'] } as Ticket, proofs: ['ops/proof/a/c.py'] })), /not on the main branch/);
});
