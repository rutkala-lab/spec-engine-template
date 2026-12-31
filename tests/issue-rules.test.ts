import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadDesign } from '../src/design.js';
import type { BacklogTicket } from '../src/import.js';
import { reviewBacklog, reviewNotes, type Backlog } from '../src/review/backlog.js';
import { formalReview } from '../src/review/formal.js';
import { findReaders } from '../src/review/readers.js';
import { readRun } from '../src/review/proof.js';
import { compareElements, loadSets } from '../src/review/elements.js';
import { reviewFeasibility } from '../src/review/feasibility.js';
import { renderRules, RULES, type RuleId } from '../src/review/rules.js';
import { checkReview } from '../src/review/technical.js';
import { readTree } from '../src/review/tree.js';
import { renderTicket } from '../src/ticket/format.js';
import { toTicket } from '../src/import.js';

const design = loadDesign(JSON.stringify({
  modules: [{ name: 'home', paths: ['src/home'], mayImport: [] }, { name: 'api', paths: ['src/api'], mayImport: [] }],
  uses: { table: [], tool: [], package: [], key: [], format: [] }, storedData: [], generated: [],
}));
const tree = readTree('## Functions\n### Core: home\n#### Feature: list\n- WS-1 a\n### Module: api\n#### Feature: write\n- WS-4 b\n');
const scenario = { id: 'S-A-001', given: 'g', when: 'w', then: 't', examples: [{ input: 'i', result: 'r' }] };
const ticket = (id: string, over: Partial<BacklogTicket> = {}): BacklogTicket => ({
  ticket_id: id, title: 't', objective: 'o', release: 1, module: 'home', feature: 'list', uses: [], read: [], requirements: ['WS-1'], depends_on: [],
  target_files: ['src/home/a.ts'], new_files: [], started_by: [], remove: [], divide: [], acceptance_criteria_gherkin: [{ ...scenario, id: `S-${id}` }], ...over,
});
const api = (id: string, over: Partial<BacklogTicket> = {}) => ticket(id, { module: 'api', feature: 'write', requirements: ['WS-4'], target_files: ['src/api/a.ts'], ...over });
const files = ['src/home/a.ts', 'src/home/b.ts', 'src/home/old.ts', 'src/api/a.ts'];
const faults = (tickets: BacklogTicket[], over: Partial<Backlog> = {}) => reviewBacklog({
  tickets, design, tree, requirements: new Set(['WS-1', 'WS-4']), baseline: new Set(), fileExists: (p) => files.includes(p),
  size: () => 100, readers: (p) => (p === 'src/home/old.ts' ? ['src/home/b.ts'] : []), ...over,
}).map((f) => f.fault);
const rules = (found: string[]) => new Set(found.map((f) => f.split(' ')[0]!));

const one = (over: Partial<BacklogTicket>) => () => faults([ticket('A-001', over), api('B-001')]);
const fresh = (f: string, by: string[]): Partial<BacklogTicket> => ({ target_files: ['src/home/a.ts', f], new_files: [f], started_by: by });

/** The check of issue A-001 printed this; its text does not hold the result of the example. */
const check = (line: string, last: string) => {
  const log = `${line}\n${last}`;
  return checkReview(toTicket(ticket('A-001', { target_files: ['ops/proof/home/a.py'], new_files: ['ops/proof/home/a.py'] }), []), () => ({ text: '', run: readRun(log, line.startsWith('ok') ? 0 : 1) }));
};

/** One issue that breaks the rule, for every rule a script checks. */
const BROKEN: Record<Exclude<RuleId, `R-${string}` | 'B-12' | 'F-15'>, () => string[]> = {
  'F-01': one({ objective: '' }),
  'F-02': () => formalReview(renderTicket(toTicket(ticket('A-001'), [])).replace('## Module\nhome', '## Module\nhome\napi'), { fileExists: () => true, specIds: new Set(['WS-1']), isMerged: () => true }).failures,
  'F-03': one({ requirements: [] }),
  'F-04': one({ target_files: [] }),
  'F-05': one({ target_files: ['src/home/x.ts'] }),
  'F-06': one({ ...fresh('src/home/b.ts', ['src/home/a.ts']) }),
  'F-07': one({ remove: ['src/home/a.ts'] }),
  'F-08': one({ divide: ['src/home/a.ts'] }),
  'F-09': one({ acceptance_criteria_gherkin: [] }),
  'F-10': one({ acceptance_criteria_gherkin: [{ ...scenario, examples: [] }] }),
  'F-11': one({ acceptance_criteria_gherkin: [scenario, scenario] }),
  'F-12': one({ uses: ['pandas'] }),
  'F-13': one({ objective: 'Clean the list if needed' }),
  'F-14': one(fresh('src/home/n.ts', [])),
  'T-01': one({ target_files: ['1', '2', '3', '4', '5', '6'].map((n) => `src/home/${n}.ts`), new_files: ['1', '2', '3', '4', '5', '6'].map((n) => `src/home/${n}.ts`) }),
  'T-02': one({ acceptance_criteria_gherkin: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ ...scenario, id: `S-${n}` })) }),
  'T-03': () => faults([ticket('A-001'), api('B-001')], { size: () => 60_001 }),
  'C-01': () => check('FAILED S-X-9', '1 cases, 1 failed'),
  'C-02': () => check('FAILED S-A-001', '1 cases, 1 failed'),
  'C-03': () => check('ok S-A-001', '1 cases, 0 failed'),
  'C-04': () => checkReview(toTicket(ticket('A-001', { target_files: ['ops/proof/home/a.py'], new_files: ['ops/proof/home/a.py'] }), []), () => ({ text: 'x'.repeat(7000), run: readRun('FAILED S-A-001\n1 cases, 1 failed', 1) })),
  'C-05': () => checkReview(toTicket(ticket('A-001', { target_files: ['ops/proof/home/a.py'], new_files: ['ops/proof/home/a.py'] }), []), () => ({ text: 'x', run: readRun('FAILED S-A-001\n1 cases, 1 failed', 1), wrote: ['src/x.ts'] })),
  'A-01': one({ module: 'shop' }),
  'A-02': one({ target_files: ['src/api/a.ts'] }),
  'A-03': one({ uses: ['package: left-pad'] }),
  'B-01': () => faults([ticket('A-001'), ticket('A-001'), api('B-001')]),
  'B-02': one({ depends_on: ['Z-001'] }),
  'B-03': one({ requirements: ['WS-1', 'WS-4'] }),
  'B-04': one({ release: 0 }),
  'B-05': () => faults([api('B-001'), ticket('A-001')]),
  'B-06': () => faults([ticket('A-001')]),
  'B-07': () => faults([ticket('A-001', fresh('src/home/n.ts', ['src/home/a.ts'])), ticket('A-002', { read: ['src/home/n.ts'] }), api('B-001')]),
  'B-08': one({ remove: ['src/home/old.ts'] }),
  'B-09': () => faults([ticket('A-001', { objective: 'Write to src/home/n.ts' }), ticket('A-002', fresh('src/home/n.ts', ['src/home/a.ts'])), api('B-001')]),
  'B-10': one({ objective: 'Another issue does the rest' }),
  'B-11': () => faults([ticket('A-001'), api('B-001')], { design: { ...design, modules: design.modules.slice(0, 1) } }),
  'B-13': () => reviewNotes('', []).map((f) => f.fault),
  'B-16': () => faults([ticket('A-001'), ...Array.from({ length: 51 }, (_, i) => ticket(`A-1${i}`, { depends_on: ['A-001'] }))]),
  'B-17': () => faults([ticket('A-001', { lands_with: ['A-002'] }), ticket('A-002')]),
  'B-15': () => reviewFeasibility('', readTree('- WS-1 Loads')).faults,
  'B-14': () => compareElements(loadSets([]), '', '').faults,
};

test('a clean backlog breaks no rule', () => assert.deepEqual(faults([ticket('A-001'), api('B-001')]), []));

for (const [rule, broken] of Object.entries(BROKEN)) {
  test(`${rule} refuses an issue that breaks it, by its number`, () => {
    const found = broken();
    assert.ok(rules(found).has(rule), `${rule} in:\n${found.join('\n')}`);
    for (const r of rules(found)) assert.ok(r in RULES, `a fault without a rule: ${found.join('\n')}`);
  });
}

test('the written list is the one the script uses', () => {
  assert.equal(readFileSync('ISSUE_RULES.md', 'utf8'), renderRules(), 'run `npm run rules`');
});

test('F-14 what may start a new program', () => {
  const n = 'src/home/n.ts';
  const start = (by: string[], ...more: BacklogTicket[]) => faults([ticket('A-001', fresh(n, by)), ...more, api('B-001')]);
  assert.deepEqual(start(['src/home/a.ts']), []);
  assert.deepEqual(start(['by hand: node n.js']), []);
  assert.match(start([n]).join(), /cannot start itself/);
  assert.match(start(['README.md']).join(), /a document starts nothing/);
  assert.match(start(['src/home/b.ts']).join(), /not among the files/);
  assert.match(start(['Z-009']).join(), /unknown ticket/);
  assert.match(start(['A-002'], ticket('A-002')).join(), /does not wait/);
  assert.match(start(['A-002'], ticket('A-002', { depends_on: ['A-001'] })).join(), /neither reads nor changes/);
  assert.deepEqual(start(['A-002'], ticket('A-002', { depends_on: ['A-001'], read: [n] })), []);
  assert.deepEqual(faults([ticket('A-001', { ...fresh('src/home/tests/n.ts', []) }), api('B-001')]), [], 'a test needs no starter');
});

test('B-08 is met when this issue or an earlier one changes the reader', () => {
  assert.deepEqual(faults([ticket('A-001', { target_files: ['src/home/b.ts'], remove: ['src/home/old.ts'] }), api('B-001')]), []);
  assert.deepEqual(faults([ticket('A-001', { target_files: ['src/home/b.ts'] }), ticket('A-002', { depends_on: ['A-001'], remove: ['src/home/old.ts'] }), api('B-001')]), []);
});

test('B-08 a workflow that names the removed file is reported to the architect, not refused', () => {
  const workflows: string[] = [];
  assert.deepEqual(faults([ticket('A-001', { remove: ['src/home/old.ts'] }), api('B-001')], { readers: () => ['.github/workflows/x.yml'], workflows }), []);
  assert.deepEqual(workflows, ['A-001: .github/workflows/x.yml still names src/home/old.ts, which is removed here']);
});

test('B-10 is met by the number of the other issue, and quoted words are data', () => {
  assert.deepEqual(faults([ticket('A-001', { objective: 'Another issue, A-002, does the rest' }), ticket('A-002'), api('B-001')]), []);
  assert.deepEqual(faults([ticket('A-001', { objective: 'It answers "see the next issue" and "if needed"' }), api('B-001')]), []);
});

test('a reader is found by path, module, import, ref and link', () => {
  const repo = new Map<string, string | undefined>([
    ['ops/sync.py', ''], ['ops/other.py', 'from ops import sync'], ['ops/far.py', 'from . import sync'], ['.github/x.yml', 'run: python -m ops.sync check'], ['a.md', 'see `ops/sync.py`.'],
    ['docs/b.md', '[x](../ops/sync.py)'], ['ops/fine.py', 'sync = 1 # ops/sync.pyx, my_ops.sync2'], ['.spec-engine/s.md', 'ops/sync.py'], ['big.csv', undefined],
    ['wh/dbt_project.yml', 'model-paths: ["."]'], ['wh/m/old.sql', ''], ['wh/m/new.sql', "select 1 from {{ ref('old') }}"],
  ]);
  assert.deepEqual(findReaders('ops/sync.py', repo), ['.github/x.yml', 'a.md', 'docs/b.md', 'ops/far.py', 'ops/other.py']);
  assert.deepEqual(findReaders('wh/m/old.sql', repo), ['wh/m/new.sql']);
  const checks = new Map([['ops/sync.py', 'x'], ['ops/proof/x/links.py', 'OLD = "ops/sync.py"'], ['ops/proof/x/uses.py', 'from ops import sync'], ['.assembly/proof/a.md.patch', '-ops/sync.py']]);
  assert.deepEqual(findReaders('ops/sync.py', checks), ['ops/proof/x/uses.py']);
  assert.deepEqual(findReaders('docs', repo), []);
});

test('B-08 a removed file whose name has no slash and no dot is not found in every text', () => {
  const repo = new Map([['Makefile', 'all:'], ['a.md', 'an ordinary text'], ['b.md', '[build](Makefile)']]);
  assert.deepEqual(findReaders('Makefile', repo), ['b.md']);
});

test('B-17 the later issue names the earlier one it goes live with, of the same release, and not too many go together', () => {
  const found = (...list: BacklogTicket[]) => faults(list).filter((f) => f.startsWith('B-17'));
  assert.deepEqual(found(ticket('A-001'), ticket('A-002', { lands_with: ['A-001'] })), []);
  assert.match(found(ticket('A-001'), ticket('A-002', { lands_with: ['A-009'] })).join(), /unknown ticket: A-009/);
  assert.match(found(ticket('A-001'), ticket('A-002', { release: 2, lands_with: ['A-001'] })).join(), /another release/);
  const row = Array.from({ length: 6 }, (_, i) => ticket(`A-00${i + 1}`, i ? { lands_with: [`A-00${i}`] } : {}));
  assert.deepEqual([found(...row.slice(0, 5)).length, found(...row).length], [0, 1]);
});
