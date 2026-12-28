import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';
import { compareElements, loadSets, type Element, type ElementSet } from '../src/review/elements.js';

const element = (id: string, more: Partial<Element> = {}): Element => ({ id, group: 'g', name: `name of ${id}`, level: 'mandatory', when: 'always', meaning: 'm', evidence: [], ...more });
const SETS: ElementSet[] = [{ set: 'x', title: 'X', checked: '2026-12-28', note: '', elements: [element('X-1'), element('X-2', { when: 'it holds personal data' }), element('X-3', { level: 'to consider' })] }];
const SPEC = '- AB-1 Loads\n- AB-2 Shows\n';
const faults = (text: string) => compareElements(SETS, text, SPEC).faults;

test('every mandatory element is covered, or a reason says why not', () => {
  const c = compareElements(SETS, '- X-1 | AB-1, AB-2\n- X-2 | does not apply | no personal data\n', SPEC);
  assert.deepEqual(c.faults, []);
  assert.deepEqual(c.covered, ['X-1 name of X-1']);
  assert.deepEqual(c.without, ['X-2 name of X-2 | does not apply | no personal data', 'X-3 name of X-3 | to consider, no answer']);
});

test('an element another product brings stays on the list, with the requirement over there', () => {
  const c = compareElements(SETS, '- X-1 | from shop | SH-4 | AB-2\n- X-2 | AB-1\n', SPEC);
  assert.deepEqual(c.faults, []);
  assert.deepEqual(c.elsewhere, ['X-1 name of X-1 | from shop | SH-4|AB-2']);
});

test('what is missing, unknown or without a reason is refused by name', () => {
  assert.match(faults('- X-1 | AB-1\n').join('\n'), /^B-14 missing: X-2 name of X-2/);
  const rest = '- X-2 | AB-1\n';
  assert.match(faults(`- X-1 | AB-9\n${rest}`)[0]!, /X-1 .*AB-9 is not a requirement/);
  assert.deepEqual(compareElements(SETS, `- X-1 | AB-9\n${rest}`, SPEC).covered, ['X-2 name of X-2'], 'an unknown requirement covers nothing');
  assert.match(faults(`- X-1 |\n${rest}`)[0]!, /names no requirement/);
  assert.match(faults(`- X-1 | not needed |\n${rest}`)[0]!, /without a reason/);
  assert.match(faults(`- X-1 | from shop | they do it\n${rest}`)[0]!, /without the requirement over there/);
  assert.match(faults(`- X-1 | from shop | SH-4\n${rest}`)[0]!, /without the requirement that connects it here/);
  assert.match(faults(`- X-1 | does not apply | we say so\n${rest}`)[0]!, /applies to every product/);
  assert.match(faults(`- X-1 | AB-1\n- X-1 | AB-2\n${rest}`)[0]!, /two lines/);
  assert.match(faults(`- X-1 | AB-1\n- X-9 | AB-1\n${rest}`)[0]!, /no such element.*X-9/);
});

test('the stored sets are complete: own numbers, a meaning and a source for every element', () => {
  const names = readdirSync('elements').filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
  const all = loadSets(names).flatMap((s) => s.elements);
  assert.equal(new Set(all.map((e) => e.id)).size, all.length);
  for (const e of all) {
    assert.match(e.id, /^[A-Z]{1,6}-\d{2}$/);
    assert.ok(e.name && e.meaning && e.when && e.group && ['mandatory', 'to consider'].includes(e.level), e.id);
    assert.ok(e.evidence.length && e.evidence.every((x) => x.where && x.quote && /^https:\/\/\S+$/.test(x.link)), `${e.id} has no source`);
  }
  assert.throws(() => loadSets(['nothing']), /no such set/);
});
