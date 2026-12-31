import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { App } from '../src/app.js';
import { HttpError, restCall } from '../src/github.js';
import { runWorkflow } from '../src/live/stored.js';
import { git } from '../src/product.js';

/** Answers with these, one after the other; an Error is a line that broke. */
function network(...answers: (number | Error)[]) {
  const asked: string[] = [];
  const waits: number[] = [];
  const call = restCall('o/r', 't', (async (_: string, init: RequestInit) => {
    asked.push(init.method!);
    const a = answers.shift()!;
    if (a instanceof Error) throw a;
    return new Response(a === 200 ? '{"ok":true}' : 'sorry', { status: a, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch, async (ms) => void waits.push(ms));
  return { call, asked, waits };
}

test('issue 233: a passing fault of GitHub is waited for when the call can be repeated without harm', async () => {
  for (const fault of [500, 502, 503, 504, new TypeError('fetch failed')]) {
    const n = network(fault, 200);
    assert.deepEqual(await n.call('GET', '/issues'), { ok: true });
    assert.equal(n.asked.length, 2);
  }
  for (const [method, path] of [['PATCH', '/issues/1'], ['PUT', '/issues/1/labels'], ['POST', '/issues/1/labels']] as const) assert.deepEqual(await network(502, 200).call(method, path), { ok: true });
  const lasting = network(502, 502, 502, 502, 502, 200);
  await assert.rejects(lasting.call('GET', '/issues'), (e: unknown) => e instanceof HttpError && e.status === 502);
  assert.equal(lasting.asked.length, 5);
  assert.deepEqual(lasting.waits, [...lasting.waits].sort((x, y) => x - y));
});

test('issue 233: a call that may have worked, and one that GitHub refuses, are not repeated', async () => {
  for (const [method, path, status] of [['POST', '/issues', 502], ['PUT', '/pulls/1/merge', 502], ['GET', '/issues/1', 404]] as const) {
    const n = network(status, 200);
    await assert.rejects(n.call(method, path), HttpError);
    assert.equal(n.asked.length, 1);
  }
});

test('issue 233: a run that was just started may not be visible yet', async () => {
  const app = (hidden: number) => {
    let asked = 0;
    const call = (async () => {
      if (asked++ < hidden) throw new HttpError(404, 'not found');
      return { status: 'completed', conclusion: 'success', html_url: 'x' };
    }) as unknown as App['call'];
    return { call, actions: (async () => ({ workflow_run_id: 9 })) as unknown as App['actions'] } as App;
  };
  assert.equal(await runWorkflow(app(1), 'ops.yml', {}, async () => {}), undefined);
  await assert.rejects(runWorkflow(app(99), 'ops.yml', {}, async () => {}), /not found/);
});

test('issue 233: git asks GitHub again after a fault of the line, and not after a refusal', () => {
  const folder = mkdtempSync(join(tmpdir(), 'git-'));
  const program = (words: string) => {
    writeFileSync(join(folder, 'git'), `#!/bin/sh\necho x >> ${folder}/count\n[ "$(wc -l < ${folder}/count)" -gt 1 ] && echo done && exit 0\necho "${words}" >&2\nexit 128\n`);
    chmodSync(join(folder, 'git'), 0o755);
    writeFileSync(join(folder, 'count'), '');
  };
  const path = process.env['PATH'];
  process.env['PATH'] = `${folder}:${path}`;
  try {
    program('fatal: unable to access: The requested URL returned error: 502');
    assert.equal(git('.', 'fetch', 'origin'), 'done');
    program('! [rejected] main (stale info)');
    assert.throws(() => git('.', 'push', 'origin', 'x'), /stale info/);
    assert.equal(readFileSync(join(folder, 'count'), 'utf8').length, 2);
  } finally {
    process.env['PATH'] = path;
  }
});
