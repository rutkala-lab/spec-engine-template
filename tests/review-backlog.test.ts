import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadDesign } from '../src/design.js';
import type { BacklogTicket } from '../src/import.js';
import { reviewBacklog, reviewNotes, type Backlog } from '../src/review/backlog.js';
import { readReleases } from '../src/review/releases.js';
import { readTree, renderTree, requirementIds } from '../src/review/tree.js';

const design = loadDesign(JSON.stringify({
  modules: [{ name: 'home', paths: ['src/home'], mayImport: [] }, { name: 'api', paths: ['src/api'], mayImport: [] }],
  uses: { table: ['orders'], tool: [], package: ['zod'], key: [], format: [] }, storedData: [], generated: [],
}));
const tree = readTree('## Functions\n### Core: home\n#### Feature: list\n- WS-1 show it\n### Module: api\n#### Feature: read\n- WS-3 read it\n  Status: built\n#### Feature: write\n- WS-4 write it\n## Security\n- WS-5 keep it safe\n');
const ticket = (id: string, over: Partial<BacklogTicket> = {}): BacklogTicket => ({
  ticket_id: id, title: 't', objective: 'o', release: 1, module: 'home', feature: 'list', uses: [], read: [], requirements: ['WS-1'], depends_on: [],
  target_files: ['src/home/a.ts'], new_files: [], started_by: [], remove: [], divide: [],
  acceptance_criteria_gherkin: [{ id: `S-${id}-1`, given: 'g', when: 'w', then: 't', examples: [{ input: 'i', result: 'r' }] }], ...over,
});
const files = new Map([['src/home/a.ts', 100], ['src/api/a.ts', 100], ['src/home/big.ts', 70_000]]);
const backlog = (...tickets: BacklogTicket[]): Backlog => ({
  tickets, design, tree, requirements: new Set(['WS-1']), baseline: new Set(['BI-1']), fileExists: (p) => files.has(p), size: (p) => files.get(p) ?? 0, readers: () => [],
});
const faults = (b: Backlog, only?: string) => reviewBacklog(b, only).map((f) => `${f.ticket}: ${f.fault}`);

test('a clean backlog has no fault', () => {
  assert.deepEqual(faults(backlog(ticket('A'), ticket('B', { depends_on: ['A'] }))), []);
});

test('S-REV-104-1 every fault is listed with its ticket', () => {
  const s = ticket('C').acceptance_criteria_gherkin[0]!;
  const found = faults(backlog(
    ticket('A', { objective: '' }),
    ticket('B', { target_files: ['src/api/a.ts'], uses: ['package: left-pad', 'table: orders'] }),
    ticket('C', { acceptance_criteria_gherkin: [{ ...s, examples: [] }] }),
  ));
  assert.deepEqual(found, [
    'A: F-01 missing section: Goal',
    'B: A-02 file is outside module home: src/api/a.ts (belongs to api)',
    'B: A-03 package is not in the design: left-pad',
    'C: F-10 S-C-1 has no example',
  ]);
});

test('S-REV-104-2 a file created by a ticket it waits for passes, also through a third ticket', () => {
  const a = ticket('A', { target_files: ['src/home/n.ts'], new_files: ['src/home/n.ts'], started_by: ['by hand: x'] });
  const b = ticket('B', { depends_on: ['A'] });
  assert.deepEqual(faults(backlog(a, b, ticket('C', { depends_on: ['B'], target_files: ['src/home/n.ts'] }))), []);
});

test('S-REV-104-3 a file nobody creates, or created by a ticket it does not wait for, is named', () => {
  assert.deepEqual(faults(backlog(ticket('A', { target_files: ['src/home/x.ts'] }))), ['A: F-05 file to change does not exist: src/home/x.ts']);
  const a = ticket('A', { target_files: ['src/home/n.ts'], new_files: ['src/home/n.ts'], started_by: ['by hand: x'] });
  const found = faults(backlog(a, ticket('B', { target_files: ['src/home/n.ts'] })));
  assert.match(found.join('\n'), /B: B-07 src\/home\/n.ts is created by A, which this ticket does not wait for/);
  assert.match(faults(backlog(a, { ...a, ticket_id: 'B' })).join('\n'), /n.ts is also created by/);
});

test('S-REV-104-4 a note without an answer fails, and a false quote is named', () => {
  const t = [ticket('A')];
  assert.match(reviewNotes('- A | "o" | two readings', t)[0]!.fault, /without an answer: two readings/);
  assert.match(reviewNotes('- A | "never written" | wrong', t)[0]!.fault, /quoted words are not in the ticket/);
  assert.match(reviewNotes('- Z | "o" | wrong', t)[0]!.fault, /no such ticket/);
  assert.deepEqual(reviewNotes('- A | "o" | two readings\n  Answer: added an example', t), []);
  assert.deepEqual(reviewNotes('- none', t), []);
  assert.match(reviewNotes('', t)[0]!.fault, /AI reading is missing/);
  assert.match(reviewNotes(readFileSync('templates/backlog-notes.md', 'utf8'), t)[0]!.fault, /AI reading is missing/);
});

test('S-REV-104-5 a requirement no ticket covers is named', () => {
  const b = { ...backlog(ticket('A')), requirements: new Set(['WS-1', 'WS-2']) };
  assert.deepEqual(faults(b), ['backlog: B-06 no ticket covers requirement WS-2']);
  assert.deepEqual(requirementIds('- `FR-001`: a\n**BI-64 Cards** as in BI-9\n### WS-92 x\n| LFR-3 | y |\ntext BI-1'), ['FR-001', 'BI-64', 'WS-92', 'LFR-3']);
});

test('a ticket with a fault in its text still gets every other fault', () => {
  const s = ticket('A').acceptance_criteria_gherkin[0]!;
  const found = faults(backlog(ticket('A', { objective: '', requirements: ['WS-1', 'WS-9'], target_files: ['src/home/x.ts'], uses: ['package: left-pad'], acceptance_criteria_gherkin: [{ ...s, examples: [] }] }))).join('\n');
  for (const f of ['missing section: Goal', 'S-A-1 has no example', 'WS-9', 'src/home/x.ts', 'left-pad']) assert.ok(found.includes(f), `${f} in:\n${found}`);
});

test('what exists already may be named by a ticket and needs none', () => {
  assert.deepEqual(faults(backlog(ticket('A', { requirements: ['WS-1', 'BI-1'] }))), []);
});

test('S-REV-104-6 one later ticket is reviewed against the whole backlog', () => {
  const a = ticket('A', { objective: '' });
  const b = ticket('B', { acceptance_criteria_gherkin: ticket('A').acceptance_criteria_gherkin });
  assert.deepEqual(faults(backlog(a, b), 'B'), ['B: F-11 scenario id S-A-1 is also in A']);
  assert.deepEqual(faults(backlog(a), 'Q'), ['Q: B-02 is not in the backlog']);
});

test('order, unknown tickets and a circle of waiting are faults, not a crash', () => {
  const found = faults(backlog(ticket('A', { depends_on: ['B'] }), ticket('B', { depends_on: ['A', 'X'] }))).join('\n');
  assert.match(found, /A: B-02 stands before the ticket it waits for: B/);
  assert.match(found, /B: B-02 waits for an unknown ticket: X/);
});

test('S-REV-105-1 a ticket over a limit names the limit', () => {
  const s = ticket('A').acceptance_criteria_gherkin[0]!;
  const found = faults(backlog(ticket('A', {
    target_files: ['src/home/a.ts', ...[1, 2, 3, 4, 5].map((n) => `src/home/${n}.ts`)], new_files: [1, 2, 3, 4, 5].map((n) => `src/home/${n}.ts`), started_by: ['src/home/a.ts'],
    read: ['src/home/big.ts'], acceptance_criteria_gherkin: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ ...s, id: `S-${n}` })),
  })));
  assert.deepEqual(found, [
    'A: T-01 files the coder writes: 6, the limit is 2', 'A: T-02 scenarios of an issue with two files: 7, the limit is 2', 'A: T-03 bytes for the coder to read: 70100, the limit is 60000',
  ]);
});

test('S-REV-103-2 an unknown module is named', () => {
  assert.deepEqual(faults(backlog(ticket('A', { module: 'shop' }))), ['A: B-03 module is not in the specification: shop', 'A: A-01 module is not in the design: shop']);
});

test('the templates pass their own review', () => {
  const { tickets } = JSON.parse(readFileSync('templates/backlog.json', 'utf8')) as { tickets: BacklogTicket[] };
  assert.deepEqual(faults({
    tickets, design: loadDesign(readFileSync('templates/design.json', 'utf8')),
    tree: readTree('## Functions\n### Core: shared\n#### Feature: x\n- FR-9 a\n### Module: basket\n#### Feature: add a product\n- FR-001 a\n'), requirements: new Set(['FR-001']), baseline: new Set(),
    fileExists: (p) => p === 'src/basket/types.ts', size: () => 100, readers: () => [],
  }), []);
});

const api = (id: string, over: Partial<BacklogTicket> = {}) => ticket(id, { module: 'api', feature: 'write', requirements: ['WS-4'], target_files: ['src/api/a.ts'], ...over });
const whole = (...tickets: BacklogTicket[]) => ({ ...backlog(...tickets), requirements: new Set(['WS-1', 'WS-3', 'WS-4']) });

test('a ticket hangs where its requirement hangs: same module, same feature', () => {
  assert.deepEqual(faults(whole(ticket('A'), api('B'))), [], 'WS-3 is built and needs no ticket');
  assert.deepEqual(faults(whole(ticket('A', { requirements: ['WS-1', 'WS-4'] }), api('B'))), ['A: B-03 WS-4 belongs to api, write']);
  assert.deepEqual(faults(whole(ticket('A'), api('B', { feature: 'read' }))), ['B: B-03 WS-4 belongs to api, write']);
  assert.deepEqual(faults(whole(ticket('A'), api('B', { feature: 'delete' }))), ['B: B-03 module api has no feature "delete"', 'B: B-03 WS-4 belongs to api, write']);
  assert.deepEqual(faults({ ...whole(ticket('A', { requirements: ['WS-1', 'WS-5'] }), api('B')), requirements: new Set(['WS-1', 'WS-4', 'WS-5']) }), [], 'a requirement on the whole product');
});

test('several specification files give one tree', () => {
  const file = (m: string, r: string) => `# Spec\n## Functions\n### Module: ${m}\n#### Feature: f\n- ${r} a\n`;
  assert.deepEqual(readTree(file('a', 'X-1') + file('b', 'X-2')).modules.map((m) => [m.name, m.features[0]!.requirements]), [['a', ['X-1']], ['b', ['X-2']]]);
});

test('core before modules inside a release, and it never waits for a module', () => {
  assert.deepEqual(faults(whole(api('B'), ticket('A'))), ['A: B-05 core stands after module ticket B of the same release']);
  assert.deepEqual(faults(whole(api('B'), ticket('A', { release: 2 }))), []);
  assert.deepEqual(faults(whole(api('B'), ticket('A', { release: 2, depends_on: ['B'] }))), [], 'an earlier release is there already');
  assert.deepEqual(faults(whole(api('B'), ticket('A', { depends_on: ['B'] }))), ['A: B-05 core stands after module ticket B of the same release', 'A: B-05 core waits for module ticket B']);
  assert.deepEqual(faults(whole(ticket('A', { release: 2 }), api('B'))), ['B: B-04 release 1 stands after release 2']);
});

test('the design has the modules of the specification, and its core depends on no module', () => {
  const other = loadDesign(JSON.stringify({ modules: [{ name: 'home', paths: ['src/home'], mayImport: ['shop'] }, { name: 'shop', paths: ['src/api'], mayImport: [] }], uses: { table: [], tool: [], package: [], key: [], format: [] }, storedData: [], generated: [] }));
  assert.deepEqual(faults({ ...backlog(ticket('A')), design: other }), [
    'design: B-11 module of the specification is not in the design: api', 'design: B-05 core home may not depend on module shop', 'design: B-11 module of the design is not in the specification: shop',
  ]);
});

test('a large backlog is written one release at a time, and no requirement is lost between two of them', () => {
  const b = (written: number, later: Record<string, string[]>, ...tickets: BacklogTicket[]) => ({ ...backlog(...tickets), requirements: new Set(['WS-1', 'WS-3', 'WS-4', 'WS-5']), releases: readReleases(JSON.stringify({ written, later })) });
  const one = ticket('A');
  assert.deepEqual(faults(b(1, { 2: ['WS-4'], 3: ['WS-5'] }, one)), []);
  assert.deepEqual(faults(b(1, { 2: ['WS-4'] }, one)), ['backlog: B-06 no ticket covers requirement WS-5']);
  assert.deepEqual(faults(b(1, { 2: ['WS-1', 'WS-4', 'WS-5'] }, one)), [], 'the rest of WS-1 comes with release 2');
  assert.deepEqual(faults(b(1, { 2: ['WS-4', 'WS-5'], 3: ['WS-4', 'WS-3', 'WS-9'] }, one)), ['releases: B-06 WS-4 stands there twice', 'releases: B-06 WS-3 is built already', 'releases: B-06 WS-9 is not in the specification']);
  assert.deepEqual(faults(b(2, { 3: ['WS-4', 'WS-5'] }, one)), ['backlog: B-04 release 2 has no issue']);
  assert.deepEqual(faults(b(1, { 3: ['WS-4', 'WS-5'] }, one, ticket('B', { release: 2 }))), ['B: B-04 it is of release 2, and releases.json says the issues are written up to release 1']);
  assert.throws(() => readReleases('{"written":2,"later":{"2":["WS-4"]}}'), /release 2 is not a later one/);
  assert.throws(() => readReleases('{"written":1}'), /later names/);
  const text = renderTree(tree, [one], readReleases('{"written":1,"later":{"2":["WS-1","WS-4"]}}'));
  assert.match(text, /A t \(release 1\)\n {4}- more issues are written with release 2/);
  assert.match(text, /WS-4 write it\n {4}- issues are written with release 2/);
  assert.match(text, /WS-5.*\n {4}- NO ISSUE/);
});

test('the tree for the owner shows every requirement with its issues, and what has none', () => {
  const text = renderTree(tree, [ticket('A', { title: 'Show the list' })]);
  assert.match(text, /## Core: home\n- \*\*list\*\*\n {2}- WS-1 show it\n {4}- A Show the list \(release 1\)/);
  assert.match(text, /WS-3 read it \[built\]\n {4}- no issue, it is built/);
  assert.match(text, /WS-4 write it\n {4}- NO ISSUE/);
  assert.match(text, /Requirements on the whole product\n.*\n {2}- WS-5/);
});

test('a file too large for the limit can be divided, and nothing else gets round the limit', () => {
  const big = { target_files: ['src/home/big.ts', 'src/home/part.ts'], new_files: ['src/home/part.ts'], started_by: ['src/home/big.ts'] };
  assert.deepEqual(faults(backlog(ticket('A', { ...big, divide: ['src/home/big.ts'] }))), []);
  assert.deepEqual(faults(backlog(ticket('A', big))), ['A: T-03 bytes for the coder to read: 70000, the limit is 60000']);
  assert.match(faults(backlog(ticket('A', { target_files: ['src/home/big.ts'], divide: ['src/home/big.ts'] }))).join(), /creates at least one new file/);
  assert.match(faults(backlog(ticket('A', { ...big, divide: ['src/home/a.ts'] }))).join(), /file to divide is not among the files to change: src\/home\/a.ts/);
  assert.match(faults(backlog(ticket('A', { ...big, read: ['src/home/big2.ts'], divide: ['src/home/big.ts', 'src/home/a.ts'] }))).join(), /a ticket divides one file/);
});

test('files only a tool writes count against no limit', () => {
  const b = backlog(ticket('A', { target_files: ['src/home/a.ts', 'src/home/big.ts'] }));
  assert.deepEqual(faults({ ...b, design: { ...design, generated: ['src/home/big.ts'] } }), []);
});

test('a ticket may remove files and folders of its module, and they count against no limit', () => {
  const there = (b: Backlog): Backlog => ({ ...b, fileExists: (p) => files.has(p) || p === 'src/home/old' || p.startsWith('src/home/old/') || p === 'src/api' });
  const removes = (over: Partial<BacklogTicket>) => ticket('A', { target_files: [], remove: ['src/home/old'], ...over });
  assert.deepEqual(faults(there(backlog(removes({})))), []);
  assert.match(faults(there(backlog(removes({ remove: ['src/home/gone'] })))).join(), /file to remove does not exist: src\/home\/gone/);
  assert.match(faults(there(backlog(removes({ remove: ['src/api'] })))).join(), /outside module home: src\/api/);
  assert.match(faults(there(backlog(removes({ read: ['src/home/old/x.ts'] })))).join(), /src\/home\/old\/x.ts is removed with src\/home\/old and also used/);
  assert.match(faults(there(backlog(removes({}), ticket('B', { read: ['src/home/old/x.ts'] })))).join(), /B: B-07 src\/home\/old\/x.ts is removed by A, and neither waits/);
  assert.match(faults(there(backlog(removes({}), ticket('B', { read: ['src/home/old/x.ts'], depends_on: ['A'] })))).join(), /B: F-05 file to read does not exist/);
});

test('a finished ticket is not compared with the repository, and its files count for the others', () => {
  const a = ticket('A', { target_files: ['src/home/n.ts', 'src/home/gone.ts'], new_files: ['src/home/n.ts'], started_by: ['by hand: x'], remove: ['src/home/old'], read: ['src/home/big.ts'] });
  const later = [ticket('B', { target_files: ['src/home/n.ts'] }), ticket('C', { read: ['src/home/old/x.ts'] })];
  const merged = (...more: [string, number][]): Backlog => {
    const now = new Map([...files, ['src/home/n.ts', 100], ...more]);
    return { ...backlog(a, ...later), fileExists: (p) => now.has(p), size: (p) => now.get(p) ?? 0, readers: () => ['src/api/a.ts'], finished: new Set(['A']) };
  };
  assert.deepEqual(faults(merged()), ['C: F-05 file to read does not exist: src/home/old/x.ts']);
  assert.deepEqual(faults(merged(['src/home/old/x.ts', 100])), [], 'made again after it was removed');
  assert.match(faults({ ...merged(), finished: new Set() }).join('\n'), /A: F-06 new file already exists: src\/home\/n.ts/);
  const again = { ...merged(), tickets: [a, ticket('D', { target_files: ['src/home/n.ts'], new_files: ['src/home/n.ts'], started_by: ['by hand: x'], depends_on: ['A'] })] };
  assert.deepEqual(faults(again), ['D: F-06 new file already exists: src/home/n.ts']);
});

test('what a finished ticket should have cleaned up is still named', () => {
  const a = ticket('A');
  const b = ticket('B', { depends_on: ['A'], target_files: [], remove: ['src/home/big.ts'] });
  const there = { ...backlog(a, b), readers: () => ['src/home/a.ts'] };
  assert.deepEqual(faults(there), []);
  assert.deepEqual(faults({ ...there, finished: new Set(['A']) }), ['B: B-08 src/home/a.ts still names src/home/big.ts, which is removed here']);
});

test('an issue is as small as the limits say: one file with three scenarios, or two files with two', () => {
  const s = ticket('A').acceptance_criteria_gherkin[0]!;
  const size = (made: string[], n: number, over: Partial<BacklogTicket> = {}, b: Partial<Backlog> = {}) => faults({ ...backlog(ticket('A', {
    target_files: ['src/home/a.ts', ...made], new_files: made, started_by: made.length ? ['src/home/a.ts'] : [],
    acceptance_criteria_gherkin: Array.from({ length: n }, (_, i) => ({ ...s, id: `S-${i}` })), ...over,
  })), ...b }).filter((f) => / T-/.test(f));
  assert.deepEqual(size([], 3), []);
  assert.deepEqual(size([], 4), ['A: T-02 scenarios: 4, the limit is 3']);
  assert.deepEqual(size(['src/home/b.ts'], 2), []);
  assert.deepEqual(size(['src/home/b.ts'], 3), ['A: T-02 scenarios of an issue with two files: 3, the limit is 2']);
  assert.deepEqual(size(['src/home/b.ts', 'src/home/c.ts'], 1), ['A: T-01 files the coder writes: 3, the limit is 2']);
  assert.deepEqual(size(['src/home/b.ts'], 3, { divide: ['src/home/a.ts'] }), [], 'moving code is not writing it');
  assert.deepEqual(size(['src/home/b.csv', 'src/home/c.md'], 3), [], 'no coder writes a table or a document');
  const list = { fileExists: (p: string) => files.has(p) || p === '.assembly/proof/src/home/b.yml.A' };
  assert.deepEqual(size(['src/home/b.yml'], 3, {}, list), [], 'the architect wrote that list');
  assert.deepEqual(size(['src/home/b.ts', 'src/home/c.ts'], 7, {}, { answered: new Set(['A']) }), [], 'its code is written already');
});
