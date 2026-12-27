import assert from 'node:assert/strict';
import test from 'node:test';
import { afterCorrection } from '../src/level3.js';
import { classify } from '../src/merge/classify.js';
import { emptyCounters } from '../src/state.js';
import { config } from './helpers.js';

const used = { ...emptyCounters(), level: 3 as const, fixTries: 5, reworks: 2, tokens: 9000 };

test('S-COD-006-1 a corrected issue starts again at the formal review and level 1', () => {
  const { counters, state } = afterCorrection(used);
  assert.equal(state, 'inbox');
  assert.deepEqual(counters, { ...used, corrections: 1, reworks: 0, level: 1, tries: 0 });
});

test('S-TST-004-3 the correction of a check counts no try', () => assert.equal(afterCorrection(used).counters.fixTries, 5));

test('S-COD-006-2 the second correction stops at the owner', () => {
  assert.equal(afterCorrection({ ...used, corrections: 1 }).state, 'waiting-owner');
});

test('S-COD-006-3 and -4 level 3 has no way around the gate: a changed check, test or rule is held, code is not', () => {
  const held = (path: string) => classify([{ path, status: 'modified' }], config).sensitive;
  for (const p of ['ops/proof/a/b.py', 'tests/a.test.ts', '.assembly/design.json', 'AGENTS.md']) assert.equal(held(p), true, p);
  assert.equal(held('src/a.ts'), false);
});
