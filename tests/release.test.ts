import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { AREAS, TYPES } from '../src/release/check.js';
import { isTest, main } from '../src/release/main.js';
import { reviewRiskTrial } from '../src/review/risk-trial.js';

const [BUILDER, READER] = ['https://claude.ai/code/session_1', 'https://claude.ai/code/session_2'];
const TOLD = 'https://claude.ai/code/project/chan_1?thread=cmsg_1';
const RUN = 'https://github.com/o/r/actions/runs/1';

/** A product with one release behind it and everything proven for the next. */
function product() {
  const repo = mkdtempSync(join(tmpdir(), 'release-'));
  const git = (...a: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const write = (file: string, text: string) => {
    mkdirSync(dirname(join(repo, file)), { recursive: true });
    writeFileSync(join(repo, file), text);
  };
  const commit = () => {
    git('add', '-A');
    git('commit', '--allow-empty', '-m', 'x');
    return git('rev-parse', 'HEAD');
  };
  git('init', '-b', 'main');
  write('src/a.ts', '1');
  write('README.md', 'It adds.');
  write('tests/a.test.ts', 'one\ntwo\n');
  write('.assembly/proof/tests/b.test.ts', 'three\n');
  write('.assembly/proof/lists/steps.yaml.lines.CORE-001', '- four\n');
  write('lists/steps.yaml', '- first\n');
  const since = commit();
  // An issue lands: its check goes to its place, its steps into the list.
  write('src/a.ts', '2');
  git('mv', '.assembly/proof/tests/b.test.ts', 'tests/b.test.ts');
  git('rm', '-q', '.assembly/proof/lists/steps.yaml.lines.CORE-001');
  write('lists/steps.yaml', '- first\n- four\n');
  const tested = commit();
  const docs = (at: string): Record<string, string> => ({
    'release-check.md': `Release: 1\nCommit: ${at}\nSince: ${since}\n\n${TYPES.map((t) => (t.name === 'data' ? '- data | does not apply | it stores nothing' : `- ${t.name} | passed | ${t.run ? RUN : 'https://example.com/proof'} | all of it`)).join('\n')}\n`,
    'security-check.md': `Commit: ${at}\nBuilt by: ${BUILDER}\nRead by: ${READER}\n\n- V1 | S-1 | read all\n- ${AREAS.slice(1).map((a) => a.id).join(', ')} | clean | read all\n- S-1 | high | src/a.ts:1 | open door | fixed: closed and tried\n`,
    'text-check.md': `Commit: ${at}\nWritten by: ${BUILDER}\nRead by: ${READER}\n\n- README.md | holds | added two numbers\n`,
  });
  const put = (over: Record<string, string> = {}, at = tested) => {
    for (const [f, t] of Object.entries({ ...docs(at), 'test-changes.md': '', ...over })) write(`spec/${f}`, t);
    return commit();
  };
  const run = async (answer: { commit?: string; passed?: boolean } | undefined = {}) => {
    const said: string[] = [];
    const log = console.log;
    console.log = (...a: unknown[]) => void said.push(a.join(' '));
    try {
      const code = await main(['--repo', repo, '--change', 'spec/', '--name', 'o/r'], async (name) => ({ repo: name, commit: tested, passed: true, ...answer }));
      return { code, said: said.join('\n') };
    } finally {
      console.log = log;
    }
  };
  return { repo, write, commit, put, run, docs: docs(tested), tested, since };
}

test('a release with every proof goes out, and one that is missing keeps it back', async () => {
  const p = product();
  p.put();
  const good = await p.run();
  assert.equal(good.code, 0, good.said);
  assert.match(good.said, /may be released/);
  const refused = async (over: Record<string, string>, why: RegExp) => {
    p.put(over);
    const { code, said } = await p.run();
    assert.equal(code, 1, String(why));
    assert.match(said, why);
  };
  const [types, security, texts] = [p.docs['release-check.md']!, p.docs['security-check.md']!, p.docs['text-check.md']!];
  const typed = (from: string | RegExp, to: string, why: RegExp) => refused({ 'release-check.md': types.replace(from, to) }, why);
  await refused({ 'release-check.md': '' }, /release-check\.md is missing/);
  for (const t of TYPES) await typed(new RegExp(`^- ${t.name} .*\n`, 'm'), '', new RegExp(`^${t.name} is not in release-check\\.md`, 'm'));
  for (const t of TYPES.filter((x) => x.always)) await typed(new RegExp(`^- ${t.name} .*$`, 'm'), `- ${t.name} | does not apply | no`, new RegExp(`${t.name}: no product goes out without it`));
  await typed('real | passed', 'real | failed', /^real: failed/m);
  await typed(/unit \| passed \| \S+/, 'unit | passed | https://example.com', /unit: a script decides it/);
  await typed(/unit \| passed \| \S+/, 'unit | passed | https://github.com/other/r/actions/runs/1', /unit: GitHub shows no such run of o\/r/);
  await typed(/real \| passed \| \S+/, 'real | passed | shots/none.png', /real: no such proof/);
  await typed(/Since: .*/, `Since: ${p.tested}`, /not a commit before this release/);
  await typed(/Commit: .*/, `Commit: ${'a'.repeat(40)}`, /is not in this repository/);
  const secure = (from: string, to: string, why: RegExp) => refused({ 'security-check.md': security.replace(from, to) }, why);
  await refused({ 'security-check.md': '' }, /security-check\.md is missing/);
  await secure(READER, BUILDER, /read by the session that built the product/);
  await secure('V17 |', 'V16 |', /1 areas are not in security-check\.md: V17 WebRTC/);
  await secure('fixed: closed and tried', 'open: later', /S-1: a security finding that is high is still open/);
  await secure('V1 | S-1', 'V1 | S-1, S-2', /S-2 has no line of its own/);
  await secure('V1 | S-1', 'V1 | clean', /S-1 belongs to no area/);
  await refused({ 'text-check.md': '' }, /text-check\.md is missing/);
  await refused({ 'text-check.md': texts.replace('| holds |', '| wrong |') }, /the text does not fit the product/);
  await refused({ 'text-check.md': texts.replace('README.md', 'docs') }, /1 documents are not in text-check\.md: README\.md/);
  await refused({ 'text-check.md': texts.replace('README.md', '.') }, /covers the whole repository/);
  p.put({ 'security-check.md': security.replace('| high |', '| low |').replace('fixed: closed and tried', 'open: harms nobody') });
  assert.equal((await p.run()).code, 0, 'a low finding may stay open with its reason');
});

test('a proof counts only for the commit that goes out', async () => {
  const p = product();
  p.put();
  assert.match((await p.run({ passed: false })).said, /rules: the run did not pass/);
  assert.match((await p.run({ commit: p.since })).said, /the run of rules is about .* files changed/);
  p.write('src/a.ts', '3');
  p.commit();
  const { code, said } = await p.run();
  assert.equal(code, 1);
  for (const what of ['release-check.md', 'security-check.md', 'text-check.md', 'the run of scenarios']) assert.match(said, new RegExp(`${what} is about .*1 files changed: src/a.ts`));
});

test('every changed or removed test is named, and a changed pass condition was reported to the owner', async () => {
  const p = product();
  p.write('tests/a.test.ts', 'one\ntwo\nthree\n');
  p.put({}, p.commit());
  const only = async () => (await p.run()).said.split('\n').filter((l) => /tests changed|pass condition|bad line/.test(l)).join('\n');
  assert.equal(await only(), '', 'a new case in an old test changes no condition');
  p.write('tests/a.test.ts', 'one\nTWO\n');
  const at = p.commit();
  const row = (link: string) => ({ 'test-changes.md': `- tests/a.test.ts | changed | two | TWO | the specification says so | ${link}\n` });
  p.put({}, at);
  assert.match(await only(), /1 tests changed since \w{7} and are not in test-changes\.md: tests\/a\.test\.ts/);
  p.put(row('none'), at);
  assert.match(await only(), /no link shows the message that told the owner/);
  p.put(row(TOLD), at);
  assert.equal(await only(), 'For the report to the owner, changed pass conditions:');
  p.put({ 'test-changes.md': '- tests/a.test.ts | same condition | capital letters\n' }, at);
  assert.equal(await only(), '');
  rmSync(join(p.repo, 'tests/a.test.ts'));
  p.put({}, p.commit());
  assert.match(await only(), /tests\/a\.test\.ts/, 'a removed test');
  for (const f of ['tests/x.py', 'a/test_b.py', 'a/b.spec.tsx', 'app/src/proof/a.mjs', '.assembly/proof/a/check.py']) assert.equal(isTest(f), true, f);
  for (const f of ['src/latest.ts', 'testers/a.ts', 'src/contest/a.ts']) assert.equal(isTest(f), false, f);
});

test('the riskiest part is tried from start to end, and the last try counts', () => {
  const risk = '- riskiest | video in the call | nobody showed it | FR-001\n';
  const tried = (how: string, proof = 'https://example.com') => `- tried | 2026-12-30 | a real call | ${how} | ${proof} | joined and saw it\n`;
  const said = (text?: string) => reviewRiskTrial((f) => ({ 'risk-trial.md': text, '01_SRS.md': '- FR-001 Show it\n', 'shot.png': 'x' })[f]).join('\n');
  assert.equal(said(risk + tried('fails') + tried('works', 'shot.png')), '');
  assert.match(said(), /is missing/);
  assert.match(said(risk), /holds no try/);
  assert.match(said(tried('works')), /names 0 riskiest parts/);
  assert.match(said(risk + tried('works') + tried('fails')), /the last try of the riskiest part failed/);
  assert.match(said(risk + tried('works', 'none.png')), /no such proof/);
  assert.match(said(risk.replace('FR-001', 'FR-009') + tried('works')), /not a requirement/);
  assert.match(said(`${risk}- tried | soon\n`), /bad line/);
});

test('the templates have the form that the scripts read', () => {
  const rows = (f: string) => readFileSync(`templates/${f}`, 'utf8').replace(/<!--[\s\S]*?-->/g, '').split('\n').filter((l) => l.startsWith('- '));
  assert.deepEqual(rows('release-check.md').map((l) => l.split(' ')[1]), TYPES.map((t) => t.name));
  assert.equal(reviewRiskTrial((f) => (f === '01_SRS.md' ? '- FR-001 a\n- FR-002 b\n' : rows('risk-trial.md').join('\n').replace('<link or file>', 'https://example.com'))).join(), '');
});
