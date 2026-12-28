import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { loadDesign } from '../src/design.js';
import { boundaryFindings, importsOf } from '../src/rules/boundaries.js';
import { isAgreed, main, newFindings, syntaxFaults } from '../src/rules/check.js';

const text = JSON.stringify({
  modules: [
    { name: 'fetch', paths: ['app/fetch'], mayImport: ['common'] }, { name: 'common', paths: ['app/common'], mayImport: [] },
    { name: 'silver', paths: ['models/silver'], mayImport: [] }, { name: 'gold', paths: ['models/gold'], mayImport: ['silver'] },
  ],
  uses: { table: [], tool: [], package: [], key: [], format: [] }, storedData: [], generated: [],
});
const design = loadDesign(text);
const files = new Set(['app/fetch/nbp.py', 'app/fetch/__init__.py', 'app/common/http.py', 'app/common/__init__.py', 'models/silver/rates.sql', 'models/gold/fact.sql', 'src/a/x.ts', 'src/b/index.ts']);

test('imports of Python, dbt and TypeScript are found, packages are not', () => {
  const py = 'import requests\nfrom app.common import (\n    http,  # shared\n)\nfrom . import nbp\nimport app.common.http as h\n';
  assert.deepEqual(importsOf('app/fetch/x.py', py, files), ['app/common/http.py', 'app/fetch/nbp.py']);
  assert.deepEqual(importsOf('models/gold/f.sql', "select * from {{ ref('rates') }}", files), ['models/silver/rates.sql']);
  assert.deepEqual(importsOf('src/a/y.ts', "import z from 'zod';\nimport b from '../b';\nimport { x } from './x.js';", files), ['src/b/index.ts', 'src/a/x.ts']);
});

test('ref() finds only what dbt finds: files in the model, seed and snapshot folders of its project', () => {
  const all = new Set(['wh/dbt_project.yml', 'wh/models/gold/kpi.sql', 'wh/kpi.py', 'wh/seed_rows/kpi.csv', 'wh/seeds/kpi.csv', 'wh/own/kpi.csv', 'other/models/kpi.sql']);
  const found = (yml: string) => importsOf('wh/models/a.sql', "{{ ref('kpi') }}", all, () => yml);
  assert.deepEqual(found('model-paths: ["models"]\nseed-paths: ["seeds"]\n'), ['wh/models/gold/kpi.sql', 'wh/seeds/kpi.csv']);
  assert.deepEqual(found('name: x\n'), ['wh/models/gold/kpi.sql', 'wh/seeds/kpi.csv'], 'the defaults of dbt');
  assert.deepEqual(found('seed-paths:\n  - own # ours\nmodel-paths:\n  - "models"\n'), ['wh/models/gold/kpi.sql', 'wh/own/kpi.csv']);
});

test('S-RUL-003-3 an import or a table the design forbids names both modules', () => {
  assert.deepEqual(boundaryFindings(design, 'app/common/http.py', 'from app.fetch import nbp', files).map((f) => f.message), ['common may not import fetch: app/fetch/nbp.py']);
  assert.deepEqual(boundaryFindings(design, 'models/silver/s.sql', "from {{ ref('fact') }}", files).map((f) => f.message), ['silver may not import gold: models/gold/fact.sql']);
  assert.deepEqual(boundaryFindings(design, 'app/fetch/nbp.py', 'from app.common import http', files), []);
});

test('an old fault may stay, one more of the same rule may not', () => {
  const f = (message: string, file = 'a.py') => ({ file, rule: 'C901', message });
  assert.deepEqual(newFindings([f('old')], [f('old')]), []);
  assert.deepEqual(newFindings([f('old')], [f('old'), f('new')]), [f('new')]);
  assert.deepEqual(newFindings([f('old')], []), []);
  const at = (text: string) => ({ ...f('no type for `client`'), text });
  assert.deepEqual(newFindings([at('def a(client):')], [at('def a(client):'), at('def b(client):')]), [at('def b(client):')], 'the old line is not named');
  assert.deepEqual(newFindings([], [f('new', 'b.py')]), [f('new', 'b.py')]);
});

test('what a divided file did wrong moves with its lines, and nothing is added', () => {
  const f = (message: string, file = 'a.py') => ({ file, rule: 'C901', message });
  const border = (file: string, message: string) => ({ file, rule: 'module-boundary', message });
  const parts = ['a.py', 'b.py', 'c.py'];
  assert.deepEqual(newFindings([f('old')], [f('old', 'b.py')], parts), []);
  assert.deepEqual(newFindings([f('old')], [f('old', 'b.py'), f('old', 'c.py')], parts).length, 2);
  assert.deepEqual(newFindings([border('a.py', 'x')], [border('b.py', 'x'), border('c.py', 'x')], parts), []);
  assert.deepEqual(newFindings([border('a.py', 'x')], [border('b.py', 'y')], parts), [border('b.py', 'y')]);
  assert.deepEqual(newFindings([f('old')], [f('old', 'd.py')], parts), [f('old', 'd.py')]);
});

function repo(content: Record<string, string>): string {
  const folder = mkdtempSync(join(tmpdir(), 'rules-'));
  for (const [path, body] of Object.entries(content)) {
    mkdirSync(join(folder, dirname(path)), { recursive: true });
    writeFileSync(join(folder, path), body);
  }
  execFileSync('git', ['init', '-q', folder]);
  return folder;
}

test('the command compares the product before and after the change', () => {
  const bad = { 'app/common/http.py': 'from app.fetch import nbp\n', 'app/fetch/nbp.py': '' };
  const good = { ...bad, 'app/common/http.py': '' };
  const file = join(repo({ 'design.json': text }), 'design.json');
  const run = (base: string, head: string) => main(['--base', base, '--head', head, '--design', file, 'app/common/http.py']);
  assert.equal(run(repo(good), repo(bad)), 1);
  assert.equal(run(repo(bad), repo(bad)), 0);
  assert.equal(run(repo(bad), repo(good)), 0);
});

test('a broken bracket in a module is named with its line, whole modules and types are not', () => {
  assert.deepEqual(syntaxFaults('a.js', 'export const a = 1;\nexport const b = f(1));\n').map((f) => [f.rule, f.line]), [['syntax-error', 2]]);
  assert.deepEqual(syntaxFaults('a.tsx', 'export const A = (p: { n: number }) => <b>{p.n}</b>;\n'), []);
  assert.deepEqual(syntaxFaults('a.d.ts', 'declare const a: number;\n'), []);
  assert.deepEqual(syntaxFaults('a.py', 'x = (\n'), []);
});

test('a function with the agreed names may take as many values as was agreed', () => {
  const repo = mkdtempSync(join(tmpdir(), 'agreed-'));
  const put = (path: string, text: string) => { mkdirSync(dirname(join(repo, path)), { recursive: true }); writeFileSync(join(repo, path), text); };
  put('ops/a.py', 'def record(a, b, c, d, e, f):\n    pass\ndef other(a, b, c, d, e, f):\n    pass\n');
  put('.assembly/agreed/ops/a.py.OPER-004', 'def record(a, b, c, d, e, f): ...\n');
  const at = (line: number, rule = 'PLR0913') => isAgreed(repo, { file: 'ops/a.py', rule, message: '', line });
  assert.deepEqual([at(1), at(3), at(1, 'C901')], [true, false, false]);
  // A function that the check of the issue calls takes what the check gives it.
  assert.deepEqual(['found = a.other(1, 2, 3, 4, 5, 6)', 'another()'].map((checks) => isAgreed(repo, { file: 'ops/a.py', rule: 'PLR0913', message: '', line: 3 }, checks)), [true, false]);
});
