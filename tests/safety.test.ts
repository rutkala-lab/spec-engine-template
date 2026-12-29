import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

const SAFETY = resolve('safety');
const SHA = '3d3c42e5aac5ba805825da76410c181273ba90b1';
const POLICY = readFileSync(join(SAFETY, 'check/SECURITY.md'), 'utf8');
const DEPENDABOT = 'version: 2\nupdates:\n  - package-ecosystem: github-actions\n    directory: /\n';

const git = (cwd: string, ...words: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', '-c', 'commit.gpgsign=false', ...words], { cwd, encoding: 'utf8' }).trim();

function repository(t: { after(f: () => void): void }, files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'safety-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, 'init', '-q', '-b', 'main');
  commit(root, files);
  return root;
}

function commit(root: string, files: Record<string, string>): string {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--allow-empty', '-m', 'files');
  return git(root, 'rev-parse', 'HEAD');
}

const good = (uses: string) => ({
  '.github/workflows/a.yml': `jobs:\n  a:\n    steps:\n${uses}\n`, '.github/dependabot.yml': DEPENDABOT, '.github/SECURITY.md': POLICY,
});
const files = (root: string, env = {}) => spawnSync('node', [join(SAFETY, 'check/files.mjs')], { cwd: root, encoding: 'utf8', env: { ...process.env, ...env } });

test('pinned, local and commented references pass', (t) => {
  const root = repository(t, good([
    `      - uses: actions/checkout@${SHA}  # v7.0.1`, `      - {uses: "actions/checkout@${SHA}"} # v7`,
    `        uses: o/r/.github/workflows/line.yml@${SHA}  # version of the line`, '      - uses: ./here', '      # - uses: a/b@v1',
    `      - uses: docker://alpine@sha256:${'a'.repeat(64)}`,
  ].join('\n')));
  const run = files(root);
  assert.equal(run.status, 0, run.stdout);
  assert.match(run.stdout, /4 action references pinned/);
});

for (const [name, line, words] of [
  ['a tag', '      - uses: actions/checkout@v4', /not pinned to a full commit SHA/],
  ['a tag in quotes', "      - 'uses': 'actions/checkout@v4'", /not pinned to a full commit SHA/],
  ['a tag inside braces', '      - {name: x, uses: actions/checkout@v4}', /not pinned to a full commit SHA/],
  ['a short commit', '      - uses: actions/checkout@3d3c42e # v7', /not pinned to a full commit SHA/],
  ['no version beside the commit', `      - uses: actions/checkout@${SHA}`, /no comment that names its version/],
  ['an image by its tag', '      - uses: docker://alpine:3', /not pinned to a sha256 digest/],
] as const) {
  test(`refused: ${name}`, (t) => {
    const run = files(repository(t, good(line)));
    assert.equal(run.status, 1);
    assert.match(run.stdout, words);
    assert.match(run.stdout, /file=\.github\/workflows\/a\.yml,line=4::/);
  });
}

test('an action file anywhere in the repository is checked too', (t) => {
  const run = files(repository(t, { ...good(''), 'tools/x/action.yml': 'runs:\n  steps:\n    - uses: a/b@main\n' }));
  assert.match(run.stdout, /file=tools\/x\/action\.yml,line=3::/);
});

test('missing or incomplete settings and policy are refused; a private repository needs no policy', (t) => {
  const none = files(repository(t, { 'a.txt': 'a' }));
  assert.equal(none.status, 1);
  assert.match(none.stdout, /Dependabot has no settings/);
  assert.match(none.stdout, /security policy is missing/);
  const other = files(repository(t, { ...good(''), '.github/dependabot.yml': 'updates:\n  - package-ecosystem: npm\n', '.github/SECURITY.md': 'Mail us' }));
  assert.match(other.stdout, /does not look after github-actions/);
  assert.match(other.stdout, /differs from the shared one/);
  assert.equal(files(repository(t, { '.github/dependabot.yml': DEPENDABOT }), { POLICY: 'false' }).status, 0);
});

/** Stands in for gitleaks: writes down how it was called and answers as told. */
function secrets(t: { after(f: () => void): void }, root: string, env: Record<string, string>, code = 0) {
  const dir = mkdtempSync(join(tmpdir(), 'gitleaks-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'gitleaks'), `#!/bin/bash\nprintf '%s\\n' "$@" > ${dir}/called\nexit ${code}\n`);
  chmodSync(join(dir, 'gitleaks'), 0o755);
  const run = spawnSync('bash', [join(SAFETY, 'check/secrets.sh')], { cwd: root, encoding: 'utf8', env: { ...process.env, PULL_BASE: '', PUSH_BEFORE: '', ...env, GITLEAKS: join(dir, 'gitleaks') } });
  let called = '';
  try { called = readFileSync(join(dir, 'called'), 'utf8'); } catch { /* not called */ }
  return { ...run, called };
}

test('keys: new commits of a pull request or a push, otherwise the whole history', (t) => {
  const root = repository(t, { 'a.txt': 'a' });
  const base = git(root, 'rev-parse', 'HEAD');
  commit(root, { 'b.txt': 'b' });
  assert.match(secrets(t, root, { PULL_BASE: base }).called, new RegExp(`--log-opts=${base}\\.\\.HEAD`));
  assert.match(secrets(t, root, { PUSH_BEFORE: base }).called, new RegExp(`--log-opts=${base}\\.\\.HEAD`));
  for (const before of ['', '0'.repeat(40), 'f'.repeat(40), '$(touch x)']) {
    const run = secrets(t, root, { PUSH_BEFORE: before });
    assert.equal(run.status, 0);
    assert.doesNotMatch(run.called, /log-opts/);
  }
});

test('keys: a finding and a checkout without history are refused', (t) => {
  const root = repository(t, { 'a.txt': 'a' });
  commit(root, { 'b.txt': 'b' });
  const found = secrets(t, root, {}, 1);
  assert.equal(found.status, 1);
  assert.match(found.stdout, /::error::A key may stand/);
  const part = join(root, 'part');
  git(root, 'clone', '-q', '--depth', '1', `file://${root}`, part);
  const shallow = secrets(t, part, {});
  assert.equal(shallow.status, 1);
  assert.equal(shallow.called, '');
  assert.match(shallow.stdout, /fetch-depth: 0/);
});

/** Stands in for the program gh: answers from files with the real jq, and writes down what is deleted. */
function cleanup(t: { after(f: () => void): void }, env: Record<string, string>, answers: Record<string, unknown>, broken = '') {
  const dir = mkdtempSync(join(tmpdir(), 'gh-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, answer] of Object.entries(answers)) writeFileSync(join(dir, `${name}.json`), JSON.stringify(answer));
  writeFileSync(join(dir, 'gh'), `#!/bin/bash
shift; [ "$1" = -X ] && { echo "$3" >> ${dir}/deleted; exit 0; }
case "$1" in *branches*) f=branches;; *state=open*) f=open;; *state=closed*) f=closed;; *) f=repo;; esac
[ "$f" = "${broken}" ] && exit 1
while [ "$1" != --jq ]; do shift; done
exec jq -r "$2" ${dir}/$f.json
`);
  chmodSync(join(dir, 'gh'), 0o755);
  const run = spawnSync('bash', [join(SAFETY, 'branch-cleanup/cleanup.sh')], {
    encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, REPO: 'o/r', EVENT: 'schedule', MERGED: '', HEAD_REPO: '', HEAD_REF: '', HEAD_SHA: '', ...env },
  });
  let deleted: string[] = [];
  try { deleted = readFileSync(join(dir, 'deleted'), 'utf8').trim().split('\n').map((d) => d.replace('repos/o/r/git/refs/heads/', '')); } catch { /* none */ }
  return { ...run, deleted };
}

const branch = (name: string, sha = name, isProtected = false) => ({ name, commit: { sha }, protected: isProtected });
const pull = (ref: string, sha = ref, base = 'main', repo = 'o/r', merged_at: string | null = '2026-12-01') => ({ head: { ref, sha, repo: { full_name: repo } }, base: { ref: base }, merged_at });
const world = {
  repo: { default_branch: 'main' },
  branches: [branch('main'), branch('feat/a#1'), branch('newer', 'n2'), branch('open'), branch('under'), branch('kept', 'kept', true), branch('declined'), branch('fork'), branch('never')],
  open: [pull('open'), pull('top', 'top', 'under')],
  closed: [pull('main'), pull('feat/a#1'), pull('newer', 'n1'), pull('open'), pull('under'), pull('kept'), pull('declined', 'declined', 'main', 'o/r', null), pull('fork', 'fork', 'main', 'x/r')],
};

test('branches: the sweep deletes only what is merged and used by nothing', (t) => {
  const run = cleanup(t, {}, world);
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(run.deleted, ['feat/a%231']);
});

test('branches: a merged pull request deletes its own branch and no other', (t) => {
  const event = { EVENT: 'pull_request', MERGED: 'true', HEAD_REPO: 'o/r', HEAD_REF: 'never', HEAD_SHA: 'never' };
  assert.deepEqual(cleanup(t, event, world).deleted, ['never']);
  assert.deepEqual(cleanup(t, { ...event, HEAD_SHA: 'older' }, world).deleted, []);
  assert.deepEqual(cleanup(t, { ...event, MERGED: 'false' }, world).deleted, []);
  assert.deepEqual(cleanup(t, { ...event, HEAD_REPO: 'x/r' }, world).deleted, []);
  assert.deepEqual(cleanup(t, { ...event, HEAD_REF: 'under', HEAD_SHA: 'under' }, world).deleted, []);
});

test('branches: when one request to GitHub fails, nothing is deleted', (t) => {
  for (const broken of ['repo', 'branches', 'open', 'closed']) {
    const run = cleanup(t, {}, world, broken);
    assert.notEqual(run.status, 0, broken);
    assert.deepEqual(run.deleted, [], broken);
  }
});

test('the lab passes its own check of files', () => {
  const run = files(resolve('.'));
  assert.equal(run.status, 0, run.stdout);
});

/** Runs the reader of the settings with a stand-in for `gh`: a path that is not in `answers` is refused. */
function settings(t: { after(f: () => void): void }, answers: Record<string, unknown>, ...words: string[]) {
  const root = mkdtempSync(join(tmpdir(), 'settings-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'answers.json'), JSON.stringify(answers));
  writeFileSync(join(root, 'gh'), `#!/usr/bin/env node
const answers = JSON.parse(require('node:fs').readFileSync(${JSON.stringify(join(root, 'answers.json'))}, 'utf8'));
if (process.argv.length !== 4 || process.argv[2] !== 'api') { console.error('only reading is allowed'); process.exit(9); }
const answer = answers[process.argv[3]];
if (answer === undefined || typeof answer === 'string') { console.error(answer ?? 'HTTP 404'); process.exit(1); }
console.log(JSON.stringify(answer));
`);
  chmodSync(join(root, 'gh'), 0o755);
  return spawnSync('node', [join(SAFETY, 'settings/settings.mjs'), ...words], { encoding: 'utf8', env: { ...process.env, PATH: `${root}:${process.env.PATH}` } });
}
const on = { status: 'enabled' };
const required = (integration_id?: number) => ({ type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'check', integration_id }] } });
const protectedMain = [{ type: 'deletion' }, { type: 'non_fast_forward' }, { type: 'pull_request', parameters: { required_approving_review_count: 0 } }, required(15368)];
const asAsked = {
  'repos/o/r': { visibility: 'public', default_branch: 'main', security_and_analysis: { secret_scanning: on, secret_scanning_push_protection: on, dependabot_security_updates: on } },
  'repos/o/r/rules/branches/main': protectedMain,
  'repos/o/r/pulls?state=closed&sort=updated&direction=desc&per_page=20': [{ number: 7, merged_at: 'x', base: { ref: 'main' }, head: { sha: 'abc' } }],
  'repos/o/r/commits/abc/check-runs?per_page=100': { check_runs: [{ name: 'check' }] },
  'repos/o/r/private-vulnerability-reporting': { enabled: true },
  'repos/o/r/dependabot/alerts?per_page=1': [],
};

test('a repository with all settings passes', (t) => {
  const run = settings(t, asAsked, 'o/r', 'check');
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.doesNotMatch(run.stdout, /note|missing/);
});

test('every setting that is off is named', (t) => {
  const run = settings(t, {
    ...asAsked, 'repos/o/r': { visibility: 'public', default_branch: 'main', security_and_analysis: {} }, 'repos/o/r/rules/branches/main': [],
    'repos/o/r/private-vulnerability-reporting': { enabled: false }, 'repos/o/r/dependabot/alerts?per_page=1': 'Dependabot alerts are disabled for this repository.',
  }, 'o/r', 'check');
  assert.equal(run.status, 1);
  for (const words of ['can be deleted', 'can be rewritten', 'without a pull request', '"check" is not required', 'secret scanning is off', 'push protection', 'vulnerability reporting', 'security updates', 'alerts are off']) assert.match(run.stdout, new RegExp(words));
});

test('a required check of another app, and one that did not run, are named', (t) => {
  const run = settings(t, { ...asAsked, 'repos/o/r/rules/branches/main': [...protectedMain.slice(0, 3), required()], 'repos/o/r/commits/abc/check-runs?per_page=100': { check_runs: [] } }, 'o/r', 'check');
  assert.equal(run.status, 1);
  assert.match(run.stdout, /may come from any app/);
  assert.match(run.stdout, /#7 was merged without a run of check/);
});

test('a repository whose program pushes to main needs only the two basic rules', (t) => {
  const answers = { ...asAsked, 'repos/o/r/rules/branches/main': protectedMain.slice(0, 2) };
  assert.equal(settings(t, answers, 'o/r', '--pushes-to-main').status, 0);
  assert.equal(settings(t, answers, 'o/r', 'check').status, 1);
});

test('a private repository on the free plan is not blamed for what GitHub does not offer', (t) => {
  const run = settings(t, { ...asAsked, 'repos/o/r': { visibility: 'private', default_branch: 'main' }, 'repos/o/r/rules/branches/main': 'Upgrade to GitHub Pro or make this repository public' }, 'o/r', 'check');
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test('an answer that cannot be read never counts as good', (t) => {
  for (const path of Object.keys(asAsked)) assert.equal(settings(t, { ...asAsked, [path]: 'HTTP 502' }, 'o/r', 'check').status, 2, path);
  assert.equal(settings(t, asAsked, 'o/r').status, 2, 'no check named');
});

test('the printed rule has no way around it and does not ask for the newest main', (t) => {
  const rule = JSON.parse(settings(t, {}, '--rule', 'test', 'safety').stdout) as { bypass_actors: unknown[]; rules: { type: string; parameters?: Record<string, unknown> }[] };
  assert.deepEqual(rule.bypass_actors, []);
  assert.deepEqual(rule.rules.map((r) => r.type), ['deletion', 'non_fast_forward', 'pull_request', 'required_status_checks']);
  assert.equal(rule.rules[2]!.parameters!.required_approving_review_count, 0);
  assert.deepEqual(rule.rules[3]!.parameters, { strict_required_status_checks_policy: false, required_status_checks: ['test', 'safety'].map((context) => ({ context, integration_id: 15368 })) });
  const basic = JSON.parse(settings(t, {}, '--rule', '--pushes-to-main').stdout) as { rules: { type: string }[] };
  assert.deepEqual(basic.rules.map((r) => r.type), ['deletion', 'non_fast_forward']);
});
