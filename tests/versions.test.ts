import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const { PARTS, judge, lineVersions, pinsOf, versionsOf } = await import(pathToFileURL(resolve('tools/versions.mjs')).href);
const hash = (sign: string) => sign.repeat(40);

test('every part of the lab names a commit for its newest version', () => {
  for (const part of PARTS) {
    const rows = readFileSync(`${part}/README.md`, 'utf8').split('\n').filter((l) => /^\| *\d+\.\d+\.\d+ *\|/.test(l));
    const { all, recommended } = versionsOf(readFileSync(`${part}/README.md`, 'utf8'));
    assert.ok(recommended, `${part} recommends a version`);
    assert.equal(all.filter((v: { inTable: boolean }) => v.inTable).length, rows.length, `${part}: a version without its full commit`);
  }
  const inTheLab = [...readFileSync('CATALOG.md', 'utf8').matchAll(/\| in the lab \| `(\w+)\/README\.md`/g)].map((m) => m[1]);
  assert.deepEqual([...PARTS].sort(), inTheLab.sort(), 'the script knows every part of the catalog');
  assert.match(lineVersions(readFileSync('VERSIONS.md', 'utf8')).commit, /^[0-9a-f]{40}$/);
});

test('the highest version is recommended, not a withdrawn one and not one from the list under the table', () => {
  const readme = [`| 1.9.0 | \`${hash('a')}\` | First |`, `| 1.10.0 | \`${hash('b')}\` | **Urgent:** loses data |`, `| 1.11.0 | \`${hash('c')}\` | **Withdrawn:** wrong |`, `- 2.0.0: \`${hash('d')}\``].join('\n');
  assert.equal(versionsOf(readme).recommended.version, '1.10.0');
  assert.equal(versionsOf(readme).recommended.urgent, true);
  assert.equal(versionsOf(readme).all.length, 4);
});

test('a pin is found in every place a product names one, and texts and lock files count for nothing', () => {
  const repo = 'rutkala-lab/spec-engine-template';
  const pins = pinsOf([
    ['.github/workflows/check.yml', `      - uses: ${repo}/safety/check@${hash('1')} # v1.0.0`],
    ['.github/workflows/check.yml', `      - uses: ${repo}/safety/branch-cleanup@${hash('1')}`],
    ['.github/workflows/build.yml', `    uses: ${repo}/.github/workflows/round.yml@${hash('2')}`],
    ['.github/workflows/import.yml', `      LINE_COMMIT: ${hash('3')}`],
    ['docs/testers.config.mjs', `  lab: '${hash('4')}',`],
    ['requirements.txt', `rutkala-lab-parts @ https://github.com/${repo}/archive/${hash('5')}.tar.gz#subdirectory=python \\`],
    ['package.json', `    "@rutkala-lab/parts": "github:${repo}#${hash('6')}"`],
    ['proof/package.json', `    "other": "https://codeload.github.com/${repo}/tar.gz/${hash('7')}"`],
    ['bun.lock', `"@rutkala-lab/parts": "github:${repo}#${hash('8')}"`],
    ['README.md', `uses: ${repo}/safety/check@${hash('9')}`],
  ], (name: string) => (name === '@rutkala-lab/parts' ? ['charts', 'stats'] : []));
  assert.deepEqual(pins.map((p: { part: string; commit: string }) => `${p.part} ${p.commit[0]}`), ['safety 1', 'line 2', 'scripts of the line 3', 'testers 4', 'python 5', 'charts 6', 'stats 6', 'unknown part 7']);
});

test('a pin is newest, behind, urgent, or too old for a paid run', () => {
  // The history: a, b, c, d in this order; s stands on a and has the statistics of c.
  const history: Record<string, string> = { a: 'a', b: 'ab', c: 'abc', d: 'abcd', s: 'as' };
  const contains = (commit: string, earlier: string) => history[commit[0]!]!.includes(earlier[0]!);
  const known = (commit: string) => commit[0]! in history;
  const v = (version: string, sign: string, more = {}) => ({ version, commit: hash(sign), inTable: true, urgent: false, ...more });
  const parts = {
    charts: { all: [v('1.0.0', 'a'), v('1.1.0', 'c')], recommended: v('1.1.0', 'c') },
    stats: { all: [v('1.0.0', 'a'), v('2.0.0', 'c', { urgent: true }), v('2.0.0', 's', { inTable: false })], recommended: v('2.0.0', 'c') },
  };
  const versions = { parts, line: { commit: hash('c'), oldest: hash('b') } };
  const state = (part: string, sign: string) => judge({ part, commit: hash(sign) }, versions, contains, known).state;
  assert.equal(state('charts', 'd'), 'newest', 'a later commit of the lab holds the version');
  assert.equal(state('charts', 's'), 'behind');
  assert.equal(state('stats', 's'), 'newest', 'the same version beside other charts');
  assert.equal(state('stats', 'b'), 'behind, urgent');
  assert.equal(state('line', 'a'), 'too old for a paid run');
  assert.equal(state('line', 'b'), 'behind');
  assert.equal(state('line', 'c'), 'newest');
  assert.equal(state('scripts of the line', 'a'), 'behind', 'an import costs nothing');
  assert.equal(state('charts', 'x'), 'unknown commit');
});
