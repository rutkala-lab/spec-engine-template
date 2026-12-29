import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { isAgreed } from '../src/plan.js';
import { filesFor, type Product } from '../src/product.js';
import { formalReview } from '../src/review/formal.js';
import type { BacklogTicket } from '../src/import.js';
import { reviewWaiting } from '../src/waiting.js';
import { readTicket, renderTicket, type Ticket } from '../src/ticket/format.js';

const ticket = (over: Partial<Ticket>): Ticket => ({ ...readTicket('').ticket, ...over });

function folder(files: Record<string, string>): Product {
  const at = mkdtempSync(join(tmpdir(), 'agreed-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(at, path)), { recursive: true });
    writeFileSync(join(at, path), text);
  }
  return { folder: at } as Product;
}

test('the coder gets the agreed names of its new file and of a file another issue makes', () => {
  const p = folder({ '.assembly/agreed/ops/new.py': 'mine', '.assembly/agreed/ops/other.py': 'theirs' });
  const files = filesFor(p, ticket({ create: ['ops/new.py'], read: ['ops/other.py'] }), (f) => f);
  assert.deepEqual([...files], [['.assembly/agreed/ops/new.py', 'mine'], ['.assembly/agreed/ops/other.py', 'theirs']]);
});

test('a file that exists is shown itself, without the agreed names', () => {
  const p = folder({ '.assembly/agreed/ops/other.py': 'names', 'ops/other.py': 'the program' });
  assert.deepEqual([...filesFor(p, ticket({ read: ['ops/other.py'] }), (f) => f)], [['ops/other.py', 'the program']]);
});

test('a finished list that waits is agreed: another issue sees its first rows and needs no second copy', () => {
  const waits = '.assembly/proof/ops/places.csv';
  const p = folder({ [waits]: 'id,name\n1,a\n2,b\n3,c\n4,d\n5,e\n6,f\n', '.assembly/proof/ops/tool.py': 'x' });
  assert.deepEqual([...filesFor(p, ticket({ read: ['ops/places.csv', 'ops/tool.py'] }), (f) => f)], [['ops/places.csv', 'id,name\n1,a\n2,b\n3,c\n4,d\n5,e\n[6 rows in all]\n']]);
  const has = (path: string) => existsSync(join(p.folder, path));
  assert.deepEqual([isAgreed('ops/places.csv', has), isAgreed('ops/tool.py', has)], [true, false]);
});

test('F-05 a file to read may be missing when its names are agreed', () => {
  const body = renderTicket(ticket({ read: ['ops/other.py'], create: ['ops/new.py'] }));
  const faults = (agreed: boolean) => formalReview(body, { fileExists: () => false, agreed: () => agreed, specIds: new Set(), isMerged: () => true }).failures.filter((f) => f.includes('ops/other.py'));
  assert.equal(faults(false).length, 1);
  assert.deepEqual(faults(true), []);
});

const issue = (id: string) => ({
  ticket_id: id, title: 'x', objective: 'x', release: 1, module: 'm', feature: 'f', requirements: [], depends_on: [], target_files: ['ops/proof/m/a.py'],
  new_files: ['ops/proof/m/a.py'], read: [], uses: [], remove: [], divide: [], started_by: [],
  acceptance_criteria_gherkin: [{ id: `S-${id}-1`, given: 'g', when: 'w', then: 't', examples: [{ input: 'i', result: '6 rows' }] }],
}) as unknown as BacklogTicket;

test('the architect sees which waiting test proves nothing, and the product stays as it was', () => {
  const line = (word: string, result: string) => `print("${word} S-A-1 ${result}")\nprint("1 cases, ${word === 'ok' ? 0 : 1} failed")\nraise SystemExit(${word === 'ok' ? 0 : 1})\n`;
  const judged = (text: string) => {
    const { folder: at } = folder({ '.assembly/proof/ops/proof/m/a.py': text });
    const faults = reviewWaiting(at, [issue('A'), { ...issue('B'), target_files: ['ops/proof/m/b.py'] }]);
    assert.equal(existsSync(join(at, 'ops/proof/m/a.py')), false);
    return [...faults];
  };
  assert.deepEqual(judged(line('FAILED', '6 rows')), [['A', []]]);
  assert.match(judged(line('ok', '6 rows'))[0]![1].join(), /passes before anything is coded/);
  assert.match(judged(line('FAILED', 'rows'))[0]![1].join(), /does not hold the result: 6 rows/);
});

test('a check that writes into the product is refused, also when it takes the file away again', () => {
  const end = 'print("FAILED S-A-1 6 rows")\nprint("1 cases, 1 failed")\nraise SystemExit(1)\n';
  const judged = (text: string) => {
    const { folder: at } = folder({ '.assembly/proof/ops/proof/m/a.py': text + end, 'src/one.ts': '1\n', '.gitignore': 'cache/\n' });
    execFileSync('git', ['-C', at, 'init', '-q']);
    return [...reviewWaiting(at, [issue('A')])][0]![1].join();
  };
  assert.equal(judged('import tempfile, os\nopen(os.path.join(tempfile.mkdtemp(), "x"), "w").write("x")\n'), '');
  assert.equal(judged('import os\nos.mkdir("cache")\nopen("cache/x", "w").write("x")\n'), '', 'Git ignores it');
  assert.match(judged('open("src/two.ts", "w").write("x")\n'), /C-05.*writes into the product: src\/two\.ts/);
  assert.match(judged('open("src/one.ts", "w").write("2")\n'), /C-05.*src\/one\.ts/);
  assert.match(judged('import os\nopen("src/two.ts", "w").close()\nos.remove("src/two.ts")\n'), /C-05.*a file for a moment in src/);
});
