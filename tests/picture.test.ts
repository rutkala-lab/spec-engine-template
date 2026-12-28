import assert from 'node:assert/strict';
import test from 'node:test';
import { modeOf, newest, pictureOf, roundOf, type Job } from '../src/picture/data.js';
import { draw } from '../src/picture/draw.js';
import { closeText, openText, reasonOf } from '../src/round/text.js';
import type { Start } from '../src/stations.js';
import { emptyCounters } from '../src/state.js';
import { issue } from './helpers.js';

const line = (number: number, state: string, blockedBy: number[] = [], closed = false) => issue({ number, title: `OPER-00${number}: Title <${number}>`, author: 'line[bot]', labels: [state], closed, body: `## Blocked by\n${blockedBy.map((b) => `- #${b}`).join('\n') || '- none'}\n` });
const start = (n: number, more: Partial<Start> = {}): Start => ({ issue: n, title: '', body: '', base: '', result: 'reviewed', why: [], failures: [], counters: emptyCounters(), ...more });
const job = (name: string, status = 'completed', conclusion: string | null = status === 'completed' ? 'success' : null): Job => ({ name, status, conclusion });

test('the newest saved files of the newest round come last', () => {
  assert.deepEqual(newest(['round-02-0-a', 'round-01-6-b-0', 'round-02-1-b-10', 'round-02-1-a', 'round-02-0-b-1', 'other']), { round: 2, files: ['round-02-0-a', 'round-02-0-b-1', 'round-02-1-a', 'round-02-1-b-10'] });
  assert.deepEqual(newest([]), { round: 0, files: [] });
});

test('every issue stands at one place, by its label and by the newest result of the round', () => {
  const failure = { level: 1 as const, failed: 'x', files: [] };
  const issues = [line(1, 'line:live', [], true), line(2, 'line:written'), line(3, 'for-architect'), line(4, 'line:inbox', [2]), line(5, 'line:inbox', [6]), line(6, 'line:inbox'), line(7, 'line:inbox'), line(8, 'line:inbox'), line(9, 'line:inbox', [8]), line(10, 'line:inbox'), line(11, 'line:ignored'), line(12, 'line:inbox'), line(13, 'line:waiting-owner'), line(14, 'line:waiting-quota'), line(15, 'line:inbox')];
  // 7 had a failed try before this round, so it does not count as failed in it.
  const first = [start(6), start(7, { failures: [failure] }), start(8), start(9, { needs: [8] }), start(10), start(12)];
  const now = new Map(first.map((s) => [s.issue, s]));
  now.set(6, start(6, { failures: [failure] }));
  now.set(10, start(10, { result: 'passed' }));
  now.set(12, start(12, { answer: [['a', 'b']] }));
  now.set(15, start(15, { result: 'waiting-quota' }));
  const p = pictureOf(issues, first, now, []);
  assert.deepEqual(p.places, { waits: [5], later: [4], limit: [14, 15], part: [9], again: [6], writing: [7, 8], testing: [12], passed: [10], written: [2], live: [1], claude: [3], owner: [13] });
  assert.deepEqual(p.holders.map((h) => [h.issue, h.behind]), [[6, 1], [8, 1]]);
  assert.equal(p.round, undefined);
});

test('the steps of the round follow its jobs, with the old and the new names', () => {
  const states = (jobs: Job[]) => roundOf(jobs)!.steps.map((s) => s.state).join(' ');
  assert.equal(states([job('Round 1 / land'), job('Round 2 / open'), job('Round 2 / review (0)'), job('Round 2 / try1 / code')]), 'done done now open open open open open open open open');
  assert.equal(states([job('Round 1 / Choose'), job('Round 1 / Check (0)'), job('Round 1 / Try 1 / Write'), job('Round 1 / Try 1 / Test (0)'), job('Round 1 / Test together', 'in_progress')]), 'done done done done done done done done now open open');
  assert.match(states([job('Round 1 / Choose'), job('Round 1 / Check (0)', 'completed', 'failure')]), /^done failed open/);
  assert.equal(roundOf([job('other')]), undefined);
});

test('the drawing holds one box for each issue, and a title is text and no markup', () => {
  const issues = [line(1, 'line:live', [], true), line(2, 'line:inbox'), line(3, 'line:inbox', [2])];
  const svg = draw(pictureOf(issues, [], new Map(), []), '28 Dec, 05:00');
  assert.equal(svg.match(/width="17"/g)!.length, 3);
  assert.ok(svg.includes('1 of 3 issues are live') && svg.includes('No run is going now') && svg.includes('Title &#60;2&#62;') && !svg.includes('<2>'));
  assert.ok(draw(pictureOf([], [], new Map(), []), 'x').includes('0 of 0'));
});

test('the text of the opening counts the reasons and folds the single issues', () => {
  const held = [{ issue: 5, why: 'it waits for #4' }, { issue: 6, why: 'it waits for #5' }, { issue: 7, why: 'the round is full' }, { issue: 8, why: 'something new' }];
  const text = openText('zohelo/zohelo-data', '01', 3, held).join('\n');
  assert.ok(text.includes('zohelo-data.svg') && text.includes('- **2** wait for an earlier issue\n') && text.includes('- **1** wait for another reason'));
  assert.ok(text.indexOf('<details>') > text.indexOf('find the round full') && text.includes('- #6: it waits for #5'));
  assert.ok(!openText('zohelo/zohelo-data', '02', 3, held).join('').includes('svg') && !openText('a/b', '01', 0, []).join('').includes('<'));
  assert.equal(reasonOf('another issue of this round writes a, b'), 'change a file that another issue of this round changes');
  assert.ok(closeText([1], []).join('\n').includes('Not yet: none'));
});

test('the drawing goes on during a run and watches for the next one for a day', () => {
  const now = Date.parse('2026-12-28T12:00:00Z');
  const at = (status: string, updated_at: string) => modeOf({ status, updated_at }, now);
  assert.deepEqual([at('in_progress', '2026-12-20T00:00:00Z'), at('queued', '2026-12-28T11:00:00Z'), at('completed', '2026-12-27T13:00:00Z'), at('completed', '2026-12-27T11:00:00Z'), modeOf(undefined, now)], ['going', 'going', 'watch', 'quiet', 'quiet']);
});
