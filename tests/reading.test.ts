import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { App } from '../src/app.js';
import type { Net } from '../src/model.js';
import { READ_FIRST, reading } from '../src/reading.js';
import { fakeGitHub, issue } from './helpers.js';

const net = (notes: object[], asked: string[] = []): Net => ({ key: 'k', wait: async () => {}, fetch: (async (_: string, init: RequestInit) => {
  asked.push(String(init.body));
  return Response.json({ steps: [{ type: 'model_output', content: [{ text: JSON.stringify({ notes }) }] }] });
}) as unknown as typeof fetch });
function setup(finished: number) {
  const g = fakeGitHub([issue({ number: 1, body: 'THE ISSUE', labels: ['line:working'] }), ...Array.from({ length: finished }, (_, i) => issue({ number: i + 2, labels: ['line:live'] }))]);
  const call = async (_: string, path: string) => (path.includes('/files') ? [{ filename: 'a.py', patch: '+x = 1 / n' }] : { head: { ref: 'line/1' } });
  const app = { gh: g.gh, call, login: 'line[bot]' } as unknown as App;
  return { ...g, app };
}

test('S-OBS-102-1 one comment with what was found, without notes that quote nothing', async () => {
  const s = setup(READ_FIRST - 1);
  const asked: string[] = [];
  const model = net([{ quote: 'x = 1 / n', note: 'It crashes when n is 0.' }, { quote: 'y = 2', note: 'made up' }], asked);
  assert.equal(await reading(s.app, 100, model), 'read');
  assert.match(asked[0]!, /THE ISSUE/);
  assert.match(s.comments[0]!.body, /`x = 1 \/ n`\n {2}It crashes when n is 0\./);
  assert.match(s.comments[0]!.body, /1 left out/);
  assert.equal(await reading(s.app, 100, model), 'not needed');
});

test('S-OBS-102-3 nothing is read from issue twenty-one on', async () => {
  assert.equal(await reading(setup(READ_FIRST).app, 100, net([])), 'not needed');
});

test('S-OBS-102-2 and -4 the gate does not wait for the reading, and no program reads its comment', () => {
  const line = readFileSync('.github/workflows/line.yml', 'utf8');
  assert.match(line, / {2}reading:\n(?:.*\n){2} {4}continue-on-error: true/);
  assert.match(line, / {2}gate:\n {4}needs: tests\n/);
  for (const file of ['app', 'stations', 'coder', 'merge/gate']) assert.ok(!readFileSync(`src/${file}.ts`, 'utf8').includes('assembly-line:reading'));
});
