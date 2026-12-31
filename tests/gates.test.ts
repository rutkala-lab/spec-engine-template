import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkContent, checkOwner, checkReading, sourceCount, type Facts } from '../src/gates/content.js';
import { main } from '../src/gates/main.js';
import { checkOrder, generalApproval, openBacklog, seal, type State } from '../src/gates/steps.js';
import { reviewLookCheck, reviewOwnerCheck } from '../src/review/owner-check.js';
import { quotesReport } from '../src/review/quotes.js';
import { readResearch } from '../src/review/research.js';
import { loadSets } from '../src/review/elements.js';

const MESSAGE = 'https://claude.ai/code/project/chan_1?thread=cmsg_1';
const RESEARCH = ['product', 'practice', 'standard', 'layout'].map((t, i) => `- R-${i + 1} | loading | ${t} | "words" | https://example.com | 2026-12-26`).join('\n');
const FINDINGS = readResearch(RESEARCH, ['loading']).findings;
const RUN = 'https://github.com/o/r/actions/runs/1';
const SKELETON = readFileSync('.spec-engine/01_SRS_ISO29148.md', 'utf8');
/** The skeleton with every place filled in. */
const spec = (functions: string) => SKELETON.replace(/<!--[\s\S]*?-->/g, '').replace(/(### 3\.2 Functions\s+)\[UNRESOLVED\]/, (_, h: string) => h + functions).replaceAll('[UNRESOLVED]', 'text');
const ONCE = '#### Core: loading\n##### Feature: load\n- WS-1 Load once\n  Status: change\n  Source: issue #7, R-2\n';
const DOCS: Record<string, string> = {
  'input.md': '- src | the loader\n- README.md | says what it is for\n- #7 | loads twice\n',
  'initial-spec.md': '## Module: loading\nLoads files.\nSource: existing src, issue #7\n',
  'research.md': RESEARCH,
  'quotes.md': quotesReport(FINDINGS, { faults: [], notChecked: ['R-3: 403: https://example.com'] }, RUN),
  'research-check.md': 'Research by: https://claude.ai/code/session_1\nRead by: https://claude.ai/code/session_2\n- R-1, R-2, R-3 | holds | read the page\n- R-4 | not checked | the page is closed\n',
  'questions.md': '- none\n',
  '01_SRS.md': spec(ONCE),
};

function product(): { run(...args: string[]): number; write(file: string, text: string): void; state(): State; git(...args: string[]): void } {
  const repo = mkdtempSync(join(tmpdir(), 'gates-'));
  const git = (...a: string[]) => void execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { stdio: 'ignore' });
  mkdirSync(join(repo, 'src'));
  mkdirSync(join(repo, 'spec'));
  writeFileSync(join(repo, 'src/load.ts'), '');
  writeFileSync(join(repo, 'README.md'), '');
  writeFileSync(join(repo, 'spec/issues.txt'), '7\n');
  for (const f of ['research-check.md', 'quotes.md']) writeFileSync(join(repo, 'spec', f), DOCS[f]!);
  writeFileSync(join(repo, 'spec/state.json'), JSON.stringify({ change_id: 'x', kind: 'existing', steps: {} }));
  git('init', '-b', 'main');
  git('add', '-A');
  git('commit', '-m', 'start');
  return {
    run: (...a) => main([...a, '--repo', repo, '--change', 'spec', '--issues', join(repo, 'spec/issues.txt')]),
    write: (f, t) => writeFileSync(join(repo, 'spec', f), t),
    state: () => JSON.parse(readFileSync(join(repo, 'spec/state.json'), 'utf8')) as State,
    git,
  };
}

test('steps close in order; research before the initial specification is refused', () => {
  const p = product();
  p.write('input.md', DOCS['input.md']!);
  assert.equal(p.run('close', 'input'), 0);
  p.write('research.md', DOCS['research.md']!);
  assert.equal(p.run('check'), 1);
  assert.equal(p.run('close', 'research'), 1);
  assert.deepEqual(Object.keys(p.state().steps), ['input']);
});

test('the specification needs the words of the owner, and a later change to an earlier step opens it again', () => {
  const p = product();
  for (const [step, file] of [['input', 'input.md'], ['initial', 'initial-spec.md'], ['research', 'research.md'], ['questions', 'questions.md']] as const) {
    p.write(file, DOCS[file]!);
    assert.equal(p.run('close', step), 0, step);
  }
  p.write('01_SRS.md', DOCS['01_SRS.md']!);
  assert.equal(p.run('close', 'specification'), 1);
  assert.equal(p.run('close', 'specification', '--words', 'I accept', '--link', MESSAGE, '--date', '2026-12-26'), 0);
  assert.equal(p.run('check'), 0);
  p.write('initial-spec.md', `${DOCS['initial-spec.md']}\nOne more sentence.\n`);
  assert.equal(p.run('check'), 1);
  assert.equal(p.run('close', 'initial'), 1, 'later files exist while the step is open again');
});

test('one pull request closes one step', () => {
  const p = product();
  p.write('input.md', DOCS['input.md']!);
  p.run('close', 'input');
  assert.equal(p.run('check', '--base', 'main'), 0);
  p.write('initial-spec.md', DOCS['initial-spec.md']!);
  p.run('close', 'initial');
  assert.equal(p.run('check', '--base', 'main'), 1);
  p.git('add', '-A');
  p.git('commit', '-m', 'merged');
  assert.equal(p.run('check', '--base', 'main'), 0);
});

test('a product goes back with its later files as they are on main, and closes them again in order', () => {
  const p = product();
  for (const [step, file] of [['input', 'input.md'], ['initial', 'initial-spec.md'], ['research', 'research.md'], ['questions', 'questions.md']] as const) {
    p.write(file, DOCS[file]!);
    assert.equal(p.run('close', step), 0, step);
  }
  p.git('add', '-A');
  p.git('commit', '-m', 'four steps');
  const check = () => p.run('check', '--base', 'main');
  assert.equal(p.run('open', 'initial'), 0);
  assert.deepEqual(Object.keys(p.state().steps), ['input']);
  assert.equal(check(), 0);
  p.write('initial-spec.md', `${DOCS['initial-spec.md']}\nOne more sentence.\n`);
  assert.equal(p.run('close', 'questions', '--base', 'main'), 1, 'in order');
  p.write('questions.md', '- none\n\n');
  assert.equal(p.run('close', 'initial', '--base', 'main'), 1, 'a later file changed ahead of its step');
  p.write('questions.md', DOCS['questions.md']!);
  p.write('01_SRS.md', DOCS['01_SRS.md']!);
  assert.equal(p.run('close', 'initial', '--base', 'main'), 1, 'a new later file');
  p.git('add', '-A');
  assert.equal(check(), 1);
  p.git('rm', '-f', 'spec/01_SRS.md');
  assert.equal(p.run('close', 'initial', '--base', 'main'), 0);
  assert.equal(check(), 0);
  assert.deepEqual(Object.keys(p.state().steps), ['input', 'initial']);
  p.git('add', '-A');
  p.git('commit', '-m', 'back');
  p.write('research.md', `${RESEARCH}\n`);
  assert.equal(p.run('close', 'research', '--base', 'main'), 0);
  assert.equal(check(), 0);
});

test('nothing is made from a backlog whose step is open', () => {
  assert.equal(openBacklog(() => undefined), undefined, 'a folder without steps');
  const state = (steps: State['steps']) => (f: string) => (f === 'state.json' ? JSON.stringify({ change_id: 'x', kind: 'existing', steps }) : 'x');
  assert.match(openBacklog(state({}))!, /the step backlog is not closed/);
  const steps: State['steps'] = {};
  let before = '';
  for (const s of ['input', 'initial', 'research', 'questions', 'specification', 'design', 'backlog'] as const) {
    before = seal(s, before, () => 'x');
    steps[s] = { seal: before, approval: { words: 'yes', link: 'https://example.com/m', date: '2026-12-29' } };
  }
  const read = (f: string) => (f === 'releases.json' ? undefined : state(steps)(f));
  const sealed = seal('backlog', steps.design!.seal, read);
  steps.backlog!.seal = sealed;
  assert.equal(openBacklog(read), undefined);
  assert.match(openBacklog((f) => (f === 'research.md' ? 'changed' : read(f)))!, /research was changed/);
});

test('research that is put off is no reason, a search that found nothing is one', () => {
  const none = (why: string) => checkContent('research', facts({ 'research.md': RESEARCH.replace(/- R-4 .*/, `- none | loading | layout | ${why}`) })).join();
  for (const why of ['no source yet', 'to do later', 'The old version stays.', 'no source on mistakes was looked for; to do before the design', 'nothing found']) assert.match(none(why), /no reason why/, why);
  for (const why of ['it has no screen of its own', 'searched Google Scholar and nngroup.com, nothing found', 'it has nothing to do with screens']) assert.equal(none(why), '', why);
});

const facts = (over: Record<string, string> = {}, more: Partial<Facts> = {}): Facts => ({
  kind: 'existing', files: ['src/load.ts', 'README.md'], openIssues: [7], read: (f) => ({ ...DOCS, ...over })[f], ...more,
});

test('the review of an existing product leaves out no file and no open issue', () => {
  assert.deepEqual(checkContent('input', facts()), []);
  assert.match(checkContent('input', facts({}, { files: ['src/load.ts', 'README.md', 'ops/a.py'] })).join(), /1 files are not in the review: ops\/a.py/);
  assert.match(checkContent('input', facts({}, { openIssues: [7, 9] })).join(), /1 open issues are not in the review: #9/);
  assert.deepEqual(checkContent('input', facts({ 'input.md': `What it is for:\n- one user\n\n${DOCS['input.md']}` })), [], 'an ordinary bullet above the list');
  assert.match(checkContent('input', facts({ 'input.md': '- . | everything\n- #7 | x' })).join(), /whole repository/);
});

test('a module comes from this repository, its issues or the owner, not from another product', () => {
  assert.deepEqual(checkContent('initial', facts()), []);
  const from = (source: string) => checkContent('initial', facts({ 'initial-spec.md': `## Module: loading\n${source}\n` })).join();
  assert.match(from('Source: needs of another product'), /is not from the input/);
  assert.match(from('Source: existing portal/pages'), /no such file in this repository/);
  assert.match(from('Source: proposal'), /is not from the input/);
  assert.match(from('text'), /names no source/);
  assert.match(from('Source: brief'), /"owner <link>".*an existing product has no brief/);
  assert.equal(from(`Source: owner ${MESSAGE}`), '', 'the first message of the owner is named by its link');
});

test('research only on modules of the initial specification, and on all of them', () => {
  assert.deepEqual(checkContent('research', facts()), []);
  assert.match(checkContent('research', facts({ 'initial-spec.md': '## Module: other\n' })).join(), /module is not in the initial specification/);
  assert.match(checkContent('research', facts({ 'initial-spec.md': '## Module: loading\n## Module: gold\n' })).join(), /module gold has no product research/);
});

test('a question says that nothing answers it, and waits for the answer', () => {
  const ask = (text: string) => checkContent('questions', facts({ 'questions.md': text })).join();
  assert.match(ask('- Q-1 | loading | How often?'), /bad question/);
  assert.match(ask('- Q-1 | loading | How often? | not in: input, research'), /no answer of the owner/);
  assert.equal(ask('- Q-1 | loading | How often? | not in: input, research\n  Answer: daily | https://example.com/m'), '');
});

test('a decision or an answer drops a module, which then needs no functions and may have none', () => {
  const two = { 'initial-spec.md': '## Module: loading\n## Module: gold\n' };
  const q = (below: string) => `- Q-1 | gold | Is it needed? | not in: input, research\n${below}`;
  const DROP = q('  Decided: no | the research shows no use\n  Dropped: gold');
  const ask = (text: string) => checkContent('questions', facts({ ...two, 'questions.md': text })).join();
  const srs = (questions: string, functions = ONCE) => checkContent('specification', facts({ ...two, 'questions.md': questions, '01_SRS.md': spec(functions) })).join();
  const GOLD = '#### Module: gold\n##### Feature: keep\n- WS-2 Keep\n  Status: new\n  Source: proposal\n';

  assert.equal(ask(DROP), '');
  assert.equal(ask(q(`  Answer: no | ${MESSAGE}\n  Dropped: gold`)), '');
  assert.equal(srs(DROP), '');
  assert.match(srs('- none\n'), /module has no functions: gold/);
  assert.match(srs(DROP, ONCE + GOLD), /module was dropped in questions\.md and still has functions: gold/);
  assert.doesNotMatch(srs(DROP, ONCE + GOLD), /not in the initial specification/);

  assert.match(ask(q('  Decided: no | no use\n  Dropped: silver')), /Q-1: the dropped module is not in the initial specification or the research: silver/);
  for (const text of [q('  Unknown: stays out\n  Dropped: gold'), q('  Dropped: gold'), q('  Decided: no\n  Dropped: gold'), '- none\n  Dropped: gold\n']) {
    assert.match(ask(text), /stands below no decision or answer: gold/, text);
    assert.match(srs(text), /module has no functions: gold/, text);
  }
});

const A_FILE = 'https://github.com/o/r/blob/main/spec/input.md';

test('the word "owner" needs a message or an answered card, in a module, an answer and a requirement', () => {
  const srs = (link: string) => ({ '01_SRS.md': spec(ONCE.replace('issue #7, R-2', `owner ${link}`)) });
  for (const link of [MESSAGE, 'https://claude.ai/chat/1a-2b', 'https://github.com/o/r/issues/7#issuecomment-12']) {
    assert.deepEqual(checkOwner('specification', facts(srs(link))), [], link);
  }
  for (const link of [A_FILE, 'https://github.com/o/r/issues/7', 'https://claude.ai/code/project/chan_1', 'https://claude.ai/code/artifact/1', 'https://example.com/m']) {
    assert.match(checkOwner('specification', facts(srs(link))).join(), /^WS-1: this link is not a message/, link);
  }
  assert.match(checkOwner('initial', facts({ 'initial-spec.md': `## Module: loading\nSource: issue #7, owner ${A_FILE}\n` })).join(), /not a message/);
  assert.match(checkOwner('questions', facts({ 'questions.md': `- Q-1 | loading | How often? | not in: input, research\n  Answer: daily | ${A_FILE}` })).join(), /not a message/);
});

test('a step closed on main before keeps its owner links and is told; closing it again refuses them', (t) => {
  const p = product();
  const log = t.mock.method(console, 'log', () => undefined);
  const said = () => log.mock.calls.map((c) => c.arguments.join(' ')).join('\n');
  const approval = ['--words', 'yes', '--link', MESSAGE, '--date', '2026-12-29'];
  for (const [s, f] of [['input', 'input.md'], ['initial', 'initial-spec.md'], ['research', 'research.md'], ['questions', 'questions.md']]) {
    p.write(f!, DOCS[f!]!);
    assert.equal(p.run('close', s!), 0);
  }
  const text = spec(ONCE.replace('issue #7, R-2', `owner ${A_FILE}`));
  p.write('01_SRS.md', text);
  assert.equal(p.run('close', 'specification', ...approval), 1);
  assert.match(said(), /WS-1: this link is not a message/);
  p.write('01_SRS.md', spec(ONCE));
  log.mock.resetCalls();
  assert.equal(p.run('close', 'specification', '--words', 'yes', '--link', A_FILE, '--date', '2026-12-29'), 1);
  assert.match(said(), /specification: this link is not a message/);
  // As an older version of this check closed it.
  p.write('01_SRS.md', spec(ONCE));
  assert.equal(p.run('close', 'specification', ...approval), 0);
  p.write('01_SRS.md', text);
  const state = p.state();
  const read = (f: string) => ({ ...DOCS, '01_SRS.md': text })[f];
  state.steps.specification!.seal = seal('specification', state.steps.questions!.seal, read);
  p.write('state.json', JSON.stringify(state));
  assert.equal(p.run('check', '--base', 'main'), 1, 'not closed on main yet');
  p.git('add', '-A');
  p.git('commit', '-m', 'closed');
  log.mock.resetCalls();
  assert.equal(p.run('check', '--base', 'main'), 0);
  assert.match(said(), /note, refused when this step is closed again: specification: WS-1/);
});

test('the count names what neither the owner nor research asked for, without a state or issues', () => {
  const one = (n: number, source: string) => `- WS-${n} Text\n  Source: ${source}\n`;
  const text = one(1, `owner ${MESSAGE}`) + one(2, `owner ${A_FILE}, proposal`) + one(3, 'R-1, proposal') + one(4, 'issue #7') + one(5, 'existing src') + one(6, 'R-99') + one(7, `owner ${A_FILE}`);
  const said = sourceCount(facts({ '01_SRS.md': text })).join('\n');
  assert.match(said, /^5 of 7 requirements have neither/);
  assert.match(said, /1 only an issue .*: WS-4\n.*1 only what the product has already: WS-5\n.*1 only the architect's proposal: WS-2\n.*2 nothing that counts: WS-6, WS-7/);
  assert.match(said, /2 sources are marked "owner".*\n.*WS-2.*\n.*WS-7/);
  assert.match(said, /Not proven/);
});

test('the specification has requirements with sources and nothing open', () => {
  assert.deepEqual(checkContent('specification', facts()), []);
  assert.match(checkContent('specification', facts({ '01_SRS.md': `${spec(ONCE.replace(/ {2}Source.*\n/, ''))}\n[UNRESOLVED]\n` })).join(), /UNRESOLVED.*WS-1: names no source/);
});

test('a closed step without its file is refused', () => {
  assert.match(checkOrder({ change_id: 'x', kind: 'existing', steps: { input: { seal: 'made up' } } }, () => undefined).join(), /without input.md.*changed after/);
});

const said = (text: string, more: Partial<Facts> = {}) => checkContent('specification', facts({ '01_SRS.md': text }, more)).join('\n');

test('the empty skeleton is refused, and a missing, empty, moved or reasonless section is named', () => {
  assert.match(said(SKELETON), /UNRESOLVED/);
  assert.match(said(spec(ONCE).replace(/### 1\.6 Limitations\s+text/, '')), /section is missing: Limitations/);
  assert.match(said(spec(ONCE).replace(/(#### Security\s+)text/, '$1')), /section is empty: Security/);
  assert.match(said(spec(ONCE).replace(/(#### Security\s+)text/, '$1Not applicable')), /gives no reason: Security/);
  assert.equal(said(spec(ONCE).replace(/(#### Safety\s+)text/, '$1Not applicable: nobody can be hurt by a table')), '');
  assert.match(said(spec(ONCE).replace(/(## 4\. Verification\s+text)([\s\S]*)/, '$2').replace('## 2. References', '## 4. Verification\ntext\n\n## 2. References')), /not in the order of the skeleton/);
});

test('a specification that keeps the guidance comments of the skeleton passes', () => {
  const kept = SKELETON.split(/(<!--[\s\S]*?-->)/).map((part) => (part.startsWith('<!--') ? part : part.replaceAll('[UNRESOLVED]', 'text'))).join('').replace(/-->\ntext\n\n### 3\.3/, `-->\n${ONCE}\n### 3.3`);
  assert.equal(said(kept), '');
});

test('core, modules, features and requirements are one tree', () => {
  assert.match(said(spec('- WS-1 Load once\n  Status: change\n  Source: issue #7\n')), /module has no functions: loading\nWS-1 is in no feature/);
  assert.match(said(spec('#### Core: loading\n- WS-1 a\n  Status: new\n  Source: proposal\n')), /module has no feature: loading\nWS-1 is in no feature/);
  assert.match(said(spec(`${ONCE}##### Feature: empty\nwords\n`)), /feature has no requirement: loading, empty/);
  assert.match(said(spec(`${ONCE}#### Module: gold\n##### Feature: x\n- WS-2 a\n  Status: new\n  Source: proposal\n`)), /not in the initial specification or the research: gold/);
  assert.match(said(spec(`#### Module: gold\n##### Feature: x\n- WS-1 a\n  Status: new\n  Source: proposal\n${ONCE}`)), /core comes before the modules\nrequirement is there twice: WS-1/);
});

test('in an existing product every requirement says whether it is built, and what is built exists', () => {
  assert.match(said(spec(ONCE.replace(/ {2}Status.*\n/, ''))), /WS-1 does not say whether it is built/);
  assert.equal(said(spec(ONCE.replace(/ {2}Status.*\n/, '')), { kind: 'new' }), '');
  assert.match(said(spec(ONCE.replace('change', 'built'))), /WS-1 is called built, but names nothing that exists/);
});

test('a phrase nobody can test is refused in a requirement', () => {
  assert.match(said(spec(ONCE.replace('Load once', 'Be user-friendly'))), /WS-1: nobody can test "user-friendly"/);
});

test('a module the research adds names its finding and is researched too', () => {
  const add = (source: string) => RESEARCH.replaceAll('| loading |', '| gold |').replace(/R-(\d)/g, 'R-1$1') + `\n## Module: gold\n${source}\n`;
  assert.deepEqual(checkContent('research', facts({ 'research.md': `${RESEARCH}\n${add('Source: R-1')}` })), []);
  assert.match(checkContent('research', facts({ 'research.md': `${RESEARCH}\n${add('nothing')}` })).join(), /names no finding it comes from: gold/);
  assert.match(checkContent('research', facts({ 'research.md': `${RESEARCH}\n## Module: gold\nSource: R-1\n` })).join(), /module gold has no product research/);
});

test('the design is compared with the specification when its step closes', () => {
  const d = (name: string) => JSON.stringify({ modules: [{ name, paths: ['src'], mayImport: [] }], uses: { table: [], tool: [], package: [], key: [], format: [] }, storedData: [], generated: [] });
  assert.deepEqual(checkContent('design', facts({ 'design.json': d('loading') })), []);
  assert.match(checkContent('design', facts({ 'design.json': d('other') })).join(), /not in the design: loading.*not in the specification: other/);
  assert.match(checkContent('design', facts({ 'design.json': '{' })).join(), /not valid JSON/);
});

test('a product that names its sets is refused while a standard element has no line; without sets nothing changes', (t) => {
  const p = product();
  for (const [step, file] of [['input', 'input.md'], ['initial', 'initial-spec.md'], ['research', 'research.md'], ['questions', 'questions.md']] as const) {
    p.write(file, DOCS[file]!);
    assert.equal(p.run('close', step), 0, step);
  }
  p.write('01_SRS.md', DOCS['01_SRS.md']!);
  const approval = ['--words', 'Approve', '--link', MESSAGE, '--date', '2026-12-28'];
  const elements = loadSets([]).flatMap((s) => s.elements);
  p.write('state.json', JSON.stringify({ ...p.state(), sets: [] }));
  assert.equal(p.run('close', 'specification', ...approval), 1);
  const answers = elements.map((e) => `- ${e.id} | not needed | a small loader`).join('\n');
  p.write('elements.md', answers);
  const said: string[] = [];
  const log = t.mock.method(console, 'log', (line: string) => void said.push(line));
  assert.equal(p.run('close', 'specification', ...approval), 0);
  log.mock.restore();
  assert.match(said.join('\n'), /names no element list for the type of this product, so only the list for every product was compared/);
  assert.equal(p.run('check'), 0);
  p.write('elements.md', `${answers}, too small`);
  assert.equal(p.run('check'), 1, 'a changed answer opens the step');
  p.write('elements.md', answers);
  const { sets: _, ...without } = p.state();
  p.write('state.json', JSON.stringify(without));
  assert.equal(p.run('check'), 1, 'nobody switches the check off after the approval');
});

test('a change of the releases opens the backlog again, and a product without them keeps its seal', () => {
  const read = (text?: string) => (f: string) => (f === 'releases.json' ? text : 'x');
  assert.notEqual(seal('backlog', 'before', read('{"written":1}')), seal('backlog', 'before', read('{"written":2}')));
  assert.notEqual(seal('backlog', 'before', read('{"written":1}')), seal('backlog', 'before', read()));
  assert.equal(seal('design', 'before', read('{}')), seal('design', 'before', read()));
});

test('the seal of a product without sets is the one it always had', () => {
  const read = (f: string) => ({ '01_SRS.md': 'spec', 'elements.md': 'x' })[f];
  const old = createHash('sha256').update('before').update('\0' + '01_SRS.md' + '\0').update('spec').digest('hex');
  assert.equal(seal('specification', 'before', read), old);
  assert.notEqual(seal('specification', 'before', read, []), old);
  assert.equal(seal('backlog', 'before', read, ['bi']), seal('backlog', 'before', read));
  assert.notEqual(seal('design', 'before', read, ['bi']), seal('design', 'before', read), 'the study is sealed with the design');
});

test('only the specification, and the brief of a new product, need words of the owner or a decision', () => {
  const files: Record<string, string> = { 'input.md': 'a', 'initial-spec.md': 'b', 'research.md': 'c', 'questions.md': 'd', '01_SRS.md': 'e', '02_ARCH.md': 'f', 'design.json': '{}', '03_BACKLOG.json': '[]', 'backlog-notes.md': 'g' };
  const read = (f: string) => files[f];
  const state: State = { change_id: 'x', kind: 'new', steps: {} };
  let before = '';
  for (const step of ['input', 'initial', 'research', 'questions', 'specification', 'design', 'backlog'] as const) state.steps[step] = { seal: (before = seal(step, before, read)) };
  assert.deepEqual(checkOrder(state, read), ["input is closed without the owner's words and their link, and without Claude's decision with its reason and link", "specification is closed without the owner's words and their link, and without Claude's decision with its reason and link", 'design is closed without the link to the report for the owner', 'backlog is closed without the link to the report for the owner']);
  const at = { link: 'https://example.com/m', date: '2026-12-29' };
  state.steps.design!.report = at;
  state.steps.backlog!.approval = { words: 'yes', ...at };
  assert.equal(checkOrder(state, read).length, 2, 'an approval from before counts as the report');
  const look = (set: string) => {
    const made: State = { ...state, sets: [set], steps: {} };
    let b = '';
    for (const step of ['input', 'initial', 'research', 'questions', 'specification', 'design'] as const) made.steps[step] = { ...state.steps[step], seal: (b = seal(step, b, read, [set])) };
    return checkOrder(made, read).includes("design is closed without the owner's words and their link, and without Claude's decision with its reason and link");
  };
  assert.equal(look('website'), true, 'the owner says yes to the look of a website');
  assert.equal(look('bi'), false);
});

const READER = 'https://claude.ai/code/session_2';
const RECORD = 'https://claude.ai/code/session_1';
const ownerCheck = (...rows: string[]) => `Read by: ${READER}\n\n${rows.join('\n')}\n`;
const POINT = `- O-1 | "it loads twice" | ${MESSAGE} | WS-1`;

test('the second reading needs a reader, the words of the owner with their message, and a result for each', () => {
  const text = spec(ONCE);
  assert.deepEqual(reviewOwnerCheck(ownerCheck(POINT, `- O-2 | "in blue" | ${MESSAGE} | left out: about another product`), text, RECORD), []);
  const said = (t: string | undefined, srs = text) => reviewOwnerCheck(t, srs, RECORD).join('\n');
  assert.match(said(undefined), /is missing/);
  assert.match(said(readFileSync('templates/owner-check.md', 'utf8')), /does not say who read it.*\n.*bad line/);
  assert.match(said(ownerCheck(POINT).replace(READER, RECORD)), /by the session that wrote down the decision/);
  assert.match(said(ownerCheck()), /holds no words of the owner/);
  assert.match(said(ownerCheck(POINT.replace(MESSAGE, A_FILE))), /O-1: this link is not a message/);
  assert.match(said(ownerCheck(POINT.replace('WS-1', 'WS-9'))), /O-1: not a requirement of the specification: WS-9/);
  assert.match(said(ownerCheck(POINT.replace('WS-1', 'not met: it still loads twice'))), /O-1: the specification does not do what the owner said/);
  const other = 'https://claude.ai/chat/2';
  assert.match(said(ownerCheck(POINT), spec(ONCE.replace('issue #7', `owner ${other}`))), /WS-1 names words of the owner that owner-check\.md does not have/);
});

test('a decision of Claude closes the specification with its reason and the second reading, and is never kept as an approval', () => {
  const p = product();
  for (const [s, f] of [['input', 'input.md'], ['initial', 'initial-spec.md'], ['research', 'research.md'], ['questions', 'questions.md']]) {
    p.write(f!, DOCS[f!]!);
    assert.equal(p.run('close', s!), 0);
  }
  p.write('01_SRS.md', spec(ONCE));
  const decision = ['--decision', 'Built as written', '--link', RECORD, '--date', '2026-12-29'];
  const why = ['--why', 'It covers every point of the owner'];
  assert.equal(p.run('close', 'specification', ...decision, ...why), 1, 'no second reading');
  p.write('owner-check.md', ownerCheck(POINT));
  assert.equal(p.run('close', 'specification', ...decision), 1, 'no reason');
  assert.equal(p.run('close', 'specification', ...decision, ...why, '--words', 'yes'), 2, 'both at once');
  assert.equal(p.run('close', 'specification', ...decision, ...why), 0);
  assert.deepEqual(p.state().steps.specification!.decision, { what: 'Built as written', why: why[1], link: RECORD, date: '2026-12-29' });
  assert.equal(p.state().steps.specification!.approval, undefined);
  p.write('owner-check.md', ownerCheck(POINT, `- O-2 | "faster" | ${MESSAGE} | left out: later`));
  assert.equal(p.run('check'), 1, 'the second reading belongs to the step');
});

test('the brief and the look of a website can be closed by a decision, and an open question by a decision or as unknown', () => {
  const read = (f: string) => ({ ...DOCS, 'input.md': 'brief' })[f];
  const decision = { what: 'as written', why: 'the research supports it', link: RECORD, date: '2026-12-29' };
  const at = (more: object) => checkOrder({ change_id: 'x', kind: 'new', steps: { input: { seal: seal('input', '', read), ...more } } }, (f) => (f === 'input.md' ? 'brief' : undefined)).join();
  assert.equal(at({ decision }), '');
  assert.match(at({ decision: { ...decision, why: '' } }), /without Claude's decision/);
  const ask = (answer: string) => checkContent('questions', facts({ 'questions.md': `- Q-1 | loading | How often? | not in: input, research\n  ${answer}` })).join();
  assert.equal(ask('Decided: daily | the sources change once a day'), '');
  assert.equal(ask('Unknown: the reminder stays out'), '');
  assert.match(ask('Decided: daily'), /no decision with its reason/);
  assert.match(ask('Unknown:'), /not marked unknown/);
});

test('general words of the owner are no approval of one step', () => {
  const yes = (words: string, link = MESSAGE) => ({ seal: '', approval: { words, link, date: '2026-12-29' } });
  assert.match(generalApproval('specification', { specification: yes('I want you make all recommended decisions') })!, /cover decisions in general.*--decision/);
  assert.match(generalApproval('design', { specification: yes('ok'), design: yes('ok') })!, /they stand at specification too/);
  assert.equal(generalApproval('design', { specification: yes('ok'), design: yes('ok', `${MESSAGE}2`) }), undefined);
  assert.equal(generalApproval('specification', { specification: yes('Use the recommended one, I accept the specification') }), undefined);
  const both = { seal: '', approval: { words: 'yes', link: MESSAGE, date: '2026-12-29' }, decision: { what: 'a', why: 'b', link: RECORD, date: '2026-12-29' } };
  const read = (f: string) => (f === 'input.md' ? 'brief' : undefined);
  assert.match(checkOrder({ change_id: 'x', kind: 'new', steps: { input: { ...both, seal: seal('input', '', read) } } }, read).join(), /it is one of them/);
});

test('the look of a website decided by Claude needs each main page on a phone and a computer, looked at by a second session', () => {
  const row = (size: string, result = 'WS-1') => `- home | ${size} | shots/${size}.png | ${result}`;
  const files = (text: string | undefined): ((f: string) => string | undefined) => (f) => ({ 'look-check.md': text, '01_SRS.md': spec(ONCE), 'shots/phone.png': 'x', 'shots/computer.png': 'x' })[f];
  const said = (text?: string) => reviewLookCheck(files(text), RECORD).join('\n');
  assert.equal(said(ownerCheck(row('phone'), row('computer'))), '');
  assert.match(said(), /is missing/);
  assert.match(said(ownerCheck(row('phone'))), /home was looked at on a phone only/);
  assert.match(said(ownerCheck(row('phone'), row('computer', 'not met: the button is cut off'))), /home, computer: the picture does not show/);
  assert.match(said(ownerCheck(row('phone').replace('phone.png', 'none.png'), row('computer'))), /no such picture/);
  assert.match(said(ownerCheck(row('phone'), row('computer')).replace(READER, RECORD)), /by the session that wrote down/);
  const before = { ...DOCS, '02_ARCH.md': 'a', 'design.json': '{}' } as Record<string, string>;
  const closed = (look?: string) => {
    const read = (f: string) => (f === 'look-check.md' ? look : f.startsWith('shots/') ? 'x' : before[f]);
    const decision = { what: 'a', why: 'b', link: RECORD, date: '2026-12-29' };
    const state: State = { change_id: 'x', kind: 'existing', sets: ['website'], steps: {} };
    let last = '';
    for (const s of ['input', 'initial', 'research', 'questions', 'specification', 'design'] as const) state.steps[s] = { seal: (last = seal(s, last, read, state.sets)), ...(s === 'specification' ? { approval: { words: 'yes', link: MESSAGE, date: '2026-12-29' } } : s === 'design' ? { decision } : {}) };
    return checkOrder(state, read).join();
  };
  assert.match(closed(), /look-check\.md is missing/);
  assert.equal(closed(ownerCheck(row('phone'), row('computer'))), '');
});

test('research closes only with the note of a second session that names every finding', (t) => {
  const p = product();
  const log = t.mock.method(console, 'log', () => undefined);
  const good = DOCS['research-check.md']!;
  for (const [s, f] of [['input', 'input.md'], ['initial', 'initial-spec.md']]) {
    p.write(f!, DOCS[f!]!);
    assert.equal(p.run('close', s!), 0);
  }
  p.write('research.md', RESEARCH);
  const refused = (text: string, why: RegExp) => {
    p.write('research-check.md', text);
    log.mock.resetCalls();
    assert.equal(p.run('close', 'research'), 1, String(why));
    assert.match(log.mock.calls.map((c) => c.arguments.join(' ')).join('\n'), why);
  };
  refused('', /research-check\.md is missing/);
  refused(good.replace('session_2', 'session_1'), /read by the session that wrote the research/);
  refused(good.replace(/^Research by.*\n/, ''), /does not say who wrote the research/);
  refused(good.replace('R-1, ', ''), /1 findings are not in research-check\.md: R-1/);
  refused(good.replace('R-4', 'R-9'), /does not have: R-9/);
  refused(good.replace('R-4', 'R-3'), /names a finding twice: R-3/);
  refused(good.replace('| holds |', '| wrong |'), /R-2: the second session disproved it: read the page/);
  refused(good.replace(' | the page is closed', ''), /bad line in research-check\.md/);
  p.write('research-check.md', good);
  log.mock.resetCalls();
  assert.equal(p.run('close', 'research'), 0);
  assert.match(log.mock.calls.map((c) => c.arguments.join(' ')).join('\n'), /could not check 1 findings: R-4/);
  p.write('research-check.md', good.replace('the page is closed', 'other'));
  assert.equal(p.run('check'), 1, 'the note belongs to the seal');
  // Closed on main before the note was asked for: it stays closed and is told.
  const state = p.state();
  const read = (f: string) => (f === 'research-check.md' || f === 'quotes.md' ? undefined : DOCS[f]);
  state.steps.research!.seal = seal('research', state.steps.initial!.seal, read);
  p.write('state.json', JSON.stringify(state));
  p.git('rm', '-q', '-f', 'spec/research-check.md', 'spec/quotes.md');
  p.git('add', '-A');
  p.git('commit', '-m', 'closed');
  log.mock.resetCalls();
  assert.equal(p.run('check', '--base', 'main'), 0);
  assert.match(log.mock.calls.map((c) => c.arguments.join(' ')).join('\n'), /note, refused when this step is closed again: research: research-check\.md is missing/);
});

test('research closes only with the report of the script that opened its links on GitHub', (t) => {
  const p = product();
  const log = t.mock.method(console, 'log', () => undefined);
  for (const [s, f] of [['input', 'input.md'], ['initial', 'initial-spec.md']]) {
    p.write(f!, DOCS[f!]!);
    assert.equal(p.run('close', s!), 0);
  }
  p.write('research.md', RESEARCH);
  const said = () => log.mock.calls.map((c) => c.arguments.join(' ')).join('\n');
  const refused = (text: string, why: RegExp) => {
    p.write('quotes.md', text);
    log.mock.resetCalls();
    assert.equal(p.run('close', 'research'), 1, String(why));
    assert.match(said(), why);
  };
  const good = DOCS['quotes.md']!;
  refused('', /quotes\.md is missing/);
  refused(good.replace(RUN, 'by hand'), /names no run on GitHub/);
  refused(good.replace('- R-2 | on the page\n', ''), /without a line in quotes\.md: R-2/);
  refused(quotesReport(FINDINGS, { faults: [{ ticket: 'research', fault: 'R-1: the quoted words are not on the page: https://example.com\n  the page says: x' }], notChecked: [] }, RUN), /not on the page: R-1\./);
  p.write('quotes.md', good);
  p.write('research.md', RESEARCH.replace('"words"', '"other words"'));
  log.mock.resetCalls();
  assert.equal(p.run('close', 'research'), 1);
  assert.match(said(), /about other findings than research\.md has now/);
  p.write('research.md', `${RESEARCH}\n\nA remark needs no new run.\n`);
  log.mock.resetCalls();
  assert.equal(p.run('close', 'research'), 0);
  assert.match(said(), /could not open 1 findings: R-3/);
});

test('the design closes only with a trial of the riskiest part that worked, and is sealed with it', () => {
  const trial = `- riskiest | loading twice | it loses data | WS-1\n- tried | 2026-12-30 | the real store | works | ${RUN} | loaded twice, one row\n`;
  assert.match(checkReading('design', facts()).join(), /risk-trial\.md is missing/);
  assert.deepEqual(checkReading('design', facts({ 'risk-trial.md': trial })), []);
  const read = (text?: string) => (f: string) => (f === 'risk-trial.md' ? text : 'x');
  assert.notEqual(seal('design', 'before', read(trial)), seal('design', 'before', read()));
});
