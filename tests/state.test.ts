import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyCounters, move, readCounters, renderCounters, setState, stateOf } from '../src/state.js';
import { fakeGitHub, issue } from './helpers.js';

test('S-CORE-004-1 a ready ticket that starts is working', () => {
  assert.equal(stateOf(move(['line:ready', 'bug'], 'working')), 'working');
});

test('a corrected issue goes back from its work to the start', () => {
  assert.equal(stateOf(move(['line:working'], 'inbox')), 'inbox');
});

test('S-CORE-004-2 a live ticket cannot go back to working', () => {
  assert.throws(() => move(['line:live'], 'working'), /illegal move/);
});

test('S-CORE-004-3 counters written by another account are ignored', () => {
  const body = renderCounters({ ...emptyCounters(), requests: 9, fixTries: 1, rejections: 1 });
  assert.equal(readCounters([{ author: 'stranger', body }], 'line[bot]').requests, 0);
  assert.equal(readCounters([{ author: 'line[bot]', body }], 'line[bot]').requests, 9);
});

test('S-FMT-002-1 a merged ticket that is deployed moves to live and is closed', async () => {
  const { gh, issues, closed } = fakeGitHub([issue({ labels: ['line:merged', 'bug'] })]);
  await setState(gh, issues[0]!, 'live');
  assert.deepEqual(issues[0]!.labels, ['bug', 'line:live']);
  assert.deepEqual(closed, [1]);
});

test('S-FMT-002-3 and -5 an older counter gets the new fields and keeps the rest', () => {
  const body = '<!-- assembly-line:counters {"requests":4,"fixTries":2,"rejections":1} -->';
  assert.deepEqual(readCounters([{ author: 'line[bot]', body }], 'line[bot]'), { requests: 4, fixTries: 2, rejections: 1, reworks: 0, corrections: 0, level: 1, tries: 0, tokens: 0 });
});

test('S-FMT-002-4 an unknown state stops the script', () => {
  assert.throws(() => stateOf(['line:released']), /unknown state: line:released/);
});
