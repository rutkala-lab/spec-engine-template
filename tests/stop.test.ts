import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { everywhere, reach } from '../src/control/stop.js';
import { HttpError, type Call } from '../src/github.js';
import { stopWorkflow } from '../src/setup.js';

function repo(name: string, answers: Record<string, unknown> = {}) {
  const calls: string[] = [];
  const call: Call = async <T>(method: string, path: string): Promise<T> => {
    calls.push(`${method} ${path}`);
    const found = answers[`${method} ${path}`];
    if (found instanceof Error) throw found;
    return (found ?? {}) as T;
  };
  return { name, call, calls };
}
const none = Object.fromEntries(['in_progress', 'queued', 'pending', 'waiting'].map((x) => [`GET /actions/runs?per_page=100&status=${x}`, { workflow_runs: [] }]));
const run = (id: number, over: object) => ({ id, path: '.github/workflows/line.yml', event: 'schedule', status: 'in_progress', conclusion: null, ...over });

test('S-CTL-102-1 and -2 stop switches the line off, then ends its runs and holds a deploy on its way', async () => {
  const runs = [run(1, {}), run(4, { path: '.github/workflows/deploy.yml', event: 'push' }), run(5, { path: '.github/workflows/nightly.yml' })];
  const r = repo('o/a', { ...none, 'GET /actions/runs?per_page=100&status=in_progress': { workflow_runs: runs }, 'GET /actions/runs?per_page=100&status=queued': { workflow_runs: [run(2, {})] }, 'POST /actions/runs/2/cancel': new HttpError(409, 'ended') });
  assert.deepEqual(await everywhere([r], 'stop'), { done: ['o/a'], failed: [] });
  assert.deepEqual(r.calls.filter((c) => !c.startsWith('GET')), ['PUT /actions/workflows/line.yml/disable', 'PUT /actions/workflows/build.yml/disable', 'POST /actions/runs/1/cancel', 'POST /actions/runs/4/cancel', 'POST /actions/runs/2/cancel']);
});

test('S-CTL-102-2 restart brings the held deploy out and the line goes on', async () => {
  const r = repo('o/a', { 'GET /git/ref/heads/main': { object: { sha: 'abc' } }, 'GET /actions/runs?per_page=100&event=push&head_sha=abc': { workflow_runs: [run(4, { conclusion: 'cancelled' }), run(6, { conclusion: 'success' })] } });
  await everywhere([r], 'restart');
  assert.deepEqual(r.calls.filter((c) => !c.startsWith('GET')), ['PUT /actions/workflows/line.yml/enable', 'POST /actions/runs/4/rerun', 'POST /actions/workflows/line.yml/dispatches']);
});

test('S-CTL-102-3 one repository that cannot be reached does not keep the others from stopping', async () => {
  const off = 'PUT /actions/workflows/line.yml/disable';
  const found = await everywhere([repo('o/broken', { [off]: new HttpError(502, 'bad gateway') }), repo('o/other', { [off]: new HttpError(404, 'none') }), repo('o/a', none)], 'stop');
  assert.deepEqual(found, { done: ['o/a'], failed: ['o/broken: bad gateway'] });
});

test('stop reaches every product, restart only the one it is pressed in', () => {
  assert.deepEqual(reach(['o/a', 'o/b'], 'stop', 'o/a'), ['o/a', 'o/b']);
  assert.deepEqual(reach(['o/a', 'o/b'], 'restart', 'O/a'), ['o/a']);
  assert.deepEqual(reach(['o/a', 'o/b'], 'restart', ''), []);
});

test('a stopped run writes nothing on its way out', () => {
  const line = readFileSync('.github/workflows/line.yml', 'utf8');
  assert.ok(!line.includes('always()'));
  assert.equal(line.match(/!cancelled\(\)/g)!.length, 4);
  assert.match(stopWorkflow('b'.repeat(40)), /stop\.yml@b{40} /);
});

const FULL = '.github/workflows/build.yml';
const jobs = (id: number, name: string, status: string) => ({ [`GET /actions/runs/${id}/jobs?per_page=100&page=1`]: { jobs: [{ name, status }] } });

test('stop ends the full run of a backlog, but not in the middle of a group that goes live', async () => {
  const active = { ...none, 'GET /actions/runs?per_page=100&status=in_progress': { workflow_runs: [run(7, { path: FULL, event: 'workflow_dispatch' }), run(8, { path: '.github/workflows/deploy.yml', event: 'push' })] } };
  const writes = repo('o/a', { ...active, ...jobs(7, 'Round 2 / Try 1', 'in_progress') });
  assert.deepEqual(await everywhere([writes], 'stop'), { done: ['o/a'], failed: [] });
  assert.deepEqual(writes.calls.filter((c) => c.startsWith('POST')), ['POST /actions/runs/7/cancel', 'POST /actions/runs/8/cancel']);
  const lands = repo('o/a', { ...active, ...jobs(7, 'Go live 1 / Go live', 'in_progress') });
  assert.deepEqual((await everywhere([lands], 'stop')).done, ['o/a (after the group that is going live now)']);
  assert.deepEqual(lands.calls.filter((c) => c.startsWith('POST')), []);
  assert.ok(lands.calls.includes('PUT /actions/workflows/build.yml/disable'));
});

test('restart starts a full run that the button ended, and no other', async () => {
  const at = (state: string, conclusion: string | null, display_title = 'Full run, 3 issues') => repo('o/a', { 'GET /git/ref/heads/main': { object: { sha: 'abc' } }, 'GET /actions/runs?per_page=100&event=push&head_sha=abc': { workflow_runs: [] }, 'GET /actions/workflows/build.yml': { state }, 'GET /actions/workflows/build.yml/runs?per_page=1': { workflow_runs: [{ ...run(7, { path: FULL, conclusion }), display_title }] } });
  const started = async (r: ReturnType<typeof repo>) => { assert.deepEqual((await everywhere([r], 'restart')).failed, []); return r.calls.includes('POST /actions/workflows/build.yml/dispatches'); };
  assert.equal(await started(at('disabled_manually', 'cancelled')), true);
  assert.equal(await started(at('disabled_manually', 'success')), false);
  assert.equal(await started(at('disabled_manually', null)), false);
  assert.equal(await started(at('active', 'cancelled')), false);
  assert.equal(await started(at('disabled_manually', 'cancelled', 'Trial with the first 3 issues')), false, 'a trial never becomes a full run');
});
