import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { addEnded, endedIn, lastText, WINDOW, type Ended } from '../src/round/last.js';
import { scoreOf, scoreText } from '../src/round/score.js';
import { emptyCounters } from '../src/state.js';
import type { Start } from '../src/stations.js';
import { renderTicket } from '../src/ticket/format.js';

const start = (issue: number, blockedBy: number[] = []): Start => ({
  issue, title: `N-00${issue}: a thing`, base: 'x', result: 'reviewed', why: [], failures: [], counters: emptyCounters(),
  body: renderTicket({
    goal: 'The word is new.', module: 'home', feature: 'Word', requirements: ['FR-001'], change: ['src/a.mjs'], create: [], startedBy: [], remove: [], divide: [], read: [], uses: [],
    scenarios: [{ id: 'S-1', given: 'the page', when: 'read', then: 'it is new', examples: [{ input: 'word', result: 'new' }] }], severity: 'none', blockedBy,
  }),
});
const asked = (s: Start, requests: number, over: Partial<Start> = {}): Start => ({ ...s, counters: { ...s.counters, requests }, ...over });
const failure = { level: 1 as const, failed: '[rules]\nsrc/a.py, line 3: BLE001: Do not catch blind exception', files: [] as [string, string][] };

test('the count of a round says at which try issues passed, why the others did not, and what they held up', () => {
  const folder = mkdtempSync(join(tmpdir(), 'score-'));
  const put = (name: string, starts: Start[]) => {
    mkdirSync(join(folder, name));
    writeFileSync(join(folder, name, 'batch.json'), JSON.stringify({ base: 'x', starts }));
  };
  // 1 passes at once, 2 at the second try, 3 never, 4 waits for 3 and 5 for 4, 6 is an answer that was saved before.
  const all = [start(1), start(2), start(3), start(4, [3]), start(5, [4]), start(6)];
  put('round-01-0-a', all);
  put('round-01-1-b-0', [asked(all[0]!, 1, { result: 'passed', check: 1000, helpers: 9000 }), asked(all[1]!, 1, { failures: [failure] })]);
  put('round-01-1-b-1', [asked(all[2]!, 1, { failures: [failure] }), { ...all[5]!, result: 'passed' }]);
  put('round-01-2-b-0', [asked(all[1]!, 2, { result: 'passed', failures: [failure], check: 8000, helpers: 9000 })]);
  put('round-01-2-b-1', [asked(all[2]!, 2, { failures: [failure, failure] })]);
  const score = scoreOf(folder);
  assert.deepEqual([score.chosen, score.asked, score.alone, score.waiting, score.at], [6, 3, 1, 2, [1, 1]]);
  assert.deepEqual([score.sizes, score.shared, score.refused], [{ small: [1, 2], middle: [1, 1], large: [0, 0] }, [1, 1], 0]);
  assert.deepEqual(score.holding, [{ issue: 'N-003', others: 2 }]);
  assert.deepEqual(score.missed.map((m) => [m.issue, m.tries]), [['N-003', 2]]);
  assert.match(scoreText(score).join('\n'), /\*\*33%\*\* passed at the first try, \*\*67%\*\* within three/);
  assert.match(score.missed[0]!.why, /BLE001/);
  assert.equal(score.untested, 0);
  put('round-01-3-a', [{ ...asked(all[2]!, 3, { failures: [failure, failure] }), answer: [['src/a.mjs', 'x']] }]);
  assert.match(scoreText(scoreOf(folder)).join('\n'), /\*\*1\*\* answers were never tested/);
});

test('the coder is measured over the last hundred issues that ended, with the numbers that show a trick', () => {
  const s = (issue: number, over: Partial<Start>, counters: Partial<Start['counters']> = {}): Start => ({ ...start(issue), ...over, counters: { ...emptyCounters(), requests: 1, ...counters } });
  const ended = endedIn([
    s(1, { result: 'passed', check: 1000, noticed: [3, 4] }, { fixTries: 2 }), s(2, { result: 'passed', check: 8000 }, { fixTries: 3 }), s(3, { result: 'passed' }, { reworded: true }),
    s(4, { result: 'for-architect', why: ['the coder says it cannot be done: no'] }), s(5, { result: 'for-architect', why: ['it broke: no disk'] }), s(6, { result: 'reviewed' }),
    s(7, { result: 'passed', solved: true }), s(8, { result: 'passed' }, { requests: 0 }), s(9, { result: 'for-architect', why: ['every try is used'] }, { fixTries: 5 }),
  ], [1, 2, 3, 7, 8]);
  assert.deepEqual(ended.map((x) => [x.issue, x.how, x.tries]), [['N-001', 'passed', 3], ['N-002', 'passed', 4], ['N-003', 'passed', 1], ['N-004', 'refused', 1], ['N-005', 'broke', 1], ['N-009', 'failed', 5]]);
  const text = lastText(ended).join('\n');
  assert.match(text, /last 5 issues/);
  assert.match(text, /within 3 tries: \*\*40% \(2 of 5\)\*\*\. By the size of the check: small 50% \(2 of 4\), middle 0% \(0 of 1\)/);
  assert.match(text, /without a correction by the architect: 20% \(1 of 5\)/);
  assert.match(text, /impossible: 20%.*\n.*noticed: 75% \(3 of 4\)\.\n- Not counted above: 1 /);
  const many: Ended[] = Array.from({ length: WINDOW + 50 }, (_, i) => ({ issue: `M-${i}`, how: i < 50 ? 'failed' : 'passed', tries: 1, size: 'small', corrected: false }));
  assert.match(lastText(many).join(), /100% \(100 of 100\)/);
  assert.deepEqual(lastText([]), []);
});

test('the list of what ended stays in the product over all rounds, each issue once', () => {
  const at = mkdtempSync(join(tmpdir(), 'last-'));
  execFileSync('git', ['init', '-q', '--bare', join(at, 'server')]);
  execFileSync('git', ['clone', '-q', join(at, 'server'), join(at, 'a')], { stdio: 'ignore' });
  const one = (issue: string, how: Ended['how']): Ended => ({ issue, how, tries: 1, size: 'small', corrected: false });
  addEnded(join(at, 'a'), [one('A', 'refused'), one('B', 'passed')]);
  assert.deepEqual(addEnded(join(at, 'a'), [one('A', 'passed')]).map((x) => [x.issue, x.how]), [['B', 'passed'], ['A', 'passed']]);
});
