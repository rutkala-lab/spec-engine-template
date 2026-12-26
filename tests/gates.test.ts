import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkContent, type Facts } from '../src/gates/content.js';
import { main } from '../src/gates/main.js';
import { checkOrder, type State } from '../src/gates/steps.js';

const RESEARCH = ['product', 'practice', 'standard', 'layout'].map((t, i) => `- R-${i + 1} | loading | ${t} | "words" | https://example.com | 2026-12-26`).join('\n');
const DOCS: Record<string, string> = {
  'input.md': '- src | the loader\n- README.md | says what it is for\n- #7 | loads twice\n',
  'initial-spec.md': '## Module: loading\nLoads files.\nSource: existing src, issue #7\n',
  'research.md': RESEARCH,
  'questions.md': '- none\n',
  '01_SRS.md': '## WS-1 Load once\nSource: issue #7, R-2\n',
};

function product(): { run(...args: string[]): number; write(file: string, text: string): void; state(): State; git(...args: string[]): void } {
  const repo = mkdtempSync(join(tmpdir(), 'gates-'));
  const git = (...a: string[]) => void execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { stdio: 'ignore' });
  mkdirSync(join(repo, 'src'));
  mkdirSync(join(repo, 'spec'));
  writeFileSync(join(repo, 'src/load.ts'), '');
  writeFileSync(join(repo, 'README.md'), '');
  writeFileSync(join(repo, 'spec/issues.txt'), '7\n');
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
  assert.equal(p.run('close', 'specification', '--words', 'I accept', '--link', 'https://example.com/m', '--date', '2026-12-26'), 0);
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

const facts = (over: Record<string, string> = {}, more: Partial<Facts> = {}): Facts => ({
  kind: 'existing', files: ['src/load.ts', 'README.md'], openIssues: [7], read: (f) => ({ ...DOCS, ...over })[f], ...more,
});

test('the review of an existing product leaves out no file and no open issue', () => {
  assert.deepEqual(checkContent('input', facts()), []);
  assert.match(checkContent('input', facts({}, { files: ['src/load.ts', 'README.md', 'ops/a.py'] })).join(), /1 files are not in the review: ops\/a.py/);
  assert.match(checkContent('input', facts({}, { openIssues: [7, 9] })).join(), /1 open issues are not in the review: #9/);
  assert.match(checkContent('input', facts({ 'input.md': '- . | everything\n- #7 | x' })).join(), /whole repository/);
});

test('a module comes from this repository, its issues or the owner, not from another product', () => {
  assert.deepEqual(checkContent('initial', facts()), []);
  const from = (source: string) => checkContent('initial', facts({ 'initial-spec.md': `## Module: loading\n${source}\n` })).join();
  assert.match(from('Source: needs of another product'), /is not from the input/);
  assert.match(from('Source: existing portal/pages'), /no such file in this repository/);
  assert.match(from('Source: proposal'), /is not from the input/);
  assert.match(from('text'), /names no source/);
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

test('the specification has requirements with sources and nothing open', () => {
  assert.deepEqual(checkContent('specification', facts()), []);
  assert.match(checkContent('specification', facts({ '01_SRS.md': '## WS-1 a\n[UNRESOLVED]\n' })).join(), /UNRESOLVED.*WS-1: names no source/);
});

test('a closed step without its file is refused', () => {
  assert.match(checkOrder({ change_id: 'x', kind: 'existing', steps: { input: { seal: 'made up' } } }, () => undefined).join(), /without input.md.*changed after/);
});
