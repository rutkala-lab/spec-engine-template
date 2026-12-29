import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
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
