import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { breakIt, newLines, spread } from '../src/breaks.js';
import type { Ticket } from '../src/ticket/format.js';

const code = `def price(days: int, member: bool) -> int:
    """The price in full."""
    if days < 1:
        raise ValueError("no days")
    total = days * 10
    if member and days >= 7:
        total -= 5
    return total
`;
const check = (cases: string) => `from app.price import price

def error():
    try:
        return price(0, False)
    except ValueError as e:
        return str(e)

failed = 0
CASES = [${cases}]
for name, found, wanted in CASES:
    ok = found() == wanted
    failed += not ok
    print("ok" if ok else "FAILED", "A-001-1", name)
print(f"{len(CASES)} cases, {failed} failed")
raise SystemExit(1 if failed else 0)
`;
const strong = check('("a", lambda: price(1, True), 10), ("b", lambda: price(6, True), 60), ("c", lambda: price(7, True), 65), ("d", lambda: price(7, False), 70), ("e", error, "no days")');
const weak = check('("a", lambda: price(3, False) is None, False)');

function product(proof: string) {
  const folder = mkdtempSync(join(tmpdir(), 'breaks-test-'));
  const git = (...args: string[]) => execFileSync('git', ['-C', folder, '-c', 'user.name=t', '-c', 'user.email=t@example.org', ...args], { encoding: 'utf8' }).trim();
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  };
  git('init', '-q');
  put('README.md', 'x\n');
  git('add', '-A');
  git('commit', '-qm', 'before');
  const base = git('rev-parse', 'HEAD');
  put('app/price.py', code);
  put('ops/proof/app/price.py', proof);
  git('add', '-A');
  git('commit', '-qm', 'after');
  return { folder, base, git };
}
const ticket = { create: ['app/price.py', 'ops/proof/app/price.py'], change: [], divide: [] } as unknown as Ticket;

test('a strong check notices every fault, and the code is left as it was', () => {
  const { folder, base, git } = product(strong);
  const done = breakIt(folder, base, ticket, 50);
  assert.ok(done.tried >= 8, String(done.tried));
  assert.deepEqual([done.missed, done.weak], [[], false]);
  assert.equal(readFileSync(join(folder, 'app/price.py'), 'utf8'), code);
  assert.equal(git('status', '--porcelain', '--', 'app'), '');
});

test('a check that looks at next to nothing is named as weak, with the faults it missed', () => {
  const { folder, base } = product(weak);
  const done = breakIt(folder, base, ticket, 50);
  assert.equal(done.weak, true);
  assert.ok(done.missed.some((m) => /^app\/price\.py:6, /.test(m)), done.missed.join('\n'));
});

test('a file that was only divided is not broken, and only the new lines are', () => {
  const { folder, base } = product(weak);
  assert.equal(breakIt(folder, base, { ...ticket, divide: ['app/price.py'] }).tried, 0);
  assert.deepEqual([...newLines('+++ b/a.py\n@@ -1 +2,2 @@\n+x\n+y\n@@ -9,0 +12 @@\n+z\n+++ /dev/null\n@@ -1 +0,0 @@\n')], [['a.py', [2, 3, 12]]]);
  assert.deepEqual(spread([1, 2, 3, 4, 5, 6], 3), [1, 3, 5]);
});

test('SQL and TypeScript are broken by their signs, outside of texts and remarks', () => {
  const folder = mkdtempSync(join(tmpdir(), 'breaks-signs-'));
  writeFileSync(join(folder, 'a.sql'), "-- a and b\nselect max(x) from t where a = 1 and b <> 'x and y'\n{#- a table\n    and its rules < 3 -#}\n");
  writeFileSync(join(folder, 'a.ts'), "export const f = (a: number) => a > 3 && a !== 9;\nconst g = 'a && b';\n");
  const made = JSON.parse(execFileSync('python3', ['-I', join(process.cwd(), 'tools/breaks.py')], { cwd: folder, encoding: 'utf8', input: JSON.stringify([{ path: 'a.sql', lines: [1, 2, 3, 4] }, { path: 'a.ts', lines: [1, 2] }]) })) as { path: string; line: number; text: string }[];
  assert.deepEqual([...new Set(made.map((m) => `${m.path}:${m.line}`))], ['a.sql:2', 'a.ts:1']);
  assert.ok(made.some((m) => m.text.includes('select min(x)')) && made.some((m) => m.text.includes('a > 3 || a !== 9')) && made.some((m) => m.text.includes('a = 1 or b')));
});
