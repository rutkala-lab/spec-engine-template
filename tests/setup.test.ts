import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { Call } from '../src/github.js';
import { mayRun } from '../src/released.js';
import { lineWorkflow, missingParts, partsOf } from '../src/setup.js';
import { config } from './helpers.js';

const design = readFileSync('templates/design.json', 'utf8');
const settings = { ...config, undoTried: { on: '2026-12-27', proof: 'https://example.org/run/1' } };
const repo = (over: object = {}, more: object = {}) => ({ private: false, design, config: JSON.stringify({ ...settings, ...over }), ...more });

test('S-RUL-002-1 a private repository is refused', () => {
  assert.deepEqual(missingParts(repo()), []);
  assert.deepEqual(missingParts(repo({}, { private: true })), ['the repository is private']);
});

test('S-RUL-002-2 every missing part is named', () => {
  const { test: _, ...commands } = settings.commands;
  const found = missingParts(repo({ commands, undoTried: undefined }, { design: undefined })).join('\n');
  for (const part of ['design file', 'test command', 'undo']) assert.match(found, new RegExp(part));
  assert.match(missingParts({ private: false, design }).join(), /no settings/);
  assert.match(missingParts(repo({ dataPath: [] })).join(), /unknown field: dataPath/);
});

test('S-RUL-002-3 a product type without scripted tests is refused', () => {
  assert.deepEqual(missingParts(repo({ kind: 'report' })), ['no scripted tests for this type of product: report']);
});

test('S-RUL-002-4 the workflow of an allowed repository names a fixed version', () => {
  const version = 'a'.repeat(40);
  assert.match(lineWorkflow(version), new RegExp(`line\\.yml@${version}  # version`));
  assert.throws(() => lineWorkflow('main'), /full commit/);
  assert.match(lineWorkflow(version, ['Build, test and publish the app']), /workflows: \['Build, test and publish the app'\]/);
  assert.throws(() => lineWorkflow(version, ["it's"]), /not a name/);
});

test('setup looks for the design where the settings say the specification stands', () => {
  // The line read it there, and setup refused the same product: "no design file: .assembly/design.json" (29 Dec 2026).
  const product = (spec: string | undefined, designIn: string) => {
    const folder = mkdtempSync(join(tmpdir(), 'setup-'));
    for (const f of ['.assembly', designIn]) mkdirSync(join(folder, f), { recursive: true });
    writeFileSync(join(folder, '.assembly/config.json'), JSON.stringify({ ...settings, spec }));
    writeFileSync(join(folder, designIn, 'design.json'), design);
    return missingParts({ private: false, ...partsOf(folder) });
  };
  assert.deepEqual(product('.spec-engine/changes/app', '.spec-engine/changes/app'), []);
  assert.deepEqual(product(undefined, '.assembly'), []);
  assert.deepEqual(product('.spec-engine/changes/app', '.assembly'), ['no design file: .spec-engine/changes/app/design.json']);
});

test('a product that nobody has needs no undo on a live product, and cannot say so when it is live', async () => {
  const fresh = { undoTried: undefined, released: false };
  assert.deepEqual(missingParts(repo(fresh)), []);
  assert.deepEqual(missingParts(repo(fresh, { shown: 'there is a release' })), ['there is a release']);
  const live = { paths: ['src/**'], deploy: 'check', pages: [{ url: 'https://example.org', text: 'x' }] };
  assert.match(missingParts(repo({ ...fresh, live })).join(), /"live" says that the product is live/);
  assert.match(missingParts(repo({ released: true })).join(), /released can only be false/);
  const answers = (pages: boolean, ...releases: object[]) => (async (_: string, path: string) => (path ? releases : { has_pages: pages })) as unknown as Call;
  const run = (call: Call, over: object = { released: false }) => mayRun(call, over);
  await Promise.all([
    run(answers(false, { draft: true, tag_name: 'v0' })),
    assert.rejects(run(answers(false, { draft: false, tag_name: 'v1' })), /there is a release: v1/),
    assert.rejects(run(answers(true)), /Pages/),
    assert.rejects(run(answers(false), {}), /undoTried/),
    run(answers(true), { undoTried: settings.undoTried }),
  ]);
});
