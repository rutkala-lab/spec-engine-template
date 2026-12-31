import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { changesOf, failureText, proofFaults, runTests, shakyIn, verdictIn, verdictLines, type Change, type TestName } from '../src/check.js';
import { failedDataTests, touchesData } from '../src/check-data.js';
import { fileFaults } from '../src/check/files.js';
import { addedLines, allowed, leaks, licenceReasons, packagesIn } from '../src/check/scan.js';
import type { Config } from '../src/config.js';
import { loadDesign } from '../src/design.js';
import { lossReasons } from '../src/merge/compare.js';
import { readRun } from '../src/review/proof.js';
import type { Ticket } from '../src/ticket/format.js';
import { config } from './helpers.js';

const ticket = { change: ['src/a.mjs'], create: ['ops/proof/home/n.mjs'], remove: ['src/old'], read: [], divide: [], scenarios: [] } as unknown as Ticket;
const design = loadDesign(JSON.stringify({ modules: [{ name: 'home', paths: ['src'], mayImport: [] }], uses: { table: [], tool: [], package: [], key: [], format: [] }, storedData: [], generated: [] }));
const proof = (id: string, word: string) => `import { a } from '../../../src/a.mjs';\nconst ok = a === '${word}' && !process.env.GEMINI_API_KEY;\nconsole.log(\`\${ok ? 'ok' : 'FAILED'} ${id} the word\\n\${ok ? '' : '  found ' + a + '\\n'}1 cases, \${ok ? 0 : 1} failed\`);\nprocess.exit(ok ? 0 : 1);\n`;

/** A product in git, and the same product after a change. */
function product(after: Record<string, string>, over: Partial<Config> = {}): Change {
  const root = mkdtempSync(join(tmpdir(), 'check-'));
  const [base, head] = [join(root, 'base'), join(root, 'head')];
  const git = (folder: string, ...args: string[]) => execFileSync('git', ['-C', folder, '-c', 'user.name=t', '-c', 'user.email=t@example.org', ...args], { encoding: 'utf8' }).trim();
  const write = (folder: string, files: Record<string, string>) => Object.entries(files).forEach(([p, text]) => { mkdirSync(dirname(join(folder, p)), { recursive: true }); writeFileSync(join(folder, p), text); });
  mkdirSync(base);
  git(base, 'init', '-qb', 'main');
  write(base, { 'src/a.mjs': "export const a = 'old';\n", '.assembly/proof/ops/proof/home/n.mjs': proof('S-N-1', 'new') });
  git(base, 'add', '-A');
  git(base, 'commit', '-qm', 'a');
  execFileSync('git', ['clone', '-q', base, head]);
  git(head, 'rm', '-q', '--cached', '.assembly/proof/ops/proof/home/n.mjs');
  execFileSync('rm', ['-r', join(head, '.assembly')]);
  write(head, { 'ops/proof/home/n.mjs': proof('S-N-1', 'new'), ...after });
  git(head, 'add', '-A');
  git(head, 'commit', '-qm', 'b');
  return { ticket, config: { ...config, commands: { test: 'true' }, ...over }, design, base, head, ...changesOf(head, 'HEAD~1'), ruff: '' };
}
const words = (r: { name: TestName; result: string }[]) => r.map((x) => `${x.name} ${x.result}`);
const good = { 'src/a.mjs': "export const a = 'new';\n" };

test('a right change passes, and S-TST-001-4 a test that does not apply is listed', () => {
  assert.deepEqual(words(runTests(product(good))), ['files passed', 'rules passed', 'unit passed', 'scenarios passed', 'accessibility not applicable', 'data not applicable', 'keys passed']);
});

test('S-TST-001-1 a file the issue does not name stops the tests at once', () => {
  const found = runTests(product({ ...good, 'src/x.mjs': 'x' }));
  assert.deepEqual(words(found), ['files failed']);
  assert.equal(found[0]!.log, 'the issue does not name src/x.mjs');
});

test('S-TST-001-2 the log of a failed scenario is kept for the coder', () => {
  const text = failureText(runTests(product({ 'src/a.mjs': "export const a = 'other';\n" })));
  assert.equal(text, '[scenarios]\nops/proof/home/n.mjs\nFAILED S-N-1 the word\n  found other');
});

test('a file that another issue writes at the same time is there with its agreed names while the tests run', () => {
  const agreed = '.assembly/agreed/src/later.mjs';
  const files = { 'src/a.mjs': "import { word } from './later.mjs';\nexport const a = word();\n", [agreed]: "export const word = () => 'new';\n" };
  const alone = product(files);
  const read = { ...alone, changes: alone.changes.filter((x) => x.path !== agreed), ticket: { ...ticket, read: ['src/later.mjs'] } };
  assert.equal(runTests({ ...read, ticket }).find((r) => r.name === 'scenarios')!.result, 'failed');
  assert.equal(runTests(read).find((r) => r.name === 'scenarios')!.result, 'passed');
  assert.throws(() => readFileSync(join(alone.head, 'src/later.mjs')));
});

test('S-TST-001-3 a finished check that now fails stops the change', () => {
  const c = product(good);
  mkdirSync(join(c.head, 'ops/proof/b'), { recursive: true });
  writeFileSync(join(c.head, 'ops/proof/b/m.mjs'), proof('S-M-1', 'old'));
  execFileSync('git', ['-C', c.head, 'add', '-A']);
  const last = runTests(c).at(-1)!;
  assert.deepEqual([last.name, last.result], ['scenarios', 'failed']);
  assert.match(last.log, /broke something finished earlier\. ops\/proof\/b\/m\.mjs/);
});

test('S-TST-001-5 and S-DAT-002-2 product code sees no key', () => {
  process.env['GEMINI_API_KEY'] = 'secret';
  const c = product(good, { commands: { test: 'test -z "$GEMINI_API_KEY" && test "$npm_config_ignore_scripts" = true' } });
  assert.equal(runTests(c).length, 7);
  delete process.env['GEMINI_API_KEY'];
});

test('no scenario check, rule or workflow can be changed on the way', () => {
  const fault = (path: string, over: object = {}) => fileFaults({ ...ticket, change: [path], create: [] }, [{ path, status: 'modified', ...over }]).join();
  assert.match(fault('ops/proof/home/n.mjs'), /architect's/);
  assert.match(fault('.github/workflows/a.yml'), /may not touch/);
  assert.match(fault('ops/proof/home/n.mjs', { status: 'renamed', exact: false, oldPath: '.assembly/proof/ops/proof/home/n.mjs' }), /may not touch/);
  assert.deepEqual(fileFaults(ticket, [{ path: 'src/old/x.mjs', status: 'deleted' }, { path: 'src/older.mjs', status: 'deleted' }]).slice(0, 1), ['the issue does not remove src/older.mjs']);
  assert.match(fileFaults(ticket, []).join(), /nothing changed there/);
  // A new list of steps holds only what waited for it, so git calls it a rename.
  const steps = { path: 'src/new/steps.yaml', oldPath: '.assembly/proof/src/new/steps.yaml.lines.N-001', status: 'renamed' as const, exact: true };
  assert.deepEqual(fileFaults({ ...ticket, change: [], create: [steps.path], remove: [] }, [steps]), []);
});

test('the text of a failure leaves out what passed and the inside of a crash', () => {
  const log = "ok S-1 a\nFAILED S-2 b\n  found ['Traceback (most recent call last)', 'x', 'KeyError: 1']\n2 cases, 1 failed";
  assert.equal(proofFaults('p', readRun(log, 1)), 'p\nFAILED S-2 b\n  found the program crashed: KeyError: 1');
  // a program that the check started broke off, and seven later cases passed: the reason is still told
  const passed = [1, 2, 3, 4, 5, 6, 7].map((n) => `ok S-${n} x`).join('\n');
  const child = { ...readRun(`Traceback (most recent call last)\n  File "b.py"\nAttributeError: 'list' object has no attribute 'replace'\nFAILED S-9 back, found RuntimeError\n    at a.py, line 95\n${passed}\n8 cases, 1 failed`, 1), crashed: true };
  assert.match(proofFaults('p', child), /^p did not run to its end:\nAttributeError: 'list'.*\nFAILED S-9 back, found RuntimeError\n    at a\.py, line 95\nok S-3 x\n/);
});

test('S-DAT-002-1 a failed data test is named', () => {
  assert.deepEqual(failedDataTests('\u001b[31mFailure in test kpi_value_range (models/x.yml)\u001b[0m\nError in model gold.a (x.sql)'), ['kpi_value_range', 'gold.a']);
  assert.deepEqual(failedDataTests('a\nno memory'), ['a', 'no memory']);
  const data: Config = { ...config, kind: 'data', dataPaths: ['warehouse/**'], data: { storeEnv: { A: 'b' }, sourcePaths: ['in/<source>.yaml'], deletingPaths: [], allowedWorkflows: [] } };
  assert.equal(touchesData([{ path: 'in/nbp.yaml', status: 'modified' }], data), true);
  assert.equal(touchesData([{ path: 'docs/a.md', status: 'modified' }], data), false);
  assert.equal(touchesData([{ path: 'warehouse/a.sql', status: 'modified' }], config), false);
  const c = product(good, { ...data, dataPaths: ['src/**'], commands: { test: 'true', data: 'echo "$A"; echo "Failure in test t1 (x)"; exit 1' } });
  assert.match(failureText(runTests(c)), /^\[data\]\ndata tests that failed:\nt1\n\nb\n/);
});

test('S-TST-003-3 a key or a phone number goes back to the coder, and the log does not repeat it', () => {
  const key = `ghp_${'a1'.repeat(18)}`;
  const diff = `diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -0,0 +4,2 @@\n+k = '${key}'\n+call +48 601 234 567 or anna@firma.pl\n`;
  const found = leaks(addedLines(diff));
  assert.deepEqual(found.map((f) => f.split('. ')[0]), ['x, line 4: looks like a GitHub key', 'x, line 5: looks like a phone number', 'x, line 5: looks like an e-mail address']);
  assert.ok(!found.join().includes(key));
  const clean = ['population = 123456789', 'anna@example.org', 'token = os.environ["API_TOKEN"]', 'sha256:0123456789abcdef0123', 'id 12345678901', '2026.12345678901'];
  assert.deepEqual(leaks(clean.map((text, i) => ({ path: 'y', line: i, text }))), []);
  assert.equal(leaks([{ path: 'y', line: 1, text: 'person 44051401359' }]).length, 1);
});

test('S-TST-003-1 and -2 another licence or none waits for the owner', async () => {
  const licences: Record<string, string | undefined> = { good: 'MIT', gpl: 'GPL-3.0', none: undefined };
  const lists: Record<string, string> = { before: '{"dependencies":{"old":"1.0.0"}}', after: '{"dependencies":{"old":"1.0.0","good":"1.0.0","gpl":"1.0.0"},"devDependencies":{"none":"1.0.0"}}' };
  const reasons = await licenceReasons([{ path: 'web/package.json', status: 'modified' }], async (_, when) => lists[when], async (p) => licences[p.name]);
  assert.deepEqual(reasons, ['licence of gpl: GPL-3.0', 'licence of none: none stated']);
  assert.equal(allowed('(MIT OR GPL-3.0)'), true);
  assert.equal(allowed('MIT AND GPL-3.0'), false);
  assert.deepEqual(packagesIn('requirements.txt', '# c\nDuckDB[x]==1.4.0 \\\n    --hash=sha256:1\nmoto\n'), [{ kind: 'pypi', name: 'duckdb', version: '1.4.0' }, { kind: 'pypi', name: 'moto', version: '' }]);
});

test('S-DAT-003-1 and -2 lost columns, and a comparison that cannot run, wait for the owner', () => {
  assert.deepEqual(lossReasons('{"a":["x","y"],"b":["z"]}', '{"a":["x","new"]}'), ['stored columns are dropped: a: y', 'stored table is dropped: b']);
  assert.deepEqual(lossReasons('{"a":["x"]}', '{"a":["x"],"c":["d"]}'), []);
  for (const bad of [undefined, '', '[]', '{"a":1}']) assert.equal(lossReasons('{"a":["x"]}', bad).length, 1);
});

test('S-TST-003-4 the scripts of a package do not run', () => {
  assert.match(readFileSync('src/check.ts', 'utf8'), /npm_config_ignore_scripts: 'true', PIP_ONLY_BINARY: ':all:'/);
});

test('the rules of the product compare an answer with the product it was written on, not with the main branch', () => {
  const lint = 'test "$GITHUB_BASE_REF" = line-base && test "$(git merge-base origin/line-base HEAD)" = "$(git rev-parse HEAD~1)"';
  const c = product(good, { commands: { test: 'true', lint } });
  const on = execFileSync('git', ['-C', c.head, 'rev-parse', 'HEAD~1'], { encoding: 'utf8' }).trim();
  const rules = (change: Change) => runTests(change, ['rules'])[0]!.result;
  assert.equal(rules({ ...c, on }), 'passed');
  assert.equal(rules(c), 'failed', 'a group is compared with the main branch');
});

test('a finished check that was red before the change in the same way does not judge it', () => {
  const check = (word: string) => `export const PROVES = ["src/a.mjs"];\nimport { a } from '../../../src/a.mjs';\nconst ok = a === '${word}';\nconsole.log((ok ? 'ok' : 'FAILED') + ' S-O-1 the other');\nconsole.log('1 cases, ' + (ok ? 0 : 1) + ' failed');\nprocess.exitCode = ok ? 0 : 1;\n`;
  const asked = (word: string) => {
    const c = product(good);
    for (const folder of [c.base, c.head]) {
      mkdirSync(join(folder, 'ops/proof/home'), { recursive: true });
      writeFileSync(join(folder, 'ops/proof/home/o.mjs'), check(word));
      execFileSync('git', ['-C', folder, 'add', '-A']);
    }
    return runTests(c, ['scenarios'])[0]!;
  };
  assert.deepEqual([asked('never').result, asked('old').result], ['passed', 'failed']);
  assert.match(asked('never').log, /red before this change in the same way.*o\.mjs/);
});

test('a group is asked with every finished check: what it broke stops it, what was red before does not', () => {
  const other = (word: string) => `export const PROVES = ["src/b.mjs"];\nimport { a } from '../../../src/a.mjs';\nconst ok = a === '${word}';\nconsole.log((ok ? 'ok' : 'FAILED') + ' S-O-1 the other');\nconsole.log('1 cases, ' + (ok ? 0 : 1) + ' failed');\nprocess.exitCode = ok ? 0 : 1;\n`;
  const scenarios = (c: Change) => runTests(c, ['scenarios'])[0]!;
  // `git` keeps the check in both commits, so it was finished before this change.
  const both = (word: string): Change => {
    const c = product(good);
    for (const [folder, message] of [[c.base, 'a'], [c.head, 'b']] as const) {
      mkdirSync(join(folder, 'ops/proof/home'), { recursive: true });
      writeFileSync(join(folder, 'ops/proof/home/o.mjs'), other(word));
      execFileSync('git', ['-C', folder, 'add', '-A']);
      execFileSync('git', ['-C', folder, '-c', 'user.name=t', '-c', 'user.email=t@example.org', 'commit', '-q', '--amend', '-m', message]);
    }
    return c;
  };
  const broke = both('old');
  assert.equal(scenarios(broke).result, 'passed', 'one issue alone does not see it');
  assert.equal(scenarios({ ...broke, whole: 15 }).result, 'failed');
  assert.match(scenarios({ ...broke, whole: 15 }).log, /broke something finished earlier\. ops\/proof\/home\/o\.mjs/);
  const before = scenarios({ ...both('never'), whole: 15 });
  assert.equal(before.result, 'passed');
  assert.match(before.log, /red on the main branch too.*o\.mjs/);
  assert.match(scenarios({ ...broke, whole: -1 }).log, /0 of 1 finished checks of other files were asked, 1 were not/);
});

test('for a group the borders of the design are looked at in every file', () => {
  const two = loadDesign(JSON.stringify({ modules: [{ name: 'home', paths: ['src'], mayImport: [] }, { name: 'shop', paths: ['shop'], mayImport: [] }], uses: { table: [], tool: [], package: [], key: [], format: [] }, storedData: [], generated: [] }));
  const c = product({ ...good, 'src/user.ts': "import { x } from '../shop/x.js';\nexport const y = x;\n", 'shop/x.ts': 'export const x = 1;\n' });
  const changed = { ...c, design: two, changes: c.changes.filter((x) => x.path !== 'src/user.ts') };
  assert.equal(runTests(changed, ['rules'])[0]!.result, 'passed');
  assert.match(runTests({ ...changed, whole: 15 }, ['rules'])[0]!.log, /home may not import shop/);
});

/** How the tests of a landing judge a red command of the product. */
const landing = (commands: object, after: Record<string, string> = good) => {
  const c = { ...product(after, { commands: { test: 'true', ...commands } as Config['commands'] }), whole: 15 };
  return { c, result: runTests(c, ['unit'])[0]! };
};

test('S-LND-001 a red test of a landing is asked again and on the main branch before the change is blamed', () => {
  const mark = join(mkdtempSync(join(tmpdir(), 'mark-')), 'ran');
  const once = landing({ test: `test -e ${mark} || { touch ${mark}; echo first; exit 1; }` }).result;
  assert.deepEqual([once.result, once.blame, once.shaky], ['passed', undefined, 'first']);
  const both = landing({ test: 'echo broken; false' });
  assert.deepEqual([both.result.result, both.result.blame], ['failed', 'main']);
  const own = landing({ test: "! grep new src/a.mjs" });
  assert.deepEqual([own.result.result, own.result.blame], ['failed', 'change']);
  // Afterwards the change stands there again, for the next test.
  assert.match(readFileSync(join(own.c.head, 'src/a.mjs'), 'utf8'), /new/);
  // Without its packages the main branch says nothing.
  assert.equal(landing({ test: 'false', install: 'grep -q new src/a.mjs' }).result.blame, 'unsure');
  // Outside a landing nothing is asked twice.
  assert.equal(runTests({ ...both.c, whole: undefined } as unknown as Change, ['unit'])[0]!.blame, undefined);
  assert.match(verdictLines(both.result), /^line-verdict: main \(unit\)$/m);
  assert.equal(verdictIn(`2026-12-31T10:00:00.1234567Z ${verdictLines(both.result)}\n##[error]Process completed`), 'main');
  assert.deepEqual(shakyIn(`2026-12-31T10:00:00.1234567Z ${verdictLines(once)}\n`), ['unit: first']);
});

test('S-LND-002 a finished check of a landing judges only by cases that are green on the main branch and red twice with the change', () => {
  const asked = (condition: string) => {
    const text = `import { appendFileSync, existsSync } from 'node:fs';\nimport { a } from '../../../src/a.mjs';\nexport const PROVES = ["src/b.mjs"];\nconst ok = ${condition};\nconsole.log((ok ? 'ok' : 'FAILED') + ' S-O-1 the speed');\nif (!ok) console.log('  took ' + process.hrtime.bigint() + ' ms');\nconsole.log('1 cases, ' + (ok ? 0 : 1) + ' failed');\nprocess.exitCode = ok ? 0 : 1;\n`;
    const c = product(good);
    for (const [folder, message] of [[c.base, 'a'], [c.head, 'b']] as const) {
      mkdirSync(join(folder, 'ops/proof/home'), { recursive: true });
      writeFileSync(join(folder, 'ops/proof/home/o.mjs'), text);
      execFileSync('git', ['-C', folder, 'add', '-A']);
      execFileSync('git', ['-C', folder, '-c', 'user.name=t', '-c', 'user.email=t@example.org', 'commit', '-q', '--amend', '-m', message]);
    }
    return runTests({ ...c, whole: 15 }, ['scenarios'])[0]!;
  };
  // It prints another number each time, so its words never match.
  assert.equal(asked('false').result, 'passed');
  const mark = join(mkdtempSync(join(tmpdir(), 'mark-')), 'ran');
  const once = asked(`existsSync('${mark}') || (appendFileSync('${mark}', 'x'), false)`);
  assert.deepEqual([once.result, /o\.mjs/.test(once.shaky ?? '')], ['passed', true]);
  const own = asked("a === 'old'");
  assert.deepEqual([own.result, own.blame], ['failed', 'change']);
});
