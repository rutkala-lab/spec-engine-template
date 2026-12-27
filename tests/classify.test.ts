import assert from 'node:assert/strict';
import test from 'node:test';
import { classify, joinChecks, type FileChange } from '../src/merge/classify.js';
import { config } from './helpers.js';

const one = (path: string, status: FileChange['status'] = 'modified', oldPath?: string) => classify([{ path, status, oldPath }], config).sensitive;

test('S-MRG-001-1 editing an existing test is sensitive', () => assert.equal(one('tests/a.test.ts'), true));
test('S-MRG-001-2 deleting a test is sensitive', () => assert.equal(one('src/a.spec.ts', 'deleted'), true));
test('S-MRG-001-3 adding only a new test is not', () => assert.equal(one('tests/new.test.ts', 'added'), false));
test('S-MRG-001-4 a declared data path is sensitive', () => assert.equal(one('src/schema/v2.ts', 'added'), true));
test('S-MRG-001-5 renaming a test is sensitive', () => assert.equal(one('src/moved.ts', 'renamed', 'tests/a.test.ts'), true));

test('rules, workflows, secrets and release settings are sensitive', () => {
  for (const p of ['.github/workflows/x.yml', '.assembly/config.json', 'AGENTS.md', '.env.local', 'web/wrangler.jsonc', 'deploy/x', 'playwright.config.ts']) {
    assert.equal(one(p, 'added'), true, p);
  }
  assert.equal(one('src/app.ts'), false);
});

test('package.json is sensitive for scripts, not for a new dependency', () => {
  const changes: FileChange[] = [{ path: 'package.json', status: 'modified' }];
  const before = '{"scripts":{"test":"node --test"}}';
  const dep = '{"scripts":{"test":"node --test"},"dependencies":{"a":"1"}}';
  assert.equal(classify(changes, config, { 'package.json': { before, after: dep } }).sensitive, false);
  assert.equal(classify(changes, config, { 'package.json': { before, after: '{"scripts":{"test":"true"}}' } }).sensitive, true);
  assert.equal(classify(changes, config).sensitive, true);
});

test('S-MRG-101-1 the lifecycle waits for the owner', () => assert.equal(one('LIFECYCLE.md'), true));
test('S-MRG-101-2 an existing scenario check waits for the owner', () => {
  for (const p of ['checks/HOME-001/a.mjs', 'ops/proof/register/rhythm.py', 'portal/app/proof/search/box.mjs']) {
    assert.equal(one(p), true, p);
    assert.equal(one(p, 'deleted'), true, p);
  }
});
test('S-MRG-101-3 the design file waits for the owner', () => assert.equal(one('.assembly/design.json'), true));
test('a waiting check may move to its place only unchanged', () => {
  const move = (exact: boolean, path = 'ops/proof/a/b.py') => classify([{ path, oldPath: '.assembly/proof/ops/proof/a/b.py', status: 'renamed', exact }], config).sensitive;
  assert.equal(move(true), false);
  assert.equal(move(false), true);
  assert.equal(move(true, 'ops/proof/a/c.py'), true);
});

test('a waiting check that replaces an older one is a move only when its text is the same', () => {
  const pair = (blob: string): FileChange[] => [{ path: 'ops/proof/a/b.py', status: 'modified', blob: 'x' }, { path: '.assembly/proof/ops/proof/a/b.py', status: 'deleted', blob }, { path: 'src/a.py', status: 'modified', blob: 'y' }];
  assert.deepEqual(joinChecks(pair('x')).map((c) => [c.path, c.status]), [['ops/proof/a/b.py', 'renamed'], ['src/a.py', 'modified']]);
  assert.equal(classify(joinChecks(pair('x')), config).sensitive, false);
  assert.deepEqual(joinChecks(pair('z')), pair('z'));
  assert.equal(classify(joinChecks(pair('z')), config).sensitive, true);
});
