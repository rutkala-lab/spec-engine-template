import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { answered, causes, LEARN, learn, readRun, tellArchitect, toLearn } from '../src/lessons.js';

const names = (failed: string) => [...causes(failed).keys()];
const start = (id: string, result: string, ...failed: string[]) => ({ issue: Number(id.slice(-1)), title: `${id}: x`, result, failures: failed.map((f) => ({ level: 1, failed: f, files: [] })) }) as never;

test('the same cause gets the same name on every issue', () => {
  assert.deepEqual(names('[rules]\nok   repository\nFAIL ruff check\n     F823 Local variable `steps` referenced\n        --> run.py:370:85'), ['rule F823']);
  assert.deepEqual(names('[rules]\nrun.py, line 9: C901: `main` is too complex (11 > 10)\nops/a.py, line 2: C901: `b` is too complex (14 > 10)'), ['rule C901']);
  assert.deepEqual(names('[rules]\na/b.py, line 1: invalid-syntax: Expected a statement\nshell: /usr/bin/bash -e {0}'), ['rule: the file is no valid Python']);
  assert.deepEqual(names('no content for a/b.py'), names('no content for run.py'));
  assert.deepEqual(names('[scenarios]\nops/proof/a.py\nFAILED S-A-001-1 x, expected 1, found 2\nFAILED S-A-001-2 y, expected 1, found KeyError in main: 3'), ['test: wrong result', 'test: the program ends with KeyError']);
  assert.deepEqual(names('[scenarios]\nFAILED S-A-001-1 x, found ProofError in program: ended with 1\nTraceback\nModuleNotFoundError: No module named \'ops.steps\''), ['test: the program ends with ModuleNotFoundError']);
  assert.equal(names('something new nobody knows').length, 1);
});

test('the causes of a run are counted by issue, and a later step of a round replaces an earlier one', () => {
  const run = mkdtempSync(join(tmpdir(), 'run-'));
  const save = (name: string, ...starts: unknown[]) => { mkdirSync(join(run, name)); writeFileSync(join(run, name, 'batch.json'), JSON.stringify({ base: '', starts })); };
  save('round-01-1-b-0', start('A-001', 'reviewed', 'no content for a.py'), start('A-002', 'reviewed', 'no content for b.py'));
  save('round-01-2-b-0', start('A-001', 'passed', 'no content for a.py'), start('A-002', 'reviewed', 'no content for b.py', '[rules]\na.py, line 1: C901: x'));
  save('round-02-1-b-0', start('A-002', 'passed'));
  const l = learn(readRun(run));
  assert.deepEqual([l.issues, l.passed, l.tries, l.failed], [2, 2, 5, 3]);
  assert.deepEqual(l.lessons.map((x) => [x.cause, x.tries, x.issues, x.passedLater]), [['answer not usable: no content for <file>', 2, ['A-001', 'A-002'], 2], ['rule C901', 1, ['A-002'], 1]]);
});

test('the architect gets new causes and those that came back, in one open issue', async () => {
  const known = answered(readFileSync(new URL('../../LESSONS.md', import.meta.url), 'utf8'));
  assert.ok(known.has('rule C901') && known.has('answer not usable: no content for <file>') && !known.has('Cause'));
  const l = learn([start('A-001', 'reviewed', '[rules]\na.py, line 1: C901: x', '[rules]\na.py, line 1: X123: y'), start('A-002', 'reviewed', '[rules]\na.py, line 1: C901: x\nb.py, line 2: X123: y')]);
  assert.deepEqual([toLearn(l, known).fresh.map((x) => x.cause), toLearn(l, known).back.map((x) => x.cause)], [['rule X123'], ['rule C901']]);
  const made: string[] = [];
  let issues: { number: number; title: string; author: string; closed: boolean }[] = [];
  const gh = { listIssues: async () => issues, createIssue: async (t: string, b: string) => { made.push(b); issues = [{ number: 7, title: t, author: 'line', closed: false }]; return 7; }, addComment: async (n: number) => void made.push(`comment on ${n}`) } as never;
  await tellArchitect(gh, 'line', l, known, 'run 1');
  await tellArchitect(gh, 'line', l, known, 'run 2');
  assert.equal(issues[0]!.title, LEARN);
  assert.match(made[0]!, /New causes[^]*rule X123[^]*came back[^]*rule C901[^]*The answer was: A script tells/);
  assert.equal(made[1], 'comment on 7');
});

test('the coder is told which functions are full', () => {
  const body = Array.from({ length: 9 }, (_, i) => `    if x == ${i}:\n        return ${i}`).join('\n');
  const done = spawnSync('python3', ['-I', new URL('../../tools/limits.py', import.meta.url).pathname], { input: JSON.stringify({ 'a.py': `def big(x):\n${body}\n\n\ndef small(x):\n    return x\n`, 'b.py': 'def (' }), encoding: 'utf8' });
  assert.deepEqual(JSON.parse(done.stdout), ['a.py: `big` has 10 of 10 branches and 18 of 50 statements']);
});
