import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { isNeeded, isOurs, isProof, joinSteps, pendingOf, placeProof, readRun, runProof } from '../src/review/proof.js';
import { checkReview } from '../src/review/technical.js';
import type { Ticket } from '../src/ticket/format.js';

const PATH = 'ops/proof/register/rhythm.py';
const scenario = (id: string, result: string) => ({ id, given: 'g', when: 'w', then: 't', examples: [{ input: 'i', result }] });
const ticket = { divide: [], change: [], create: [PATH, 'ops/a.py'], scenarios: [scenario('S-A-1', '{"a": 1}'), scenario('S-A-2', 'refused')] } as unknown as Ticket;
const text = 'expected = "{\\"a\\":\n 1}", "refused"';
const review = (log: string, exit: number, source = text) => checkReview(ticket, () => ({ text: source, run: readRun(log, exit) }));

test('S-REV-102-1 a check that fails on its assertion passes the review', () => {
  assert.deepEqual(review('FAILED S-A-1 x\n  found 2\nok S-A-1 y\nFAILED S-A-2 z\n3 cases, 2 failed\n', 1), []);
});

test('S-REV-102-2 a check that crashes, is skipped or already passes is refused', () => {
  assert.match(review('Traceback\nNameError: a', 1).join(), /C-03 .* did not run to its end: .*NameError/);
  assert.match(review('FAILED S-A-1 x\nFAILED S-A-2 z\nTraceback', 1).join(), /did not run to its end/);
  assert.match(review('FAILED S-A-1 x\nFAILED S-A-2 z\n2 cases, 2 failed', 0).join(), /did not run to its end/);
  assert.match(review('skipped S-A-1 x\nFAILED S-A-2 z\n2 cases, 1 failed', 1).join(), /C-03 a case of S-A-1 is skipped/);
  assert.deepEqual(review('ok S-A-1 x\nFAILED S-A-2 z\n2 cases, 1 failed', 1), ['C-03 S-A-1 passes before anything is coded']);
});

test('S-REV-102-3 a scenario without a check is named', () => {
  assert.deepEqual(review('FAILED S-A-1 x\n1 cases, 1 failed', 1), ['C-01 scenario without a check: S-A-2']);
  assert.deepEqual(checkReview(ticket, () => undefined), [`C-01 the check is not written: ${PATH}`]);
  assert.equal(checkReview({ ...ticket, create: [] }, () => undefined).length, 2);
});

test('an issue that divides a file may rely on the tests that exist', () => {
  assert.deepEqual(checkReview({ ...ticket, create: ['ops/a.py'], divide: ['ops/b.py'] }, () => undefined), []);
});

test('a check that fills the memory ends alone, and the machine goes on', () => {
  // A fault made on purpose let a program walk in a circle for ever. The machine died twice with the answers of 18 issues (29 Dec 2026).
  const folder = mkdtempSync(join(tmpdir(), 'proof-'));
  writeFileSync(join(folder, 'full.py'), "parts = []\nwhile True:\n    parts.append(bytes(1 << 28))\n");
  const run = runProof(folder, 'full.py');
  assert.equal(run.crashed, true);
  assert.match(run.log, /MemoryError/);
});

test('S-REV-102-6 a check sees no secret of the job, and runs in its own place', () => {
  const folder = mkdtempSync(join(tmpdir(), 'proof-'));
  mkdirSync(join(folder, '.assembly/proof/ops/proof/register'), { recursive: true });
  writeFileSync(join(folder, pendingOf(PATH)), "import os\nprint('FAILED S-A-1', sorted(set(os.environ) - {'LC_CTYPE'}), __file__)\nprint('1 cases, 1 failed')\nraise SystemExit(1)\n");
  process.env['GEMINI_API_KEY'] = 'secret';
  assert.equal(placeProof(folder, 'ops/proof/register/other.py'), undefined);
  assert.ok(placeProof(folder, PATH));
  const run = runProof(folder, PATH);
  delete process.env['GEMINI_API_KEY'];
  assert.equal(run.crashed, false, run.log);
  const late = mkdtempSync(join(tmpdir(), 'proof-'));
  writeFileSync(join(late, 'late.py'), "print('FAILED S-1 a')\nprint('1 cases, 1 failed', flush=True)\nraise KeyError('x')\n");
  assert.equal(runProof(late, 'late.py').crashed, true); // it broke after its last line
  assert.match(run.cases[0]!.name, /^\['HOME', 'LANG', 'PATH'\] .*ops\/proof\/register\/rhythm\.py$/);
});

test('S-REV-102-7 a check without the result of the example is refused', () => {
  const log = 'FAILED S-A-1 x\nFAILED S-A-2 z\n2 cases, 2 failed';
  assert.deepEqual(review(log, 1, 'refused'), ['C-02 the check of S-A-1 does not hold the result: {"a": 1}']);
});

test('only the checks of the changed files run again', () => {
  const py = 'PROVES = [\n    "app/load/*",\n    "app/run.py",\n]\n';
  assert.equal(isNeeded('ops/proof/app/a.py', py, ['app/load/deep/x.py']), true);
  assert.equal(isNeeded('ops/proof/app/a.py', py, ['app/run.pyc', 'app/loader.py']), false);
  assert.equal(isNeeded('ops/proof/app/a.py', py, ['ops/proof/app/a.py']), true);
  assert.equal(isNeeded('web/proof/a.mjs', "const PROVES = ['web/a.ts'];", ['web/a.ts']), true);
  assert.equal(isNeeded('ops/proof/app/a.py', 'no line', ['x']), true);
  assert.equal(isNeeded('ops/proof/cases.py', 'no line', ['x']), false);
});

test('a Python file directly in proof is a tool a ticket may change, and rules and workflows are no coder\'s', () => {
  assert.deepEqual(['ops/proof/run.py', 'ops/proof/samples/a.py', '.assembly/proof/ops/proof/x/a.py'].map(isProof), [false, false, false]);
  assert.deepEqual(['ops/proof/x/a.py', 'web/proof/a.mjs'].map(isProof), [true, true]);
  assert.deepEqual(['.github/workflows/a.yml', '.github', '.github/actions/a', '.assembly/config.json'].map((f) => isOurs(f, true)), [true, true, true, true]);
  assert.deepEqual([isOurs('.github/backlog', true), isOurs('.github/backlog/a.md')], [false, true]);
});

test('a list of steps keeps what it has, its last steps last, and gives way only to a step that says so', () => {
  const now = 'a.one: {run: "a:main"}\n# last\na.set: {run: "s:main"}\n';
  assert.equal(joinSteps('', now), now);
  assert.equal(joinSteps(now, 'a.two: {run: "b:main"}'), now.replace('# last', 'a.two: {run: "b:main"}\n# last'));
  assert.equal(joinSteps(now, 'a.one: {run: "old:main"}'), now);
  const changed = joinSteps(now, 'a.one: {run: "new:main"}  # instead');
  assert.match(changed, /^a\.one: \{run: "new:main"\} {2}# instead\n# last\n/);
  assert.equal(joinSteps(changed, now), changed); // a whole older list brings nothing back
});
