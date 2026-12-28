import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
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
});
