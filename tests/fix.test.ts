import assert from 'node:assert/strict';
import test from 'node:test';
import { countFailure, handover, startLevel } from '../src/fix.js';
import type { Net } from '../src/model.js';
import { afterFailedReview, changedParts, rework } from '../src/rework.js';
import { emptyCounters } from '../src/state.js';
import { pickNext } from '../src/scheduler.js';
import { renderTicket, type Ticket } from '../src/ticket/format.js';

test('a paid coder gets three answers, and then the architect decides', () => {
  const paid = { ...emptyCounters(), coder: 'claude-haiku-5-5' };
  assert.equal(countFailure({ ...paid, tries: 1 }).state, 'working');
  const end = countFailure({ ...paid, tries: 2 });
  assert.deepEqual([end.state, end.counters.level, end.counters.tries, end.counters.fixTries], ['for-architect', 3, 0, 1]);
  assert.equal(countFailure({ ...paid, level: 2, tries: 2 }).state, 'for-architect');
});

const at = (level: 1 | 2 | 3, tries: number) => countFailure({ ...emptyCounters(), level, tries });
const ticket: Ticket = {
  goal: 'g', module: 'm', feature: 'f', requirements: ['R-1'], change: ['src/a.py'], create: [], startedBy: [], remove: [], divide: [], read: [], uses: [], severity: 'none', blockedBy: [],
  scenarios: [{ id: 'S-1', given: 'g', when: 'w', then: 't', examples: [{ input: 'i', result: 'r' }] }],
};

test('S-TST-004-1 level 1 has a third try', () => {
  const { counters, state } = at(1, 1);
  assert.deepEqual([counters.level, counters.tries, counters.fixTries, state], [1, 2, 1, 'working']);
});

test('S-TST-004-2 after six tries level 2 starts and nobody is notified', () => {
  const { counters, state } = at(1, 5);
  assert.deepEqual([counters.level, counters.tries, state], [2, 0, 'working']);
});

test('S-TST-004-4 after two tries of level 2 the architect gets the last answer and the failed checks of both levels', () => {
  const { counters, state } = at(2, 1);
  assert.deepEqual([counters.level, counters.tries, state], [3, 0, 'for-architect']);
  const text = handover([
    { level: 1, failed: 'first', files: new Map() }, { level: 1, failed: 'one', files: new Map([['a', 'old']]) }, { level: 2, failed: 'two ``` x', files: new Map([['a', 'new']]) },
  ]);
  for (const part of ['Level 1', 'one', 'Level 2', '````\ntwo ``` x\n````', 'new']) assert.ok(text.includes(part), part);
  assert.ok(!text.includes('old') && !text.includes('first'));
});

test('an issue that divides a file starts at level 2', () => {
  assert.equal(startLevel(ticket), 1);
  assert.equal(startLevel({ ...ticket, divide: ['src/a.py'] }), 2);
});

const answer = (issue: string): Net => ({
  key: 'k', wait: async () => undefined,
  fetch: (async () => new Response(JSON.stringify({ usage: { total_tokens: 900 }, steps: [{ type: 'model_output', content: [{ text: JSON.stringify({ issue }) }] }] }))) as unknown as typeof fetch,
});
const body = `<!-- task-id: A-001 -->\n${renderTicket(ticket)}`;

test('S-COD-003-1 a corrected form is returned with its mark', async () => {
  const done = await rework(body, ['F-05 file does not exist: src/a.py'], ['src/b.py'], answer(renderTicket({ ...ticket, change: ['src/b.py'] })));
  assert.match(done.body!, /^<!-- task-id: A-001 -->\n[\s\S]*src\/b\.py/);
  assert.equal(done.tokens, 900);
});

test('S-COD-003-2 a rework that changes the goal, a requirement or a scenario is refused', async () => {
  const other: Partial<Ticket>[] = [{ goal: 'x' }, { requirements: ['R-2'] }, { scenarios: [{ ...ticket.scenarios[0]!, then: 'x' }] }];
  for (const [i, over] of other.entries()) {
    const done = await rework(body, [], [], answer(renderTicket({ ...ticket, ...over })));
    assert.equal(done.refused, `it changed: ${['goal', 'requirements', 'scenarios'][i]}`);
  }
  assert.deepEqual(changedParts(body, body), []);
});

test('S-COD-003-3 after two reworks the ticket goes to the architect', () => {
  assert.equal(afterFailedReview({ ...emptyCounters(), reworks: 1 }), 'working');
  assert.equal(afterFailedReview({ ...emptyCounters(), reworks: 2 }), 'for-architect');
});

test('S-COD-003-4 the others continue', () => {
  const q = { severity: 'none', blockedBy: [], files: [] } as const;
  assert.deepEqual(pickNext([{ ...q, number: 1, state: 'for-architect', blockedBy: [], files: [] }, { ...q, number: 2, state: 'ready', blockedBy: [1], files: [] }, { ...q, number: 3, state: 'ready', blockedBy: [], files: [] }], { paused: false, stopped: false }), [3]);
});
