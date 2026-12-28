import assert from 'node:assert/strict';
import test from 'node:test';
import type { App } from '../src/app.js';
import { TITLE, updateBoard } from '../src/board.js';
import { emptyCounters, renderCounters } from '../src/state.js';
import { fakeGitHub, issue } from './helpers.js';

const app = (gh: App['gh']): App => ({ gh, call: async () => { throw new Error('no call'); }, actions: async () => { throw new Error('no call'); }, owner: 'o', accounts: { owner: 'rutkala', agents: [] }, login: 'line[bot]', switches: { paused: false, stopped: false }, run: 'r' });
const line = (number: number, state: string, module = 'home') => issue({ number, author: 'line[bot]', labels: [state], body: `## Module\n${module}\n` });

test('S-OBS-101-1, -2 and -5 the board shows every state, and the numbers of finished issues by level', async () => {
  const g = fakeGitHub([line(1, 'line:live'), line(2, 'line:live'), line(3, 'line:working', 'sources'), line(4, 'for-architect'), line(6, 'line:inbox', 'sources'), issue({ number: 5 })]);
  await g.gh.addComment(1, renderCounters(emptyCounters()));
  await g.gh.addComment(2, renderCounters({ ...emptyCounters(), level: 2, fixTries: 4, reworks: 1, tokens: 56_000, levelTokens: { 1: 6000, 2: 50_000 } }));
  await updateBoard(app(g.gh), 'o/r');
  const board = () => g.issues.find((i) => i.title === TITLE)!.body;
  for (const part of ['2 of 5 issues are live', '**Waits for its turn:** 1', '**At work:** #3', '**With the architect:** #4', '| home | 2 | 3 |', '| sources | 0 | 2 |', '| Merged at the first try | 1 |', '| Failed tries | 4 |', '| Reworks of an issue | 1 |', '| Script with the cheapest model | 1 | 6000 |', '| Antigravity | 1 | 50000 |']) assert.ok(board().includes(part), part);
  // The comments of finished issues are read once, and there is one board.
  g.comments.length = 0;
  g.issues[2]!.labels = ['line:waiting-owner'];
  await updateBoard(app(g.gh), 'o/r');
  assert.ok(board().includes('**Waits for the owner:** #3') && board().includes('| Failed tries | 4 |'));
  assert.equal(g.issues.filter((i) => i.title === TITLE).length, 1);
  // Also when somebody takes its label away: the oldest one is taken up again.
  g.issues.find((i) => i.title === TITLE)!.labels = [];
  await updateBoard(app(g.gh), 'o/r');
  await updateBoard(app(g.gh), 'o/r');
  assert.deepEqual(g.issues.filter((i) => i.title === TITLE).map((i) => i.labels), [['line:ignored']]);
});

test('S-OBS-101-3 a board that cannot be written stops nothing', async (t) => {
  const log = t.mock.method(console, 'log', () => {});
  await updateBoard(app({ ...fakeGitHub().gh, createIssue: async () => { throw new Error('no right'); } }), 'o/r');
  assert.match(String(log.mock.calls[0]!.arguments[0]), /not updated: no right/);
});
