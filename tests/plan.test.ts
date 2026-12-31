import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BacklogTicket } from '../src/import.js';
import { buildWorkflow, clashes, grownTooLarge, missingTests, partOf, unfitTests, withoutCheck, pictureWorkflow } from '../src/round/workflow.js';
import { leftText } from '../src/round/text.js';
import { hierarchyText, linksOf, planOf, renderPlan, type PlanFacts } from '../src/plan.js';

const ticket = (id: string, files: string[], after: string[] = [], read: string[] = []): BacklogTicket => ({
  ticket_id: id, title: id, objective: id, release: 1, module: 'm', feature: 'f', uses: [], read, requirements: [], depends_on: after, target_files: files, new_files: [], started_by: [], remove: [], divide: [], acceptance_criteria_gherkin: [],
});
const facts = (over: Partial<PlanFacts> = {}): PlanFacts => ({ done: new Set(), first: [], agreed: () => false, ...over });
const rounds = (tickets: BacklogTicket[], over?: Partial<PlanFacts>) => planOf(tickets, facts(over)).rounds.map((r) => [r.write.join(' '), r.merge.join(' ')]);

test('S-PLN-101-1 a ticket is written after everything it needs', () => {
  assert.deepEqual(rounds([ticket('A', ['a']), ticket('B', ['b'], ['A']), ticket('C', ['c'], ['B'])]), [['A', 'A'], ['B', 'B'], ['C', 'C']]);
});

test('S-PLN-101-2 the same file is changed one after the other, with or without a link', () => {
  assert.deepEqual(rounds([ticket('A', ['x']), ticket('B', ['x'], ['A'])]), [['A', 'A'], ['B', 'B']]);
  assert.deepEqual(rounds([ticket('A', ['x']), ticket('B', ['x'])]), [['A', 'A'], ['B', 'B']]);
});

test('S-PLN-101-3 a file another ticket makes is waited for until its names are agreed', () => {
  const two = [ticket('A', ['a']), ticket('B', ['b'], ['A'], ['a'])];
  assert.deepEqual(rounds(two), [['A', 'A'], ['B', 'B']]);
  assert.deepEqual(rounds(two, { agreed: (p) => p === 'a' }), [['A', 'A'], ['B', 'B']]);
});

test('S-PLN-101-4 a finished ticket waits with the merge for one that is not written yet', () => {
  // C needs B to be live, and B has to wait for A, which changes the same file.
  assert.deepEqual(rounds([ticket('A', ['x']), ticket('B', ['x'], ['A']), ticket('C', ['c'], ['B'])]), [['A', 'A'], ['B', 'B'], ['C', 'C']]);
});

test('S-PLN-101-5 what was written on top of a waiting change goes live with it, even in a ring', () => {
  // X waits for A; Z changes the file of X without a link; A waits for Z and changes the file of Z: only all together.
  const plan = rounds([ticket('X', ['x'], ['A']), ticket('Z', ['x', 'z']), ticket('A', ['z', 'a'], ['Z'])]);
  assert.deepEqual(plan.flatMap((r) => r[0]!.split(' ')).sort(), ['A', 'X', 'Z']);
  assert.deepEqual(plan.flatMap((r) => r[1]!.split(' ').filter(Boolean)).sort(), ['A', 'X', 'Z']);
});

test('S-PLN-101-6 the store of the tests goes first, live tickets are left out', () => {
  const all = [ticket('S', ['s']), ticket('A', ['a'], ['S']), ticket('OLD', ['o']), ticket('B', ['b'], ['OLD'])];
  assert.deepEqual(rounds(all, { first: ['S'], done: new Set(['OLD']) }), [['S B', 'S B'], ['A', 'A']]);
  assert.deepEqual(linksOf(all, facts({ first: ['S'] })).map((l) => l.kind), ['first', 'order']);
});

test('S-PLN-101-7 a ring of tickets and an unknown one are refused', () => {
  assert.throws(() => planOf([ticket('A', ['a'], ['B']), ticket('B', ['b'], ['A'])], facts()), /wait for each other: A, B, A/);
  assert.throws(() => planOf([ticket('A', ['a'], ['Q'])], facts()), /A waits for Q/);
});

test('S-PLN-101-8 the plan is told in one table', () => {
  const text = renderPlan(planOf([ticket('A', ['x']), ticket('B', ['x'], ['A']), ticket('C', ['c'], ['A'])], facts()));
  assert.match(text, /^3 issues in 2 rounds\n/);
  assert.match(text, /\| 1 \| 1 \| 1 \|\n\| 2 \| 2 \| 2 \|/);
  assert.match(text, /1 fix only the order of going live, 0 wait for the names in a file, 1 change the same file/);
});

test('the plan says which issue waits for which and how many can be worked on at the same time', () => {
  const plan = planOf([ticket('A', ['x']), ticket('B', ['x'], ['A']), ticket('C', ['c'], ['A']), ticket('D', ['d'], ['B', 'C']), ticket('E', ['e'])], facts());
  assert.match(renderPlan(plan), /step by step: 2, 2, 1\. Most wait behind: A \(3\), B \(1\), C \(1\)/);
  const text = hierarchyText(plan, new Map([['A', 'the first | one']]), { A: 11, B: 12 });
  assert.match(text, /5 open issues in 3 steps\. 2 can be worked on at the same time now\.\n3 links join two issues that share no file\. Without them it would be 4 at the same time and 2 steps/);
  assert.match(text, /## Step 1\n\n.*\n.*\n\| #11 \| the first \\\| one \| 3 \|  \|\n\| E \| E \| 0 \|  \|\n/);
  assert.match(text, /\| D \| D \| 0 \| #12, C \|/);
});

test('S-PLN-010: the workflow of a backlog holds every issue once and may start the product\'s own runs', () => {
  const plan = planOf([ticket('A', ['x']), ticket('B', ['x'], ['A']), ticket('C', ['c'])], facts());
  const text = buildWorkflow('a'.repeat(40), plan, { A: 11, B: 12, C: 13 });
  const own = [...text.matchAll(/^ {6}issues: '(.*)'$/gm)].map((m) => m[1]);
  assert.deepEqual(own.at(-1)!.split(' ').sort(), ['11', '12', '13']);
  // A round waits for the round before, not for its going live; what goes live waits for its own round and the landing before.
  assert.match(text, /\n {2}round2:\n.*\n {4}needs: round1\n/);
  assert.match(text, /\n {2}live2:\n.*\n {4}needs: \[round2, live1\]\n[\s\S]*?round-land\.yml@/);
  assert.match(text, /\n {2}live0:\n {4}name: Go live 0\n {4}uses:/); // what an earlier run left written
  assert.equal(text.match(/sparing: true/g)!.length, 10);
  assert.equal(text.match(/round-land\.yml@[\s\S]*?issues: '[\d ]+'/g)!.length, 14); // every landing knows the issues of its run
  // A trial: only the first round, with the first issues, and what it wrote goes live.
  assert.match(text, /\n {2}round1:\n[\s\S]*?\n {6}first: \$\{\{ inputs\.first \}\}\n[\s\S]*?\n {2}live1:\n[\s\S]*?sparing: \$\{\{ inputs\.first == '' \}\}/);
  assert.equal(text.match(/first: \$\{\{/g)!.length, 1);
  const later = text.split(/\n(?= {2}\w+:\n)/).filter((j) => /^ {2}(round(?!1:)\d+|end):/.test(j));
  assert.equal(later.length, 13);
  for (const j of later) assert.match(j, /\n {4}if: .*inputs\.first == ''/);
  assert.match(text, /^ {2}actions: write/m);
  assert.match(text, /^run-name: \$\{\{ inputs\.first != '' && format\('Trial with the first \{0\} issues', inputs\.first\) \|\| 'Full run, 3 issues' \}\}$/m);
  assert.match(text, /GEMINI/);
  const paid = buildWorkflow('a'.repeat(40), plan, { A: 11, B: 12, C: 13 }, '3.12', true);
  assert.match(paid, /secrets:\n.*\n      CLAUDE_SIGN: \$\{\{ vars\.ANTHROPIC_FEDERATION_RULE_ID \}\}/);
  assert.doesNotMatch(paid, /GEMINI/);
  assert.throws(() => buildWorkflow('a'.repeat(40), plan, { A: 11 }), /is no issue yet/);
  assert.deepEqual(missingTests([{ ...ticket('A', ['ops/proof/app/a.py']), target_files: ['ops/proof/app/a.py'] }], new Set(), () => false), ['A: ops/proof/app/a.py']);
  const page = { ...ticket('A', ['docs/a.md']), target_files: ['docs/a.md'] };
  assert.deepEqual([missingTests([page], new Set(), () => false), missingTests([page], new Set(), (p) => p === '.assembly/proof/docs/a.md.patch.A')], [['A: docs/a.md'], []]);
});

test('an issue with scenarios and no check is named before the run, a divided one is not', () => {
  const scenario = { id: 'S-1', given: 'g', when: 'w', then: 't', examples: [] };
  const bare = { ...ticket('A', ['a.py']), acceptance_criteria_gherkin: [scenario] };
  assert.deepEqual(withoutCheck([bare, { ...bare, ticket_id: 'B', target_files: ['b.py', 'ops/proof/app/b.py'] }, { ...bare, ticket_id: 'C', divide: ['a.py'] }, ticket('D', ['d.md'])]), ['A']);
});

test('the picture starts with every run of the backlog, in the product itself, and is given no key', () => {
  const text = pictureWorkflow('a'.repeat(40));
  const name = /^name: (.*)$/m.exec(buildWorkflow('a'.repeat(40), planOf([ticket('A', ['x'])], facts()), { A: 11 }))![1];
  assert.ok(text.includes(`workflows: ['${name}']`) && text.includes(`picture.yml@${'a'.repeat(40)} `));
  assert.doesNotMatch(text, /secrets|schedule/);
  assert.throws(() => pictureWorkflow('main'), /full commit/);
});

test('S-PLN-025 a part of a backlog holds the named issues or modules and everything they wait for, and names what is left out', () => {
  const m = (t: BacklogTicket, module: string) => ({ ...t, module });
  const all = [m(ticket('A', ['a']), 'core'), m(ticket('B', ['b'], ['A']), 'core'), m(ticket('C', ['c'], ['B']), 'shop'), m(ticket('D', ['d']), 'shop'), m(ticket('E', ['e'], ['C']), 'mail')];
  const ids = (names?: string[], live: string[] = []) => partOf(all, names, new Set(live)).map((t) => t.ticket_id);
  assert.deepEqual(ids(), ['A', 'B', 'C', 'D', 'E']);
  assert.deepEqual(ids(['C']), ['A', 'B', 'C'], 'also what stands two steps before it');
  assert.deepEqual(ids(['shop']), ['A', 'B', 'C', 'D']);
  assert.deepEqual(ids(['shop'], ['B']), ['C', 'D'], 'nothing behind what is live');
  assert.throws(() => ids(['B', 'X']), /no issue and no module of the backlog: X/);
  const plan = planOf(all, facts({ done: new Set(['D', 'E']) }));
  const numbers = { A: 11, B: 12, C: 13, D: 14 };
  const text = buildWorkflow('a'.repeat(40), plan, numbers, undefined, true, ['D', 'E']);
  assert.match(text, /\|\| 'Part of the backlog, 3 of 5 open issues' \}\}/);
  assert.match(text, /# Not in this part, 2 open issues: #14 E\n/);
  assert.match(text, /name: Every issue of this part is closed[\s\S]*issues: '11 12 13'\n {6}left-out: '#14 E'\n/);
  assert.doesNotMatch(buildWorkflow('a'.repeat(40), plan, numbers), /left-out|Not in this part/);
  assert.match(hierarchyText(plan, new Map([['D', 'the cart']]), numbers, ['D', 'E']), /## Not in this part\n\n2 open issues .*\n\n- #14 the cart\n- E\n$/);
  assert.match(renderPlan(plan, ['D', 'E']), /Not in this part, 2 open issues: D, E$/);
  assert.match(leftText(3, [], ['#14', 'E']).join('\n'), /3 issues are closed, 0 are open.*2 more issues were not in it[\s\S]*- #14\n- E/);
});

test('S-PLN-011: a trial run of some issues counts the rest of the backlog as done', () => {
  const plan = planOf([ticket('A', ['a']), ticket('B', ['b'], ['A']), ticket('C', ['c'], ['A'])], facts({ done: new Set(['A', 'C']) }));
  assert.deepEqual(plan.rounds.map((r) => r.write), [['B']]);
});

test('a check no answer can pass is refused before the run', () => {
  const check = 'ops/proof/app/a.py';
  const scenario = { id: 'S-A-1', examples: [{ result: '172 entries, 0 refused' }] } as unknown as BacklogTicket['acceptance_criteria_gherkin'][number];
  const a = { ...ticket('A', [check, 'app/a.py']), target_files: [check, 'app/a.py'], acceptance_criteria_gherkin: [scenario] };
  const b = ticket('B', ['app/list.csv']);
  const faults = (text: string, tickets = [a, b], done: string[] = []) => unfitTests(tickets, new Set(done), (p) => p === `.assembly/proof/${check}`, () => text);
  const none = { lacks: [], early: [] };
  assert.deepEqual(faults('found("172 entries,  0 refused")'), none);
  assert.deepEqual(faults('found(entries, refused)'), { lacks: ['A: the check of S-A-1 does not hold the result: 172 entries, 0 refused'], early: [] });
  const reads = '"172 entries, 0 refused" open("app/list.csv") "app/a.py"';
  assert.deepEqual(faults(reads), { lacks: [], early: ['A: ops/proof/app/a.py names app/list.csv, which only B writes later'] }); // eight files of divided issues, 29 Dec 2026
  assert.deepEqual(faults(reads, [{ ...a, depends_on: ['B'] }, b]), none);
  assert.deepEqual(faults('', [a, b], ['A']), none);
  const all: Record<string, string> = { [`.assembly/proof/${check}`]: '"172 entries, 0 refused"\nfrom ops.proof import world\n', 'ops/proof/world.py': 'open("app/list.csv")' };
  assert.deepEqual(unfitTests([a, b], new Set(), (p) => p in all, (p) => all[p]!).early, ['A: ops/proof/app/a.py names app/list.csv, which only B writes later'], 'a helper counts as the check');
});

test('the run does not start while an issue grew over a limit of size', () => {
  const a = { ...ticket('A', ['app/a.py', 'ops/proof/app/a.py']), read: ['app/big.py'] };
  const files: Record<string, string> = { 'app/big.py': 'x'.repeat(59_000), '.assembly/proof/ops/proof/app/a.py': 'short' };
  const has = (p: string) => Object.keys(files).some((f) => f === p || f.startsWith(`${p}/`));
  const faults = (done: string[] = [], generated: string[] = []) => grownTooLarge([a], new Set(done), generated, has, (p) => files[p]!, (p) => files[p]?.length ?? 0);
  assert.deepEqual(faults(), []);
  files['app/a.py'] = 'y'.repeat(1_001);
  assert.match(faults().join(), /^A: T-03 .*60001/);
  assert.deepEqual(faults(['A']), []);
  assert.deepEqual(faults([], ['app/big.py']), [], 'a file only a tool writes costs the coder nothing');
  files['.assembly/proof/ops/proof/app/a.py'] = 'z'.repeat(7_000);
  assert.match(faults([], ['app/big.py']).join(), /^A: C-04 /);
  files['.assembly/solved/A/app/a.py'] = 'answer';
  assert.deepEqual(faults(), [], 'an issue with its answer asks nobody');
});

test('two ready answers of the same file need an order, and the later one keeps what the earlier one adds', () => {
  const files: Record<string, string> = { 'app/x.py': 'one\ntwo\n', '.assembly/solved/A/app/x.py': 'one\ntwo\nthree\n', '.assembly/solved/B/app/x.py': 'one\ntwo\nfour\n' };
  const found = (tickets: BacklogTicket[], done: string[] = []) => clashes(tickets, new Set(done), (p) => p in files, (p) => files[p]!);
  const a = ticket('A', ['app/x.py']);
  assert.deepEqual(found([a, ticket('B', ['app/x.py'])]), { unordered: ['app/x.py: A and B, and no link says which comes first'], lost: [] });
  const ordered = [a, ticket('C', ['app/c.py'], ['A']), ticket('B', ['app/x.py'], ['C'])];
  assert.deepEqual(found(ordered), { unordered: [], lost: ['app/x.py: B comes after A and lacks 1 of its new lines, the first is: three'] });
  assert.deepEqual(found([...ordered].reverse()), found(ordered), 'the order of the list does not matter');
  assert.deepEqual(found(ordered, ['A']), { unordered: [], lost: [] });
  const onto = (old: string) => clashes(ordered, new Set(), (p) => p in files, (p) => files[p]!, () => old).lost.length;
  assert.equal(onto('one\ntwo\n'), 1, 'both add at the same place');
  files['.assembly/solved/B/app/x.py'] = 'zero\none\ntwo\n';
  assert.equal(onto('one\ntwo\n'), 0, 'the line takes both changes');
  files['.assembly/solved/B/app/x.py'] = 'one\nthree\nfour\n';
  assert.deepEqual(found(ordered), { unordered: [], lost: [] });
});

test('S-PLN-026 issues that go live as one stand in one part and in one group of the plan', () => {
  const with_ = (t: BacklogTicket, ...ids: string[]) => ({ ...t, lands_with: ids });
  const list = [ticket('A', ['a']), ticket('N', ['n']), with_(ticket('B', ['b'], ['N']), 'A'), ticket('C', ['c'], ['A'])];
  assert.deepEqual(partOf(list, ['A']).map((t) => t.ticket_id), ['A', 'N', 'B'], 'its partner comes along, with what that one needs');
  assert.deepEqual(partOf(list, ['A'], new Set(['B'])).map((t) => t.ticket_id), ['A']);
  // A and C are written in the first two rounds, but A goes live only with B.
  const plan = planOf([...list.slice(0, 2), with_(ticket('B', ['b'], ['N']), 'A'), list[3]!], facts());
  assert.deepEqual(plan.rounds.map((r) => r.merge.join(' ')), ['N', 'A B C']);
  assert.match(hierarchyText(plan, new Map(), { A: 11, B: 12 }), /Tested and live as one: #11, #12\./);
  assert.match(renderPlan(plan), /Tested and live as one: A, B/);
});
