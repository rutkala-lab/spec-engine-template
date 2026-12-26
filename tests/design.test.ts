import assert from 'node:assert/strict';
import test from 'node:test';
import { loadDesign, moduleOf } from '../src/design.js';

const uses = { table: [], tool: [], package: ['zod'], key: [], format: [] };
const design = (modules: unknown, extra = {}) => JSON.stringify({ modules, uses, ...extra });
const home = { name: 'home', paths: ['src/home/', 'src/home.ts'], mayImport: ['shared'] };
const shared = { name: 'shared', paths: ['src/shared'], mayImport: [] };

test('S-FMT-003-1 an unknown or missing field refuses the repository', () => {
  assert.throws(() => loadDesign(design([shared], { colour: 'red' })), /unknown field: design.colour/);
  assert.throws(() => loadDesign(design([{ ...shared, owner: 'x' }])), /unknown field: modules\[0\].owner/);
  assert.throws(() => loadDesign(JSON.stringify({ modules: [shared] })), /missing field: design.uses/);
});

test('S-FMT-003-2 two modules that claim the same folder, or one inside the other, are both named', () => {
  assert.throws(() => loadDesign(design([shared, { ...shared, name: 'b' }])), /shared and b both claim src\/shared/);
  assert.throws(() => loadDesign(design([shared, { name: 'b', paths: ['src/shared/ui'], mayImport: [] }])), /shared and b both claim/);
});

test('S-FMT-003-3 a path belongs to one module or to none', () => {
  const d = loadDesign(design([home, shared]));
  assert.equal(moduleOf(d, 'src/home/a.ts'), 'home');
  assert.equal(moduleOf(d, 'src/home.ts'), 'home');
  assert.equal(moduleOf(d, 'src/homepage.ts'), undefined);
  assert.equal(moduleOf(d, 'src/shared2/a.ts'), undefined);
});

test('an import of an unknown module, a double name and a path outside the repository fail', () => {
  assert.throws(() => loadDesign(design([home])), /unknown module: shared/);
  assert.throws(() => loadDesign(design([shared, { ...shared, paths: ['x'] }])), /named twice: shared/);
  assert.throws(() => loadDesign(design([{ ...shared, paths: ['../x'] }])), /inside the repository/);
});
