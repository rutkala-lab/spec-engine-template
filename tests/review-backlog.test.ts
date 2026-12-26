import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadDesign } from '../src/design.js';
import type { BacklogTicket } from '../src/import.js';
import { requirementIds, reviewBacklog, reviewNotes, type Backlog } from '../src/review/backlog.js';

const design = loadDesign(JSON.stringify({
  modules: [{ name: 'home', paths: ['src/home'], mayImport: [] }, { name: 'api', paths: ['src/api'], mayImport: [] }],
  uses: { table: ['orders'], tool: [], package: ['zod'], key: [], format: [] }, storedData: [],
}));
const ticket = (id: string, over: Partial<BacklogTicket> = {}): BacklogTicket => ({
  ticket_id: id, title: 't', objective: 'o', module: 'home', uses: [], read: [], requirements: ['WS-1'], depends_on: [],
  target_files: ['src/home/a.ts'], new_files: [],
  acceptance_criteria_gherkin: [{ id: `S-${id}-1`, given: 'g', when: 'w', then: 't', examples: [{ input: 'i', result: 'r' }] }], ...over,
});
const files = new Map([['src/home/a.ts', 100], ['src/api/a.ts', 100], ['src/home/big.ts', 70_000]]);
const backlog = (...tickets: BacklogTicket[]): Backlog => ({
  tickets, design, requirements: new Set(['WS-1']), baseline: new Set(['BI-1']), fileExists: (p) => files.has(p), size: (p) => files.get(p) ?? 0,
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
    'A: missing section: Goal',
    'B: file is outside module home: src/api/a.ts (belongs to api)',
    'B: package is not in the design: left-pad',
    'C: S-C-1 has no example',
  ]);
});

test('S-REV-104-2 a file created by a ticket it waits for passes, also through a third ticket', () => {
  const a = ticket('A', { target_files: ['src/home/n.ts'], new_files: ['src/home/n.ts'] });
  const b = ticket('B', { depends_on: ['A'] });
  assert.deepEqual(faults(backlog(a, b, ticket('C', { depends_on: ['B'], target_files: ['src/home/n.ts'] }))), []);
});

test('S-REV-104-3 a file nobody creates, or created by a ticket it does not wait for, is named', () => {
  assert.deepEqual(faults(backlog(ticket('A', { target_files: ['src/home/x.ts'] }))), ['A: file to change does not exist: src/home/x.ts']);
  const a = ticket('A', { target_files: ['src/home/n.ts'], new_files: ['src/home/n.ts'] });
  const found = faults(backlog(a, ticket('B', { target_files: ['src/home/n.ts'] })));
  assert.match(found.join('\n'), /B: src\/home\/n.ts is created by A, which this ticket does not wait for/);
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
  assert.deepEqual(faults(b), ['backlog: no ticket covers requirement WS-2']);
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
  assert.deepEqual(faults(backlog(a, b), 'B'), ['B: scenario id S-A-1 is also in A']);
  assert.deepEqual(faults(backlog(a), 'Q'), ['Q: is not in the backlog']);
});

test('order, unknown tickets and a circle of waiting are faults, not a crash', () => {
  const found = faults(backlog(ticket('A', { depends_on: ['B'] }), ticket('B', { depends_on: ['A', 'X'] }))).join('\n');
  assert.match(found, /A: stands before the ticket it waits for: B/);
  assert.match(found, /B: waits for an unknown ticket: X/);
});

test('S-REV-105-1 a ticket over a limit names the limit', () => {
  const s = ticket('A').acceptance_criteria_gherkin[0]!;
  const found = faults(backlog(ticket('A', {
    target_files: ['src/home/a.ts', ...[1, 2, 3, 4, 5].map((n) => `src/home/${n}.ts`)], new_files: [1, 2, 3, 4, 5].map((n) => `src/home/${n}.ts`),
    read: ['src/home/big.ts'], acceptance_criteria_gherkin: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ ...s, id: `S-${n}` })),
  })));
  assert.deepEqual(found, [
    'A: changed and new files: 6, the limit is 5', 'A: scenarios: 7, the limit is 6', 'A: bytes for the coder to read: 70100, the limit is 60000',
  ]);
});

test('S-REV-103-2 an unknown module is named', () => {
  assert.deepEqual(faults(backlog(ticket('A', { module: 'shop' }))), ['A: module is not in the design: shop']);
});

test('the templates pass their own review', () => {
  const { tickets } = JSON.parse(readFileSync('templates/backlog.json', 'utf8')) as { tickets: BacklogTicket[] };
  assert.deepEqual(faults({
    tickets, design: loadDesign(readFileSync('templates/design.json', 'utf8')), requirements: new Set(['FR-001']), baseline: new Set(),
    fileExists: (p) => p === 'src/basket/types.ts', size: () => 100,
  }), []);
});
