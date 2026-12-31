import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { helpers, neighbours } from '../src/neighbours.js';

const product = (files: Record<string, string>) => {
  const folder = mkdtempSync(join(tmpdir(), 'around-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  execFileSync('git', ['-C', folder, 'init', '-q']);
  execFileSync('git', ['-C', folder, 'add', '-A']);
  return folder;
};
const long = `# ${'x'.repeat(3200)}\n`;

test('the coder sees the heads of what an issue, its check and its own files name', () => {
  const mine = 'from store.r2 import (\n    read,  # one\n    write as put,\n)\n';
  const folder = product({
    'load/inspect.py': 'def versions(client, bucket: str) -> dict[str, str]:\n    """Newest version."""\n    return secret()\n\n\ndef other():\n    pass\n',
    'store/r2.py': 'LIMIT = 3\n\n\ndef read(key: str) -> bytes: ...\n\n\ndef write(key, body): ...\n\n\ndef drop(key): ...\n',
    'lists/a.sql': 'select 1', 'lists/b.sql': 'select 1, 2', 'rules/big.py': `${long}class Rule:\n    def ask(self, x): ...\n`, 'load/mine.py': mine,
  });
  const got = neighbours(folder, ['it takes inspect.versions, reads as the files of lists/ do, and rules/big.py'], new Map([['load/mine.py', mine]]), ['load/mine.py'], []);
  assert.deepEqual(got, [
    '--- lists/a.sql (one of the 2 files of lists/; whole)\nselect 1',
    '--- rules/big.py (only the heads)\nclass Rule:\n    def ask(self, x): ...',
    '--- load/inspect.py (only the heads)\ndef versions(client, bucket: str) -> dict[str, str]: ...  # Newest version.',
    '--- store/r2.py (only the heads)\ndef read(key: str) -> bytes: ...\ndef write(key, body): ...',
  ]);
});

test('of a file that goes the coder sees what it gave and who still uses it, and of the portal what its files import', () => {
  const own = 'import { hash } from "@/lib/old";\nimport { Button } from "../ui/button";\n';
  const folder = product({
    'app/src/lib/old.ts': `/* ${long} */\nexport const hash = (a: string): string => a;\nconst inner = 1;\n`,
    'app/src/lib/user.ts': 'import { hash } from "./old";\n', 'app/src/ui/button.tsx': 'export function Button(p: { a: number }): null { return null; }\n', 'app/src/page/mine.ts': own,
  });
  const got = neighbours(folder, [], new Map([['app/src/page/mine.ts', own]]), ['app/src/page/mine.ts'], ['app/src/lib/old.ts']).join('\n');
  assert.match(got, /old\.ts \(it is removed by a script; only the heads\)\n[^]*export declare const hash: \(a: string\) => string;/);
  assert.match(got, /Still used by:\n[^]*mine\.ts:1:/);
  assert.match(got, /user\.ts:1:import/);
  assert.match(got, /button\.tsx \(your files import from it; whole\)/);
  assert.doesNotMatch(got, /inner/);
});

test('the coder sees what the helpers of its check stand in for', () => {
  const folder = product({
    'ops/proof/tables.py': '"""A lakehouse in memory. It knows load_table and scan.\n\nNothing can be written."""\n\ndef tables(held: dict) -> object:\n    """The stand-in."""\n    return secret()\n\n\ndef other(): ...\n',
    'ops/proof/cases.py': '"""Cases."""\n', 'app/proof/browser.mjs': '/* A browser.\nIts store knows get. */\nexport const page = 1;\n',
  });
  const check = 'from ops.proof.cases import Cases\nfrom ops.proof.tables import (\n    tables,\n)\n';
  assert.deepEqual(helpers(folder, new Map([['ops/proof/kpi/a.py', check], ['app/proof/portal/b.mjs', 'import { page } from "../browser.mjs";\n'], ['src/a.py', 'from ops.proof.cases import x\n']])), [
    '--- ops/proof/tables.py\nA lakehouse in memory. It knows load_table and scan.\n\nNothing can be written.\n\ndef tables(held: dict) -> object: ...  # The stand-in.',
    '--- app/proof/browser.mjs\nA browser.\nIts store knows get.\n\nexport const page: 1;',
  ]);
});

test('of a long JavaScript file the coder sees every export with its parameters and the note above it', () => {
  const helper = `/* Opens pages. */\n${'// filler\n'.repeat(400)}\n// Takes a page, not a profile.\n// Waits for the button.\nexport async function press(page, name, { wait = 3 } = {}) { return secret(page); }\n\n/** The profile. */\nexport const profile = (folder) => folder;\nconst inner = 1;\n`;
  const own = "import { press } from './press.mjs';\n";
  const folder = product({ 'tools/press.mjs': helper, 'tools/mine.mjs': own, 'app/proof/press.mjs': helper });
  const [got] = neighbours(folder, [], new Map([['tools/mine.mjs', own]]), ['tools/mine.mjs'], []);
  assert.match(got!, /^--- tools\/press\.mjs \(your files import from it; only the heads\)\n[^]*Takes a page, not a profile\.\n \* Waits for the button\.\n \*\/\nexport function press\(page: any, name: any, \{ wait \}\?: \{\n {4}wait\?: number;\n\}\): /);
  assert.match(got!, /profile/);
  assert.doesNotMatch(got!, /secret|inner/);
  // Of a helper of its check only what the check takes from it.
  const [help] = helpers(folder, new Map([['app/proof/home/a.mjs', 'import { press } from "../press.mjs";\n']]));
  assert.match(help!, /Opens pages\.\n\n[^]*Takes a page[^]*function press\(page: any/);
  assert.doesNotMatch(help!, /profile = |The profile\./);
});
